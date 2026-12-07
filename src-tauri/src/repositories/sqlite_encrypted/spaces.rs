use super::{
    parse_dt_col, parse_global_role, parse_scope_role, parse_uuid_col, scope_role_str,
    SqliteEncryptedStore,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::{GlobalRole, ScopeRole};
use crate::domain::space::{
    CreateFolderInput, CreateSpaceInput, Folder, Space, SpaceMember, UpdateFolderInput,
    UpdateSpaceInput,
};
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

fn map_space_row(row: &rusqlite::Row<'_>, effective_role: ScopeRole) -> rusqlite::Result<Space> {
    let id = parse_uuid_col(0, &row.get::<_, String>(0)?)?;
    let name: String = row.get(1)?;
    let description: String = row.get(2)?;
    let color: String = row.get(3)?;
    let icon: String = row.get(4)?;
    let created_by = parse_uuid_col(5, &row.get::<_, String>(5)?)?;
    let created_at = parse_dt_col(6, &row.get::<_, String>(6)?)?;
    let updated_at = parse_dt_col(7, &row.get::<_, String>(7)?)?;

    Ok(Space {
        id,
        name,
        description,
        color,
        icon,
        created_by,
        created_at,
        updated_at,
        effective_role,
    })
}

fn map_folder_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Folder> {
    Ok(Folder {
        id: parse_uuid_col(0, &row.get::<_, String>(0)?)?,
        space_id: parse_uuid_col(1, &row.get::<_, String>(1)?)?,
        name: row.get(2)?,
        color: row.get(3)?,
        position: row.get(4)?,
        created_at: parse_dt_col(5, &row.get::<_, String>(5)?)?,
        updated_at: parse_dt_col(6, &row.get::<_, String>(6)?)?,
    })
}

impl SqliteEncryptedStore {
    pub(super) fn spaces_get_role(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        if global_role == GlobalRole::Admin {
            return Ok(Some(ScopeRole::Admin));
        }

        let conn = self.lock_conn()?;
        let role_str: Option<String> = conn
            .query_row(
                "SELECT role FROM space_members WHERE space_id = ?1 AND user_id = ?2",
                params![space_id.to_string(), user_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(format!("Lecture rôle espace échouée : {e}")))?;

        match role_str {
            Some(r) => Ok(Some(parse_scope_role(&r)?)),
            None => Ok(None),
        }
    }

    pub(super) fn spaces_list_for_user(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Vec<Space>> {
        let conn = self.lock_conn()?;
        let mut spaces = Vec::new();

        if global_role == GlobalRole::Admin {
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, description, color, icon, created_by, created_at, updated_at
                     FROM spaces ORDER BY name COLLATE NOCASE ASC",
                )
                .map_err(|e| AppError::Storage(format!("Liste espaces échouée : {e}")))?;

            let rows = stmt
                .query_map([], |row| map_space_row(row, ScopeRole::Admin))
                .map_err(|e| AppError::Storage(format!("Lecture espaces échouée : {e}")))?;

            for row in rows {
                spaces.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
            }
            return Ok(spaces);
        }

        // Un membre voit tout espace où il a un droit direct OU un droit explicite sur un projet enfant.
        let mut stmt = conn
            .prepare(
                "SELECT s.id, s.name, s.description, s.color, s.icon, s.created_by, s.created_at, s.updated_at,
                        COALESCE(sm.role, 'READER') AS eff_role
                 FROM spaces s
                 LEFT JOIN space_members sm ON sm.space_id = s.id AND sm.user_id = ?1
                 WHERE sm.user_id IS NOT NULL
                    OR EXISTS (
                        SELECT 1 FROM projects p
                        JOIN project_members pm ON pm.project_id = p.id
                        WHERE p.space_id = s.id AND pm.user_id = ?1
                    )
                 ORDER BY s.name COLLATE NOCASE ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste espaces membre échouée : {e}")))?;

        let rows = stmt
            .query_map([user_id.to_string()], |row| {
                let role_raw: String = row.get(8)?;
                let eff = parse_scope_role(&role_raw).map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        8,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?;
                map_space_row(row, eff)
            })
            .map_err(|e| AppError::Storage(format!("Lecture espaces membre échouée : {e}")))?;

        for row in rows {
            spaces.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }

        Ok(spaces)
    }

    pub(super) fn spaces_get(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Space>> {
        let Some(role) = self.spaces_get_role(space_id, user_id, global_role)? else {
            return Ok(None);
        };
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, name, description, color, icon, created_by, created_at, updated_at
             FROM spaces WHERE id = ?1",
            [space_id.to_string()],
            |row| map_space_row(row, role),
        )
        .optional()
        .map_err(|e| AppError::Storage(format!("Lecture espace échouée : {e}")))
    }

    pub(super) fn spaces_create(&self, input: CreateSpaceInput) -> AppResult<Space> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        conn.execute(
            "INSERT INTO spaces (id, name, description, color, icon, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id.to_string(),
                input.name.trim(),
                input.description.trim(),
                input.color,
                input.icon,
                input.created_by.to_string(),
                now_str,
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création de l'espace échouée : {e}")))?;

        // Le créateur reçoit automatiquement le rôle ADMIN sur son espace
        conn.execute(
            "INSERT OR IGNORE INTO space_members (space_id, user_id, role, created_at)
             VALUES (?1, ?2, 'ADMIN', ?3)",
            params![id.to_string(), input.created_by.to_string(), now_str],
        )
        .map_err(|e| AppError::Storage(format!("Attribution rôle créateur échouée : {e}")))?;

        self.persist_locked(&conn)?;

        Ok(Space {
            id,
            name: input.name.trim().to_string(),
            description: input.description.trim().to_string(),
            color: input.color,
            icon: input.icon,
            created_by: input.created_by,
            created_at: now,
            updated_at: now,
            effective_role: ScopeRole::Admin,
        })
    }

    pub(super) fn spaces_update(
        &self,
        space_id: Uuid,
        input: UpdateSpaceInput,
    ) -> AppResult<Space> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE spaces SET name = ?1, description = ?2, color = ?3, icon = ?4, updated_at = ?5 WHERE id = ?6",
                params![
                    input.name.trim(),
                    input.description.trim(),
                    input.color,
                    input.icon,
                    now_str,
                    space_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour de l'espace échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Espace introuvable.".into()));
        }

        let space = conn
            .query_row(
                "SELECT id, name, description, color, icon, created_by, created_at, updated_at
                 FROM spaces WHERE id = ?1",
                [space_id.to_string()],
                |row| map_space_row(row, ScopeRole::Admin),
            )
            .map_err(|e| AppError::Storage(format!("Relecture espace échouée : {e}")))?;

        self.persist_locked(&conn)?;
        Ok(space)
    }

    pub(super) fn spaces_delete(&self, space_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let deleted = conn
            .execute("DELETE FROM spaces WHERE id = ?1", [space_id.to_string()])
            .map_err(|e| AppError::Storage(format!("Suppression espace échouée : {e}")))?;

        if deleted == 0 {
            return Err(AppError::NotFound("Espace introuvable.".into()));
        }

        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn spaces_list_members(&self, space_id: Uuid) -> AppResult<Vec<SpaceMember>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT sm.space_id, sm.user_id, u.email, u.display_name, u.avatar_color, u.global_role, sm.role, sm.created_at
                 FROM space_members sm
                 JOIN users u ON u.id = sm.user_id
                 WHERE sm.space_id = ?1
                 ORDER BY u.display_name COLLATE NOCASE ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste membres espace échouée : {e}")))?;

        let rows = stmt
            .query_map([space_id.to_string()], |row| {
                Ok(SpaceMember {
                    space_id: parse_uuid_col(0, &row.get::<_, String>(0)?)?,
                    user_id: parse_uuid_col(1, &row.get::<_, String>(1)?)?,
                    email: row.get(2)?,
                    display_name: row.get(3)?,
                    avatar_color: row.get(4)?,
                    global_role: parse_global_role(&row.get::<_, String>(5)?).map_err(|e| {
                        rusqlite::Error::FromSqlConversionFailure(
                            5,
                            rusqlite::types::Type::Text,
                            Box::new(e),
                        )
                    })?,
                    role: parse_scope_role(&row.get::<_, String>(6)?).map_err(|e| {
                        rusqlite::Error::FromSqlConversionFailure(
                            6,
                            rusqlite::types::Type::Text,
                            Box::new(e),
                        )
                    })?,
                    created_at: parse_dt_col(7, &row.get::<_, String>(7)?)?,
                })
            })
            .map_err(|e| AppError::Storage(format!("Lecture membres espace échouée : {e}")))?;

        let mut list = Vec::new();
        for row in rows {
            list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn spaces_upsert_member(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        role: ScopeRole,
    ) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO space_members (space_id, user_id, role, created_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(space_id, user_id) DO UPDATE SET role = excluded.role",
            params![
                space_id.to_string(),
                user_id.to_string(),
                scope_role_str(role),
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Affectation membre espace échouée : {e}")))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn spaces_remove_member(&self, space_id: Uuid, user_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "DELETE FROM space_members WHERE space_id = ?1 AND user_id = ?2",
            params![space_id.to_string(), user_id.to_string()],
        )
        .map_err(|e| AppError::Storage(format!("Retrait membre espace échoué : {e}")))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn folders_list(&self, space_id: Uuid) -> AppResult<Vec<Folder>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, space_id, name, color, position, created_at, updated_at
                 FROM folders WHERE space_id = ?1 ORDER BY position ASC, name COLLATE NOCASE ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste dossiers échouée : {e}")))?;

        let rows = stmt
            .query_map([space_id.to_string()], map_folder_row)
            .map_err(|e| AppError::Storage(format!("Lecture dossiers échouée : {e}")))?;

        let mut list = Vec::new();
        for row in rows {
            list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn folders_get(&self, folder_id: Uuid) -> AppResult<Option<Folder>> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, space_id, name, color, position, created_at, updated_at FROM folders WHERE id = ?1",
            [folder_id.to_string()],
            map_folder_row,
        )
        .optional()
        .map_err(|e| AppError::Storage(format!("Lecture dossier échouée : {e}")))
    }

    pub(super) fn folders_create(&self, input: CreateFolderInput) -> AppResult<Folder> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM folders WHERE space_id = ?1",
                [input.space_id.to_string()],
                |r| r.get(0),
            )
            .unwrap_or(0);

        conn.execute(
            "INSERT INTO folders (id, space_id, name, color, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id.to_string(),
                input.space_id.to_string(),
                input.name.trim(),
                input.color,
                next_pos,
                now_str,
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création dossier échouée : {e}")))?;

        self.persist_locked(&conn)?;

        Ok(Folder {
            id,
            space_id: input.space_id,
            name: input.name.trim().to_string(),
            color: input.color,
            position: next_pos,
            created_at: now,
            updated_at: now,
        })
    }

    pub(super) fn folders_update(
        &self,
        folder_id: Uuid,
        input: UpdateFolderInput,
    ) -> AppResult<Folder> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE folders SET name = ?1, color = ?2, position = ?3, updated_at = ?4 WHERE id = ?5",
                params![
                    input.name.trim(),
                    input.color,
                    input.position,
                    now_str,
                    folder_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour dossier échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Dossier introuvable.".into()));
        }

        let folder = conn
            .query_row(
                "SELECT id, space_id, name, color, position, created_at, updated_at FROM folders WHERE id = ?1",
                [folder_id.to_string()],
                map_folder_row,
            )
            .map_err(|e| AppError::Storage(format!("Relecture dossier échouée : {e}")))?;

        self.persist_locked(&conn)?;
        Ok(folder)
    }

    pub(super) fn folders_delete(&self, folder_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let deleted = conn
            .execute("DELETE FROM folders WHERE id = ?1", [folder_id.to_string()])
            .map_err(|e| AppError::Storage(format!("Suppression dossier échouée : {e}")))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Dossier introuvable.".into()));
        }
        self.persist_locked(&conn)?;
        Ok(())
    }
}
