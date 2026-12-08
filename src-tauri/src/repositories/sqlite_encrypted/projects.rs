use super::{
    parse_dt_col, parse_global_role, parse_scope_role, parse_uuid_col, scope_role_str,
    SqliteEncryptedStore,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::project::{
    CloneTemplateInput, CreateCustomFieldInput, CreateProjectInput, CreateStatusInput, CustomField,
    CustomFieldType, Project, ProjectMember, ProjectStatus, StatusCategory,
    UpdateCustomFieldInput, UpdateProjectInput, UpdateStatusInput,
};
use crate::domain::rbac::{GlobalRole, ScopeRole};
use chrono::{Duration, NaiveDate, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;
use uuid::Uuid;

fn map_project_row(row: &rusqlite::Row<'_>, effective_role: ScopeRole) -> rusqlite::Result<Project> {
    let folder_str: Option<String> = row.get(2)?;
    let folder_id = match folder_str {
        Some(s) => Some(parse_uuid_col(2, &s)?),
        None => None,
    };

    Ok(Project {
        id: parse_uuid_col(0, &row.get::<_, String>(0)?)?,
        space_id: parse_uuid_col(1, &row.get::<_, String>(1)?)?,
        folder_id,
        name: row.get(3)?,
        description: row.get(4)?,
        color: row.get(5)?,
        icon: row.get(6)?,
        is_template: row.get::<_, i64>(7)? != 0,
        start_date: row.get(8)?,
        due_date: row.get(9)?,
        end_date: row.get(13)?,
        created_by: parse_uuid_col(10, &row.get::<_, String>(10)?)?,
        created_at: parse_dt_col(11, &row.get::<_, String>(11)?)?,
        updated_at: parse_dt_col(12, &row.get::<_, String>(12)?)?,
        effective_role,
    })
}

fn map_status_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<ProjectStatus> {
    let cat_raw: String = row.get(4)?;
    let category = StatusCategory::parse(&cat_raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            4,
            rusqlite::types::Type::Text,
            Box::new(AppError::Storage(format!("Catégorie statut inconnue : {cat_raw}"))),
        )
    })?;

    Ok(ProjectStatus {
        id: parse_uuid_col(0, &row.get::<_, String>(0)?)?,
        project_id: parse_uuid_col(1, &row.get::<_, String>(1)?)?,
        name: row.get(2)?,
        color: row.get(3)?,
        category,
        position: row.get(5)?,
        is_default: row.get::<_, i64>(6)? != 0,
    })
}

fn map_custom_field_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CustomField> {
    let type_raw: String = row.get(3)?;
    let field_type = CustomFieldType::parse(&type_raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            3,
            rusqlite::types::Type::Text,
            Box::new(AppError::Storage(format!("Type champ custom inconnu : {type_raw}"))),
        )
    })?;
    let options_json: String = row.get(4)?;
    let options: Vec<String> = serde_json::from_str(&options_json).unwrap_or_default();

    Ok(CustomField {
        id: parse_uuid_col(0, &row.get::<_, String>(0)?)?,
        project_id: parse_uuid_col(1, &row.get::<_, String>(1)?)?,
        name: row.get(2)?,
        field_type,
        options,
        position: row.get(5)?,
        is_required: row.get::<_, i64>(6)? != 0,
        created_at: parse_dt_col(7, &row.get::<_, String>(7)?)?,
    })
}

fn shift_iso_date(raw: Option<&str>, offset_days: Option<i64>) -> Option<String> {
    let date_str = raw?;
    let Some(days) = offset_days else {
        return Some(date_str.to_string());
    };
    if let Ok(parsed) = NaiveDate::parse_from_str(date_str, "%Y-%m-%d") {
        if let Some(shifted) = parsed.checked_add_signed(Duration::days(days)) {
            return Some(shifted.format("%Y-%m-%d").to_string());
        }
    }
    Some(date_str.to_string())
}

fn insert_default_statuses(conn: &Connection, project_id: Uuid) -> AppResult<()> {
    let defaults = [
        ("À faire", "#64748B", StatusCategory::Todo, 0, 1),
        ("En cours", "#3B82F6", StatusCategory::InProgress, 1, 0),
        ("Terminé", "#10B981", StatusCategory::Done, 2, 0),
    ];

    for (name, color, cat, pos, is_def) in defaults {
        conn.execute(
            "INSERT INTO project_statuses (id, project_id, name, color, category, position, is_default)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                Uuid::new_v4().to_string(),
                project_id.to_string(),
                name,
                color,
                cat.as_str(),
                pos,
                is_def,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création statuts par défaut échouée : {e}")))?;
    }
    Ok(())
}

impl SqliteEncryptedStore {
    pub(super) fn projects_get_effective_role(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        if global_role == GlobalRole::Admin {
            return Ok(Some(ScopeRole::Admin));
        }

        let conn = self.lock_conn()?;
        // La surcharge `project_members` prime sur `space_members`.
        let role_str: Option<String> = conn
            .query_row(
                "SELECT COALESCE(pm.role, sm.role)
                 FROM projects p
                 LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?2
                 LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = ?2
                 WHERE p.id = ?1",
                params![project_id.to_string(), user_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(format!("Résolution rôle projet échouée : {e}")))?
            .flatten();

        match role_str {
            Some(raw) => Ok(Some(parse_scope_role(&raw)?)),
            None => Ok(None),
        }
    }

    pub(super) fn projects_list_for_user(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
        include_templates: bool,
    ) -> AppResult<Vec<Project>> {
        let conn = self.lock_conn()?;
        let mut list = Vec::new();
        let tpl_clause = if include_templates {
            ""
        } else {
            " AND p.is_template = 0"
        };

        if global_role == GlobalRole::Admin {
            let sql = format!(
                "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date
                 FROM projects p
                 WHERE p.space_id = ?1{tpl_clause}
                 ORDER BY p.is_template ASC, p.name COLLATE NOCASE ASC"
            );
            let mut stmt = conn
                .prepare(&sql)
                .map_err(|e| AppError::Storage(format!("Liste projets échouée : {e}")))?;
            let rows = stmt
                .query_map([space_id.to_string()], |row| {
                    map_project_row(row, ScopeRole::Admin)
                })
                .map_err(|e| AppError::Storage(format!("Lecture projets échouée : {e}")))?;
            for row in rows {
                list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
            }
            return Ok(list);
        }

        let sql = format!(
            "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date,
                    COALESCE(pm.role, sm.role) AS eff_role
             FROM projects p
             LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?2
             LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = ?2
             WHERE p.space_id = ?1 AND COALESCE(pm.role, sm.role) IS NOT NULL{tpl_clause}
             ORDER BY p.is_template ASC, p.name COLLATE NOCASE ASC"
        );
        let mut stmt = conn
            .prepare(&sql)
            .map_err(|e| AppError::Storage(format!("Liste projets membre échouée : {e}")))?;
        let rows = stmt
            .query_map(params![space_id.to_string(), user_id.to_string()], |row| {
                let eff_raw: String = row.get(14)?;
                let eff = parse_scope_role(&eff_raw).map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        14,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?;
                map_project_row(row, eff)
            })
            .map_err(|e| AppError::Storage(format!("Lecture projets membre échouée : {e}")))?;

        for row in rows {
            list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn projects_list_templates(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Vec<Project>> {
        let conn = self.lock_conn()?;
        let mut list = Vec::new();

        if global_role == GlobalRole::Admin {
            let mut stmt = conn
                .prepare(
                    "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date
                     FROM projects p WHERE p.is_template = 1 ORDER BY p.name COLLATE NOCASE ASC",
                )
                .map_err(|e| AppError::Storage(format!("Liste templates échouée : {e}")))?;
            let rows = stmt
                .query_map([], |row| map_project_row(row, ScopeRole::Admin))
                .map_err(|e| AppError::Storage(format!("Lecture templates échouée : {e}")))?;
            for row in rows {
                list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
            }
            return Ok(list);
        }

        let mut stmt = conn
            .prepare(
                "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date,
                        COALESCE(pm.role, sm.role) AS eff_role
                 FROM projects p
                 LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?1
                 LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = ?1
                 WHERE p.is_template = 1 AND COALESCE(pm.role, sm.role) IS NOT NULL
                 ORDER BY p.name COLLATE NOCASE ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste templates membre échouée : {e}")))?;
        let rows = stmt
            .query_map([user_id.to_string()], |row| {
                let eff_raw: String = row.get(14)?;
                let eff = parse_scope_role(&eff_raw).map_err(|e| {
                    rusqlite::Error::FromSqlConversionFailure(
                        14,
                        rusqlite::types::Type::Text,
                        Box::new(e),
                    )
                })?;
                map_project_row(row, eff)
            })
            .map_err(|e| AppError::Storage(format!("Lecture templates membre échouée : {e}")))?;

        for row in rows {
            list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn projects_get(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Project>> {
        let Some(role) = self.projects_get_effective_role(project_id, user_id, global_role)? else {
            return Ok(None);
        };
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at, end_date
             FROM projects WHERE id = ?1",
            [project_id.to_string()],
            |row| map_project_row(row, role),
        )
        .optional()
        .map_err(|e| AppError::Storage(format!("Lecture projet échouée : {e}")))
    }

    pub(super) fn projects_create(&self, input: CreateProjectInput) -> AppResult<Project> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        conn.execute(
            "INSERT INTO projects (id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, end_date, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
            params![
                id.to_string(),
                input.space_id.to_string(),
                input.folder_id.map(|f| f.to_string()),
                input.name.trim(),
                input.description.trim(),
                input.color,
                input.icon,
                if input.is_template { 1 } else { 0 },
                input.start_date,
                input.due_date,
                input.end_date,
                input.created_by.to_string(),
                now_str,
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création projet échouée : {e}")))?;

        insert_default_statuses(&conn, id)?;
        self.persist_locked(&conn)?;

        Ok(Project {
            id,
            space_id: input.space_id,
            folder_id: input.folder_id,
            name: input.name.trim().to_string(),
            description: input.description.trim().to_string(),
            color: input.color,
            icon: input.icon,
            is_template: input.is_template,
            start_date: input.start_date,
            due_date: input.due_date,
            end_date: input.end_date,
            created_by: input.created_by,
            created_at: now,
            updated_at: now,
            effective_role: ScopeRole::Admin,
        })
    }

    pub(super) fn projects_update(
        &self,
        project_id: Uuid,
        input: UpdateProjectInput,
    ) -> AppResult<Project> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE projects
                 SET folder_id = ?1, name = ?2, description = ?3, color = ?4, icon = ?5, is_template = ?6, start_date = ?7, due_date = ?8, end_date = ?9, updated_at = ?10
                 WHERE id = ?11",
                params![
                    input.folder_id.map(|f| f.to_string()),
                    input.name.trim(),
                    input.description.trim(),
                    input.color,
                    input.icon,
                    if input.is_template { 1 } else { 0 },
                    input.start_date,
                    input.due_date,
                    input.end_date,
                    now_str,
                    project_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour projet échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Projet introuvable.".into()));
        }

        let project = conn
            .query_row(
                "SELECT id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at, end_date
                 FROM projects WHERE id = ?1",
                [project_id.to_string()],
                |row| map_project_row(row, ScopeRole::Admin),
            )
            .map_err(|e| AppError::Storage(format!("Relecture projet échouée : {e}")))?;

        self.persist_locked(&conn)?;
        Ok(project)
    }

    pub(super) fn projects_delete(&self, project_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let deleted = conn
            .execute("DELETE FROM projects WHERE id = ?1", [project_id.to_string()])
            .map_err(|e| AppError::Storage(format!("Suppression projet échouée : {e}")))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Projet introuvable.".into()));
        }
        self.persist_locked(&conn)?;
        Ok(())
    }

    /// Clonage profond d'un template vers un espace cible :
    /// statuts, champs personnalisés, tâches, sous-tâches, checklists, dépendances et valeurs de champs
    /// avec décalage automatique des dates.
    pub(super) fn projects_clone_from_template(&self, input: CloneTemplateInput) -> AppResult<Project> {
        let conn = self.lock_conn()?;
        let tpl = conn
            .query_row(
                "SELECT id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at, end_date
                 FROM projects WHERE id = ?1",
                [input.template_id.to_string()],
                |row| map_project_row(row, ScopeRole::Admin),
            )
            .optional()
            .map_err(|e| AppError::Storage(format!("Lecture template échouée : {e}")))?
            .ok_or_else(|| AppError::NotFound("Template introuvable.".into()))?;

        let day_offset = match (input.new_start_date, tpl.start_date.as_deref()) {
            (Some(target_start), Some(orig_str)) => {
                NaiveDate::parse_from_str(orig_str, "%Y-%m-%d")
                    .ok()
                    .map(|orig| (target_start - orig).num_days())
            }
            _ => None,
        };

        let new_start = input
            .new_start_date
            .map(|d| d.format("%Y-%m-%d").to_string())
            .or_else(|| shift_iso_date(tpl.start_date.as_deref(), day_offset));
        let new_due = shift_iso_date(tpl.due_date.as_deref(), day_offset);

        let new_project_id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        conn.execute(
            "INSERT INTO projects (id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10, ?11, ?12)",
            params![
                new_project_id.to_string(),
                input.target_space_id.to_string(),
                input.target_folder_id.map(|f| f.to_string()),
                input.new_name.trim(),
                tpl.description,
                tpl.color,
                tpl.icon,
                new_start,
                new_due,
                input.created_by.to_string(),
                now_str,
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Clonage en-tête projet échoué : {e}")))?;

        // 1. Clonage des statuts
        let mut status_map: HashMap<String, String> = HashMap::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, color, category, position, is_default
                     FROM project_statuses WHERE project_id = ?1 ORDER BY position ASC",
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let orig_statuses: Vec<(String, String, String, String, i64, i64)> = stmt
                .query_map([tpl.id.to_string()], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
                })
                .map_err(|e| AppError::Storage(e.to_string()))?
                .collect::<Result<_, _>>()
                .map_err(|e| AppError::Storage(e.to_string()))?;

            if orig_statuses.is_empty() {
                insert_default_statuses(&conn, new_project_id)?;
            } else {
                for (old_id, name, color, category, position, is_default) in orig_statuses {
                    let new_id = Uuid::new_v4().to_string();
                    conn.execute(
                        "INSERT INTO project_statuses (id, project_id, name, color, category, position, is_default)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        params![
                            new_id,
                            new_project_id.to_string(),
                            name,
                            color,
                            category,
                            position,
                            is_default
                        ],
                    )
                    .map_err(|e| AppError::Storage(format!("Clonage statut échoué : {e}")))?;
                    status_map.insert(old_id, new_id);
                }
            }
        }

        // 2. Clonage des champs personnalisés
        let mut field_map: HashMap<String, String> = HashMap::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT id, name, field_type, options_json, position, is_required
                     FROM custom_fields WHERE project_id = ?1 ORDER BY position ASC",
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let orig_fields: Vec<(String, String, String, String, i64, i64)> = stmt
                .query_map([tpl.id.to_string()], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
                })
                .map_err(|e| AppError::Storage(e.to_string()))?
                .collect::<Result<_, _>>()
                .map_err(|e| AppError::Storage(e.to_string()))?;

            for (old_id, name, field_type, options_json, position, is_required) in orig_fields {
                let new_id = Uuid::new_v4().to_string();
                conn.execute(
                    "INSERT INTO custom_fields (id, project_id, name, field_type, options_json, position, is_required, created_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        new_id,
                        new_project_id.to_string(),
                        name,
                        field_type,
                        options_json,
                        position,
                        is_required,
                        now_str
                    ],
                )
                .map_err(|e| AppError::Storage(format!("Clonage champ custom échoué : {e}")))?;
                field_map.insert(old_id, new_id);
            }
        }

        // 3. Clonage des tâches + sous-tâches (2 passes pour remapper parent_task_id)
        let mut task_map: HashMap<String, String> = HashMap::new();
        let mut parent_links: Vec<(String, String)> = Vec::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT id, parent_task_id, status_id, title, description, priority, assignee_id, start_date, due_date, estimated_minutes, position, is_milestone
                     FROM tasks WHERE project_id = ?1 ORDER BY position ASC",
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;

            #[allow(clippy::type_complexity)]
            let orig_tasks: Vec<(
                String,
                Option<String>,
                String,
                String,
                String,
                String,
                Option<String>,
                Option<String>,
                Option<String>,
                Option<i64>,
                i64,
                i64,
            )> = stmt
                .query_map([tpl.id.to_string()], |r| {
                    Ok((
                        r.get(0)?,
                        r.get(1)?,
                        r.get(2)?,
                        r.get(3)?,
                        r.get(4)?,
                        r.get(5)?,
                        r.get(6)?,
                        r.get(7)?,
                        r.get(8)?,
                        r.get(9)?,
                        r.get(10)?,
                        r.get(11)?,
                    ))
                })
                .map_err(|e| AppError::Storage(e.to_string()))?
                .collect::<Result<_, _>>()
                .map_err(|e| AppError::Storage(e.to_string()))?;

            for (
                old_id,
                old_parent,
                old_status,
                title,
                description,
                priority,
                assignee_id,
                start_date,
                due_date,
                estimated_minutes,
                position,
                is_milestone,
            ) in orig_tasks
            {
                let Some(mapped_status) = status_map.get(&old_status) else {
                    continue;
                };
                let new_id = Uuid::new_v4().to_string();
                let shifted_start = shift_iso_date(start_date.as_deref(), day_offset);
                let shifted_due = shift_iso_date(due_date.as_deref(), day_offset);

                conn.execute(
                    "INSERT INTO tasks (id, project_id, parent_task_id, status_id, title, description, priority, assignee_id, start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at)
                     VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                    params![
                        new_id,
                        new_project_id.to_string(),
                        mapped_status,
                        title,
                        description,
                        priority,
                        assignee_id,
                        shifted_start,
                        shifted_due,
                        estimated_minutes,
                        position,
                        is_milestone,
                        input.created_by.to_string(),
                        now_str,
                        now_str,
                    ],
                )
                .map_err(|e| AppError::Storage(format!("Clonage tâche échoué : {e}")))?;

                if let Some(parent_old) = old_parent {
                    parent_links.push((new_id.clone(), parent_old));
                }
                task_map.insert(old_id, new_id);
            }
        }

        for (new_child_id, old_parent_id) in parent_links {
            if let Some(new_parent_id) = task_map.get(&old_parent_id) {
                conn.execute(
                    "UPDATE tasks SET parent_task_id = ?1 WHERE id = ?2",
                    params![new_parent_id, new_child_id],
                )
                .map_err(|e| AppError::Storage(format!("Remappage sous-tâche échoué : {e}")))?;
            }
        }

        // 4. Clonage des checklists, dépendances et valeurs de champs personnalisés
        for (old_task_id, new_task_id) in &task_map {
            let mut chk_stmt = conn
                .prepare("SELECT title, position FROM checklist_items WHERE task_id = ?1 ORDER BY position ASC")
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let items: Vec<(String, i64)> = chk_stmt
                .query_map([old_task_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| AppError::Storage(e.to_string()))?
                .collect::<Result<_, _>>()
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for (title, position) in items {
                conn.execute(
                    "INSERT INTO checklist_items (id, task_id, title, is_done, position, created_at)
                     VALUES (?1, ?2, ?3, 0, ?4, ?5)",
                    params![Uuid::new_v4().to_string(), new_task_id, title, position, now_str],
                )
                .map_err(|e| AppError::Storage(format!("Clonage checklist échoué : {e}")))?;
            }

            let mut val_stmt = conn
                .prepare("SELECT custom_field_id, value_json FROM custom_field_values WHERE task_id = ?1")
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let vals: Vec<(String, String)> = val_stmt
                .query_map([old_task_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| AppError::Storage(e.to_string()))?
                .collect::<Result<_, _>>()
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for (old_field_id, value_json) in vals {
                if let Some(new_field_id) = field_map.get(&old_field_id) {
                    conn.execute(
                        "INSERT INTO custom_field_values (task_id, custom_field_id, value_json) VALUES (?1, ?2, ?3)",
                        params![new_task_id, new_field_id, value_json],
                    )
                    .map_err(|e| AppError::Storage(format!("Clonage valeur champ échoué : {e}")))?;
                }
            }
        }

        for (old_task_id, new_task_id) in &task_map {
            let mut dep_stmt = conn
                .prepare("SELECT depends_on_task_id, dependency_type FROM task_dependencies WHERE task_id = ?1")
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let deps: Vec<(String, String)> = dep_stmt
                .query_map([old_task_id], |r| Ok((r.get(0)?, r.get(1)?)))
                .map_err(|e| AppError::Storage(e.to_string()))?
                .collect::<Result<_, _>>()
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for (old_dep_id, dep_type) in deps {
                if let Some(new_dep_id) = task_map.get(&old_dep_id) {
                    conn.execute(
                        "INSERT OR IGNORE INTO task_dependencies (id, task_id, depends_on_task_id, dependency_type, created_at)
                         VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![Uuid::new_v4().to_string(), new_task_id, new_dep_id, dep_type, now_str],
                    )
                    .map_err(|e| AppError::Storage(format!("Clonage dépendance échoué : {e}")))?;
                }
            }
        }

        self.persist_locked(&conn)?;

        Ok(Project {
            id: new_project_id,
            space_id: input.target_space_id,
            folder_id: input.target_folder_id,
            name: input.new_name.trim().to_string(),
            description: tpl.description,
            color: tpl.color,
            icon: tpl.icon,
            is_template: false,
            start_date: new_start,
            due_date: new_due,
            end_date: None,
            created_by: input.created_by,
            created_at: now,
            updated_at: now,
            effective_role: ScopeRole::Admin,
        })
    }

    pub(super) fn projects_list_members(&self, project_id: Uuid) -> AppResult<Vec<ProjectMember>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT pm.project_id, pm.user_id, u.email, u.display_name, u.avatar_color, u.global_role, pm.role, pm.created_at
                 FROM project_members pm
                 JOIN users u ON u.id = pm.user_id
                 WHERE pm.project_id = ?1
                 ORDER BY u.display_name COLLATE NOCASE ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste membres projet échouée : {e}")))?;

        let rows = stmt
            .query_map([project_id.to_string()], |row| {
                Ok(ProjectMember {
                    project_id: parse_uuid_col(0, &row.get::<_, String>(0)?)?,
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
            .map_err(|e| AppError::Storage(format!("Lecture membres projet échouée : {e}")))?;

        let mut list = Vec::new();
        for row in rows {
            list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn projects_upsert_member(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        role: ScopeRole,
    ) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO project_members (project_id, user_id, role, created_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role",
            params![
                project_id.to_string(),
                user_id.to_string(),
                scope_role_str(role),
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Affectation membre projet échouée : {e}")))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn projects_remove_member(&self, project_id: Uuid, user_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "DELETE FROM project_members WHERE project_id = ?1 AND user_id = ?2",
            params![project_id.to_string(), user_id.to_string()],
        )
        .map_err(|e| AppError::Storage(format!("Retrait membre projet échoué : {e}")))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn statuses_list(&self, project_id: Uuid) -> AppResult<Vec<ProjectStatus>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, name, color, category, position, is_default
                 FROM project_statuses WHERE project_id = ?1 ORDER BY position ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste statuts échouée : {e}")))?;
        let rows = stmt
            .query_map([project_id.to_string()], map_status_row)
            .map_err(|e| AppError::Storage(format!("Lecture statuts échouée : {e}")))?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn statuses_get(&self, status_id: Uuid) -> AppResult<Option<ProjectStatus>> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, project_id, name, color, category, position, is_default
             FROM project_statuses WHERE id = ?1",
            [status_id.to_string()],
            map_status_row,
        )
        .optional()
        .map_err(|e| AppError::Storage(format!("Lecture statut échouée : {e}")))
    }

    pub(super) fn statuses_create(&self, input: CreateStatusInput) -> AppResult<ProjectStatus> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM project_statuses WHERE project_id = ?1",
                [input.project_id.to_string()],
                |r| r.get(0),
            )
            .unwrap_or(0);

        conn.execute(
            "INSERT INTO project_statuses (id, project_id, name, color, category, position, is_default)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)",
            params![
                id.to_string(),
                input.project_id.to_string(),
                input.name.trim(),
                input.color,
                input.category.as_str(),
                next_pos,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création statut échouée : {e}")))?;

        self.persist_locked(&conn)?;

        Ok(ProjectStatus {
            id,
            project_id: input.project_id,
            name: input.name.trim().to_string(),
            color: input.color,
            category: input.category,
            position: next_pos,
            is_default: false,
        })
    }

    pub(super) fn statuses_update(
        &self,
        status_id: Uuid,
        input: UpdateStatusInput,
    ) -> AppResult<ProjectStatus> {
        let conn = self.lock_conn()?;
        let updated = conn
            .execute(
                "UPDATE project_statuses SET name = ?1, color = ?2, category = ?3, position = ?4 WHERE id = ?5",
                params![
                    input.name.trim(),
                    input.color,
                    input.category.as_str(),
                    input.position,
                    status_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour statut échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Statut introuvable.".into()));
        }

        let status = conn
            .query_row(
                "SELECT id, project_id, name, color, category, position, is_default FROM project_statuses WHERE id = ?1",
                [status_id.to_string()],
                map_status_row,
            )
            .map_err(|e| AppError::Storage(format!("Relecture statut échouée : {e}")))?;

        self.persist_locked(&conn)?;
        Ok(status)
    }

    pub(super) fn statuses_reorder(
        &self,
        project_id: Uuid,
        ordered_ids: &[Uuid],
    ) -> AppResult<Vec<ProjectStatus>> {
        {
            let conn = self.lock_conn()?;
            for (idx, status_id) in ordered_ids.iter().enumerate() {
                conn.execute(
                    "UPDATE project_statuses SET position = ?1 WHERE id = ?2 AND project_id = ?3",
                    params![idx as i64, status_id.to_string(), project_id.to_string()],
                )
                .map_err(|e| AppError::Storage(format!("Réordonnancement statuts échoué : {e}")))?;
            }
            self.persist_locked(&conn)?;
        }
        self.statuses_list(project_id)
    }

    pub(super) fn statuses_delete(
        &self,
        status_id: Uuid,
        fallback_status_id: Option<Uuid>,
    ) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let project_id_str: String = conn
            .query_row(
                "SELECT project_id FROM project_statuses WHERE id = ?1",
                [status_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?
            .ok_or_else(|| AppError::NotFound("Statut introuvable.".into()))?;

        let total: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM project_statuses WHERE project_id = ?1",
                [&project_id_str],
                |r| r.get(0),
            )
            .unwrap_or(0);
        if total <= 1 {
            return Err(AppError::Validation(
                "Un projet doit conserver au moins un statut.".into(),
            ));
        }

        let tasks_using: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM tasks WHERE status_id = ?1",
                [status_id.to_string()],
                |r| r.get(0),
            )
            .unwrap_or(0);

        if tasks_using > 0 {
            let target = match fallback_status_id {
                Some(id) if id != status_id => id.to_string(),
                _ => conn
                    .query_row(
                        "SELECT id FROM project_statuses WHERE project_id = ?1 AND id != ?2 ORDER BY position ASC LIMIT 1",
                        params![&project_id_str, status_id.to_string()],
                        |r| r.get(0),
                    )
                    .map_err(|e| AppError::Storage(e.to_string()))?,
            };
            conn.execute(
                "UPDATE tasks SET status_id = ?1 WHERE status_id = ?2",
                params![target, status_id.to_string()],
            )
            .map_err(|e| AppError::Storage(format!("Réaffectation tâches échouée : {e}")))?;
        }

        conn.execute(
            "DELETE FROM project_statuses WHERE id = ?1",
            [status_id.to_string()],
        )
        .map_err(|e| AppError::Storage(format!("Suppression statut échouée : {e}")))?;

        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn custom_fields_list(&self, project_id: Uuid) -> AppResult<Vec<CustomField>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, name, field_type, options_json, position, is_required, created_at
                 FROM custom_fields WHERE project_id = ?1 ORDER BY position ASC, created_at ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste champs custom échouée : {e}")))?;
        let rows = stmt
            .query_map([project_id.to_string()], map_custom_field_row)
            .map_err(|e| AppError::Storage(format!("Lecture champs custom échouée : {e}")))?;
        let mut list = Vec::new();
        for row in rows {
            list.push(row.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn custom_fields_get(&self, field_id: Uuid) -> AppResult<Option<CustomField>> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT id, project_id, name, field_type, options_json, position, is_required, created_at
             FROM custom_fields WHERE id = ?1",
            [field_id.to_string()],
            map_custom_field_row,
        )
        .optional()
        .map_err(|e| AppError::Storage(format!("Lecture champ custom échouée : {e}")))
    }

    pub(super) fn custom_fields_create(&self, input: CreateCustomFieldInput) -> AppResult<CustomField> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM custom_fields WHERE project_id = ?1",
                [input.project_id.to_string()],
                |r| r.get(0),
            )
            .unwrap_or(0);
        let options_json = serde_json::to_string(&input.options).unwrap_or_else(|_| "[]".into());

        conn.execute(
            "INSERT INTO custom_fields (id, project_id, name, field_type, options_json, position, is_required, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id.to_string(),
                input.project_id.to_string(),
                input.name.trim(),
                input.field_type.as_str(),
                options_json,
                next_pos,
                if input.is_required { 1 } else { 0 },
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création champ personnalisé échouée : {e}")))?;

        self.persist_locked(&conn)?;

        Ok(CustomField {
            id,
            project_id: input.project_id,
            name: input.name.trim().to_string(),
            field_type: input.field_type,
            options: input.options,
            position: next_pos,
            is_required: input.is_required,
            created_at: now,
        })
    }

    pub(super) fn custom_fields_update(
        &self,
        field_id: Uuid,
        input: UpdateCustomFieldInput,
    ) -> AppResult<CustomField> {
        let conn = self.lock_conn()?;
        let options_json = serde_json::to_string(&input.options).unwrap_or_else(|_| "[]".into());
        let updated = conn
            .execute(
                "UPDATE custom_fields SET name = ?1, options_json = ?2, is_required = ?3, position = ?4 WHERE id = ?5",
                params![
                    input.name.trim(),
                    options_json,
                    if input.is_required { 1 } else { 0 },
                    input.position,
                    field_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour champ personnalisé échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Champ personnalisé introuvable.".into()));
        }

        let field = conn
            .query_row(
                "SELECT id, project_id, name, field_type, options_json, position, is_required, created_at
                 FROM custom_fields WHERE id = ?1",
                [field_id.to_string()],
                map_custom_field_row,
            )
            .map_err(|e| AppError::Storage(format!("Relecture champ custom échouée : {e}")))?;

        self.persist_locked(&conn)?;
        Ok(field)
    }

    pub(super) fn custom_fields_delete(&self, field_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let deleted = conn
            .execute("DELETE FROM custom_fields WHERE id = ?1", [field_id.to_string()])
            .map_err(|e| AppError::Storage(format!("Suppression champ personnalisé échouée : {e}")))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Champ personnalisé introuvable.".into()));
        }
        self.persist_locked(&conn)?;
        Ok(())
    }
}
