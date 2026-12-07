use super::{
    parse_dt, parse_global_role, parse_scope_role, parse_uuid, scope_role_str, PostgresStore,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::{GlobalRole, ScopeRole};
use crate::domain::space::{
    CreateFolderInput, CreateSpaceInput, Folder, Space, SpaceMember, UpdateFolderInput,
    UpdateSpaceInput,
};
use chrono::Utc;
use postgres::Row;
use uuid::Uuid;

fn map_space(row: &Row, effective_role: ScopeRole) -> AppResult<Space> {
    Ok(Space {
        id: parse_uuid(row.get::<_, &str>(0))?,
        name: row.get(1),
        description: row.get(2),
        color: row.get(3),
        icon: row.get(4),
        created_by: parse_uuid(row.get::<_, &str>(5))?,
        created_at: parse_dt(row.get::<_, &str>(6))?,
        updated_at: parse_dt(row.get::<_, &str>(7))?,
        effective_role,
    })
}

fn map_folder(row: &Row) -> AppResult<Folder> {
    Ok(Folder {
        id: parse_uuid(row.get::<_, &str>(0))?,
        space_id: parse_uuid(row.get::<_, &str>(1))?,
        name: row.get(2),
        color: row.get(3),
        position: row.get(4),
        created_at: parse_dt(row.get::<_, &str>(5))?,
        updated_at: parse_dt(row.get::<_, &str>(6))?,
    })
}

impl PostgresStore {
    pub(super) fn pg_spaces_get_role(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        if global_role == GlobalRole::Admin {
            return Ok(Some(ScopeRole::Admin));
        }
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT role FROM space_members WHERE space_id = $1 AND user_id = $2",
                &[&space_id.to_string(), &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(parse_scope_role(r.get::<_, &str>(0))?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_spaces_list_for_user(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Vec<Space>> {
        let mut client = self.lock_client()?;
        if global_role == GlobalRole::Admin {
            let rows = client
                .query(
                    "SELECT id, name, description, color, icon, created_by, created_at, updated_at
                     FROM spaces ORDER BY LOWER(name) ASC",
                    &[],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            return rows.iter().map(|r| map_space(r, ScopeRole::Admin)).collect();
        }

        let rows = client
            .query(
                "SELECT s.id, s.name, s.description, s.color, s.icon, s.created_by, s.created_at, s.updated_at,
                        COALESCE(sm.role, 'READER') AS eff_role
                 FROM spaces s
                 LEFT JOIN space_members sm ON sm.space_id = s.id AND sm.user_id = $1
                 WHERE sm.user_id IS NOT NULL
                    OR EXISTS (
                        SELECT 1 FROM projects p
                        JOIN project_members pm ON pm.project_id = p.id
                        WHERE p.space_id = s.id AND pm.user_id = $1
                    )
                 ORDER BY LOWER(s.name) ASC",
                &[&user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let eff = parse_scope_role(r.get::<_, &str>(8))?;
            list.push(map_space(&r, eff)?);
        }
        Ok(list)
    }

    pub(super) fn pg_spaces_get(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Space>> {
        let Some(role) = self.pg_spaces_get_role(space_id, user_id, global_role)? else {
            return Ok(None);
        };
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT id, name, description, color, icon, created_by, created_at, updated_at FROM spaces WHERE id = $1",
                &[&space_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(map_space(&r, role)?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_spaces_create(&self, input: CreateSpaceInput) -> AppResult<Space> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let name = input.name.trim().to_string();
        let desc = input.description.trim().to_string();

        client
            .execute(
                "INSERT INTO spaces (id, name, description, color, icon, created_by, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                &[
                    &id.to_string(),
                    &name,
                    &desc,
                    &input.color,
                    &input.icon,
                    &input.created_by.to_string(),
                    &now_str,
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        client
            .execute(
                "INSERT INTO space_members (space_id, user_id, role, created_at)
                 VALUES ($1, $2, 'ADMIN', $3) ON CONFLICT DO NOTHING",
                &[&id.to_string(), &input.created_by.to_string(), &now_str],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);

        Ok(Space {
            id,
            name,
            description: desc,
            color: input.color,
            icon: input.icon,
            created_by: input.created_by,
            created_at: now,
            updated_at: now,
            effective_role: ScopeRole::Admin,
        })
    }

    pub(super) fn pg_spaces_update(
        &self,
        space_id: Uuid,
        input: UpdateSpaceInput,
    ) -> AppResult<Space> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        let name = input.name.trim().to_string();
        let desc = input.description.trim().to_string();
        let updated = client
            .execute(
                "UPDATE spaces SET name = $1, description = $2, color = $3, icon = $4, updated_at = $5 WHERE id = $6",
                &[&name, &desc, &input.color, &input.icon, &now_str, &space_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Espace introuvable.".into()));
        }
        let row = client
            .query_one(
                "SELECT id, name, description, color, icon, created_by, created_at, updated_at FROM spaces WHERE id = $1",
                &[&space_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        map_space(&row, ScopeRole::Admin)
    }

    pub(super) fn pg_spaces_delete(&self, space_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let deleted = client
            .execute("DELETE FROM spaces WHERE id = $1", &[&space_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Espace introuvable.".into()));
        }
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        Ok(())
    }

    pub(super) fn pg_spaces_list_members(&self, space_id: Uuid) -> AppResult<Vec<SpaceMember>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT sm.space_id, sm.user_id, u.email, u.display_name, u.avatar_color, u.global_role, sm.role, sm.created_at
                 FROM space_members sm
                 JOIN users u ON u.id = sm.user_id
                 WHERE sm.space_id = $1
                 ORDER BY LOWER(u.display_name) ASC",
                &[&space_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(SpaceMember {
                space_id: parse_uuid(r.get::<_, &str>(0))?,
                user_id: parse_uuid(r.get::<_, &str>(1))?,
                email: r.get(2),
                display_name: r.get(3),
                avatar_color: r.get(4),
                global_role: parse_global_role(r.get::<_, &str>(5))?,
                role: parse_scope_role(r.get::<_, &str>(6))?,
                created_at: parse_dt(r.get::<_, &str>(7))?,
            });
        }
        Ok(list)
    }

    pub(super) fn pg_spaces_upsert_member(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        role: ScopeRole,
    ) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        client
            .execute(
                "INSERT INTO space_members (space_id, user_id, role, created_at)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT(space_id, user_id) DO UPDATE SET role = EXCLUDED.role",
                &[
                    &space_id.to_string(),
                    &user_id.to_string(),
                    &scope_role_str(role),
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        Ok(())
    }

    pub(super) fn pg_spaces_remove_member(&self, space_id: Uuid, user_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM space_members WHERE space_id = $1 AND user_id = $2",
                &[&space_id.to_string(), &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        Ok(())
    }

    pub(super) fn pg_folders_list(&self, space_id: Uuid) -> AppResult<Vec<Folder>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT id, space_id, name, color, position, created_at, updated_at
                 FROM folders WHERE space_id = $1 ORDER BY position ASC, LOWER(name) ASC",
                &[&space_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        rows.iter().map(map_folder).collect()
    }

    pub(super) fn pg_folders_get(&self, folder_id: Uuid) -> AppResult<Option<Folder>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT id, space_id, name, color, position, created_at, updated_at FROM folders WHERE id = $1",
                &[&folder_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(map_folder(&r)?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_folders_create(&self, input: CreateFolderInput) -> AppResult<Folder> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let name = input.name.trim().to_string();
        let pos_row = client
            .query_one(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM folders WHERE space_id = $1",
                &[&input.space_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let next_pos: i64 = pos_row.get(0);

        client
            .execute(
                "INSERT INTO folders (id, space_id, name, color, position, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)",
                &[
                    &id.to_string(),
                    &input.space_id.to_string(),
                    &name,
                    &input.color,
                    &next_pos,
                    &now_str,
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);

        Ok(Folder {
            id,
            space_id: input.space_id,
            name,
            color: input.color,
            position: next_pos,
            created_at: now,
            updated_at: now,
        })
    }

    pub(super) fn pg_folders_update(
        &self,
        folder_id: Uuid,
        input: UpdateFolderInput,
    ) -> AppResult<Folder> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        let name = input.name.trim().to_string();
        let updated = client
            .execute(
                "UPDATE folders SET name = $1, color = $2, position = $3, updated_at = $4 WHERE id = $5",
                &[&name, &input.color, &input.position, &now_str, &folder_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Dossier introuvable.".into()));
        }
        let row = client
            .query_one(
                "SELECT id, space_id, name, color, position, created_at, updated_at FROM folders WHERE id = $1",
                &[&folder_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        map_folder(&row)
    }

    pub(super) fn pg_folders_delete(&self, folder_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let deleted = client
            .execute("DELETE FROM folders WHERE id = $1", &[&folder_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Dossier introuvable.".into()));
        }
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        Ok(())
    }
}
