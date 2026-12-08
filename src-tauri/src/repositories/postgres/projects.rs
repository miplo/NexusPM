use super::{
    parse_dt, parse_global_role, parse_scope_role, parse_uuid, scope_role_str, PostgresStore,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::project::{
    CloneTemplateInput, CreateCustomFieldInput, CreateProjectInput, CreateStatusInput, CustomField,
    CustomFieldType, Project, ProjectMember, ProjectStatus, StatusCategory,
    UpdateCustomFieldInput, UpdateProjectInput, UpdateStatusInput,
};
use crate::domain::rbac::{GlobalRole, ScopeRole};
use chrono::{Duration, NaiveDate, Utc};
use postgres::{Client, Row};
use std::collections::HashMap;
use uuid::Uuid;

fn map_project(row: &Row, effective_role: ScopeRole) -> AppResult<Project> {
    let folder_str: Option<String> = row.get(2);
    Ok(Project {
        id: parse_uuid(row.get::<_, &str>(0))?,
        space_id: parse_uuid(row.get::<_, &str>(1))?,
        folder_id: match folder_str {
            Some(s) => Some(parse_uuid(&s)?),
            None => None,
        },
        name: row.get(3),
        description: row.get(4),
        color: row.get(5),
        icon: row.get(6),
        is_template: row.get(7),
        start_date: row.get(8),
        due_date: row.get(9),
        end_date: row.get(13),
        created_by: parse_uuid(row.get::<_, &str>(10))?,
        created_at: parse_dt(row.get::<_, &str>(11))?,
        updated_at: parse_dt(row.get::<_, &str>(12))?,
        effective_role,
    })
}

fn map_status(row: &Row) -> AppResult<ProjectStatus> {
    let cat_raw: &str = row.get(4);
    let category = StatusCategory::parse(cat_raw)
        .ok_or_else(|| AppError::Storage(format!("Catégorie statut inconnue : {cat_raw}")))?;
    Ok(ProjectStatus {
        id: parse_uuid(row.get::<_, &str>(0))?,
        project_id: parse_uuid(row.get::<_, &str>(1))?,
        name: row.get(2),
        color: row.get(3),
        category,
        position: row.get(5),
        is_default: row.get(6),
    })
}

fn map_custom_field(row: &Row) -> AppResult<CustomField> {
    let type_raw: &str = row.get(3);
    let field_type = CustomFieldType::parse(type_raw)
        .ok_or_else(|| AppError::Storage(format!("Type champ custom inconnu : {type_raw}")))?;
    let options_json: String = row.get(4);
    let options: Vec<String> = serde_json::from_str(&options_json).unwrap_or_default();
    Ok(CustomField {
        id: parse_uuid(row.get::<_, &str>(0))?,
        project_id: parse_uuid(row.get::<_, &str>(1))?,
        name: row.get(2),
        field_type,
        options,
        position: row.get(5),
        is_required: row.get(6),
        created_at: parse_dt(row.get::<_, &str>(7))?,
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

fn insert_default_statuses_pg(client: &mut Client, project_id: Uuid) -> AppResult<()> {
    let defaults = [
        ("À faire", "#64748B", StatusCategory::Todo, 0i64, true),
        ("En cours", "#3B82F6", StatusCategory::InProgress, 1i64, false),
        ("Terminé", "#10B981", StatusCategory::Done, 2i64, false),
    ];
    for (name, color, cat, pos, is_def) in defaults {
        client
            .execute(
                "INSERT INTO project_statuses (id, project_id, name, color, category, position, is_default)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)",
                &[
                    &Uuid::new_v4().to_string(),
                    &project_id.to_string(),
                    &name,
                    &color,
                    &cat.as_str(),
                    &pos,
                    &is_def,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
    }
    Ok(())
}

impl PostgresStore {
    pub(super) fn pg_projects_get_effective_role(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        if global_role == GlobalRole::Admin {
            return Ok(Some(ScopeRole::Admin));
        }
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT COALESCE(pm.role, sm.role)
                 FROM projects p
                 LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
                 LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = $2
                 WHERE p.id = $1",
                &[&project_id.to_string(), &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let role_opt: Option<String> = row.and_then(|r| r.get(0));
        match role_opt {
            Some(raw) => Ok(Some(parse_scope_role(&raw)?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_projects_list_for_user(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
        include_templates: bool,
    ) -> AppResult<Vec<Project>> {
        let mut client = self.lock_client()?;
        let tpl_clause = if include_templates {
            ""
        } else {
            " AND p.is_template = FALSE"
        };

        if global_role == GlobalRole::Admin {
            let sql = format!(
                "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date
                 FROM projects p
                 WHERE p.space_id = $1{tpl_clause}
                 ORDER BY p.is_template ASC, LOWER(p.name) ASC"
            );
            let rows = client
                .query(&sql, &[&space_id.to_string()])
                .map_err(|e| AppError::Storage(e.to_string()))?;
            return rows.iter().map(|r| map_project(r, ScopeRole::Admin)).collect();
        }

        let sql = format!(
            "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date,
                    COALESCE(pm.role, sm.role) AS eff_role
             FROM projects p
             LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $2
             LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = $2
             WHERE p.space_id = $1 AND COALESCE(pm.role, sm.role) IS NOT NULL{tpl_clause}
             ORDER BY p.is_template ASC, LOWER(p.name) ASC"
        );
        let rows = client
            .query(&sql, &[&space_id.to_string(), &user_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let eff = parse_scope_role(r.get::<_, &str>(14))?;
            list.push(map_project(&r, eff)?);
        }
        Ok(list)
    }

    pub(super) fn pg_projects_list_templates(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Vec<Project>> {
        let mut client = self.lock_client()?;
        if global_role == GlobalRole::Admin {
            let rows = client
                .query(
                    "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date
                     FROM projects p WHERE p.is_template = TRUE ORDER BY LOWER(p.name) ASC",
                    &[],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            return rows.iter().map(|r| map_project(r, ScopeRole::Admin)).collect();
        }

        let rows = client
            .query(
                "SELECT p.id, p.space_id, p.folder_id, p.name, p.description, p.color, p.icon, p.is_template, p.start_date, p.due_date, p.created_by, p.created_at, p.updated_at, p.end_date,
                        COALESCE(pm.role, sm.role) AS eff_role
                 FROM projects p
                 LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $1
                 LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = $1
                 WHERE p.is_template = TRUE AND COALESCE(pm.role, sm.role) IS NOT NULL
                 ORDER BY LOWER(p.name) ASC",
                &[&user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let eff = parse_scope_role(r.get::<_, &str>(14))?;
            list.push(map_project(&r, eff)?);
        }
        Ok(list)
    }

    pub(super) fn pg_projects_get(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Project>> {
        let Some(role) = self.pg_projects_get_effective_role(project_id, user_id, global_role)? else {
            return Ok(None);
        };
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at, end_date
                 FROM projects WHERE id = $1",
                &[&project_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(map_project(&r, role)?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_projects_create(&self, input: CreateProjectInput) -> AppResult<Project> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let name = input.name.trim().to_string();
        let desc = input.description.trim().to_string();
        let folder_str = input.folder_id.map(|f| f.to_string());

        client
            .execute(
                "INSERT INTO projects (id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, end_date, created_by, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)",
                &[
                    &id.to_string(),
                    &input.space_id.to_string(),
                    &folder_str,
                    &name,
                    &desc,
                    &input.color,
                    &input.icon,
                    &input.is_template,
                    &input.start_date,
                    &input.due_date,
                    &input.end_date,
                    &input.created_by.to_string(),
                    &now_str,
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        insert_default_statuses_pg(&mut client, id)?;
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);

        Ok(Project {
            id,
            space_id: input.space_id,
            folder_id: input.folder_id,
            name,
            description: desc,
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

    pub(super) fn pg_projects_update(
        &self,
        project_id: Uuid,
        input: UpdateProjectInput,
    ) -> AppResult<Project> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        let name = input.name.trim().to_string();
        let desc = input.description.trim().to_string();
        let folder_str = input.folder_id.map(|f| f.to_string());
        let updated = client
            .execute(
                "UPDATE projects
                 SET folder_id = $1, name = $2, description = $3, color = $4, icon = $5, is_template = $6, start_date = $7, due_date = $8, end_date = $9, updated_at = $10
                 WHERE id = $11",
                &[
                    &folder_str,
                    &name,
                    &desc,
                    &input.color,
                    &input.icon,
                    &input.is_template,
                    &input.start_date,
                    &input.due_date,
                    &input.end_date,
                    &now_str,
                    &project_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Projet introuvable.".into()));
        }
        let row = client
            .query_one(
                "SELECT id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at, end_date FROM projects WHERE id = $1",
                &[&project_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        map_project(&row, ScopeRole::Admin)
    }

    pub(super) fn pg_projects_delete(&self, project_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let deleted = client
            .execute("DELETE FROM projects WHERE id = $1", &[&project_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Projet introuvable.".into()));
        }
        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);
        Ok(())
    }

    pub(super) fn pg_projects_clone_from_template(
        &self,
        input: CloneTemplateInput,
    ) -> AppResult<Project> {
        let mut client = self.lock_client()?;
        let tpl_row = client
            .query_opt(
                "SELECT id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at, end_date
                 FROM projects WHERE id = $1",
                &[&input.template_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?
            .ok_or_else(|| AppError::NotFound("Template introuvable.".into()))?;
        let tpl = map_project(&tpl_row, ScopeRole::Admin)?;

        let day_offset = match (input.new_start_date, tpl.start_date.as_deref()) {
            (Some(target), Some(orig_str)) => NaiveDate::parse_from_str(orig_str, "%Y-%m-%d")
                .ok()
                .map(|orig| (target - orig).num_days()),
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
        let new_name = input.new_name.trim().to_string();
        let folder_str = input.target_folder_id.map(|f| f.to_string());

        client
            .execute(
                "INSERT INTO projects (id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, created_by, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, FALSE, $8, $9, $10, $11, $12)",
                &[
                    &new_project_id.to_string(),
                    &input.target_space_id.to_string(),
                    &folder_str,
                    &new_name,
                    &tpl.description,
                    &tpl.color,
                    &tpl.icon,
                    &new_start,
                    &new_due,
                    &input.created_by.to_string(),
                    &now_str,
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        // Statuts
        let mut status_map: HashMap<String, String> = HashMap::new();
        let orig_statuses = client
            .query(
                "SELECT id, name, color, category, position, is_default FROM project_statuses WHERE project_id = $1 ORDER BY position ASC",
                &[&tpl.id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if orig_statuses.is_empty() {
            insert_default_statuses_pg(&mut client, new_project_id)?;
        } else {
            for r in orig_statuses {
                let old_id: String = r.get(0);
                let new_id = Uuid::new_v4().to_string();
                let s_name: String = r.get(1);
                let s_color: String = r.get(2);
                let s_cat: String = r.get(3);
                let s_pos: i64 = r.get(4);
                let s_def: bool = r.get(5);
                client
                    .execute(
                        "INSERT INTO project_statuses (id, project_id, name, color, category, position, is_default)
                         VALUES ($1, $2, $3, $4, $5, $6, $7)",
                        &[&new_id, &new_project_id.to_string(), &s_name, &s_color, &s_cat, &s_pos, &s_def],
                    )
                    .map_err(|e| AppError::Storage(e.to_string()))?;
                status_map.insert(old_id, new_id);
            }
        }

        // Champs personnalisés
        let mut field_map: HashMap<String, String> = HashMap::new();
        let orig_fields = client
            .query(
                "SELECT id, name, field_type, options_json, position, is_required FROM custom_fields WHERE project_id = $1 ORDER BY position ASC",
                &[&tpl.id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        for r in orig_fields {
            let old_id: String = r.get(0);
            let new_id = Uuid::new_v4().to_string();
            let f_name: String = r.get(1);
            let f_type: String = r.get(2);
            let f_opts: String = r.get(3);
            let f_pos: i64 = r.get(4);
            let f_req: bool = r.get(5);
            client
                .execute(
                    "INSERT INTO custom_fields (id, project_id, name, field_type, options_json, position, is_required, created_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                    &[&new_id, &new_project_id.to_string(), &f_name, &f_type, &f_opts, &f_pos, &f_req, &now_str],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            field_map.insert(old_id, new_id);
        }

        // Tâches + sous-tâches
        let mut task_map: HashMap<String, String> = HashMap::new();
        let mut parent_links: Vec<(String, String)> = Vec::new();
        let orig_tasks = client
            .query(
                "SELECT id, parent_task_id, status_id, title, description, priority, assignee_id, start_date, due_date, estimated_minutes, position, is_milestone
                 FROM tasks WHERE project_id = $1 ORDER BY position ASC",
                &[&tpl.id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        for r in orig_tasks {
            let old_id: String = r.get(0);
            let old_parent: Option<String> = r.get(1);
            let old_status: String = r.get(2);
            let Some(mapped_status) = status_map.get(&old_status) else {
                continue;
            };
            let new_id = Uuid::new_v4().to_string();
            let title: String = r.get(3);
            let description: String = r.get(4);
            let priority: String = r.get(5);
            let assignee_id: Option<String> = r.get(6);
            let start_d: Option<String> = r.get(7);
            let due_d: Option<String> = r.get(8);
            let est: Option<i64> = r.get(9);
            let pos: i64 = r.get(10);
            let is_ms: bool = r.get(11);
            let shifted_start = shift_iso_date(start_d.as_deref(), day_offset);
            let shifted_due = shift_iso_date(due_d.as_deref(), day_offset);

            client
                .execute(
                    "INSERT INTO tasks (id, project_id, parent_task_id, status_id, title, description, priority, assignee_id, start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at)
                     VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)",
                    &[
                        &new_id,
                        &new_project_id.to_string(),
                        mapped_status,
                        &title,
                        &description,
                        &priority,
                        &assignee_id,
                        &shifted_start,
                        &shifted_due,
                        &est,
                        &pos,
                        &is_ms,
                        &input.created_by.to_string(),
                        &now_str,
                        &now_str,
                    ],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            if let Some(op) = old_parent {
                parent_links.push((new_id.clone(), op));
            }
            task_map.insert(old_id, new_id);
        }

        for (new_child, old_parent) in parent_links {
            if let Some(new_parent) = task_map.get(&old_parent) {
                let _ = client.execute(
                    "UPDATE tasks SET parent_task_id = $1 WHERE id = $2",
                    &[new_parent, &new_child],
                );
            }
        }

        for (old_tid, new_tid) in &task_map {
            let chk_rows = client
                .query(
                    "SELECT title, position FROM checklist_items WHERE task_id = $1 ORDER BY position ASC",
                    &[old_tid],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for cr in chk_rows {
                let c_title: String = cr.get(0);
                let c_pos: i64 = cr.get(1);
                let _ = client.execute(
                    "INSERT INTO checklist_items (id, task_id, title, is_done, position, created_at) VALUES ($1, $2, $3, FALSE, $4, $5)",
                    &[&Uuid::new_v4().to_string(), new_tid, &c_title, &c_pos, &now_str],
                );
            }

            let val_rows = client
                .query(
                    "SELECT custom_field_id, value_json FROM custom_field_values WHERE task_id = $1",
                    &[old_tid],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for vr in val_rows {
                let old_fid: String = vr.get(0);
                let val_json: String = vr.get(1);
                if let Some(new_fid) = field_map.get(&old_fid) {
                    let _ = client.execute(
                        "INSERT INTO custom_field_values (task_id, custom_field_id, value_json) VALUES ($1, $2, $3)",
                        &[new_tid, new_fid, &val_json],
                    );
                }
            }

            let dep_rows = client
                .query(
                    "SELECT depends_on_task_id, dependency_type FROM task_dependencies WHERE task_id = $1",
                    &[old_tid],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for dr in dep_rows {
                let old_dep: String = dr.get(0);
                let dep_type: String = dr.get(1);
                if let Some(new_dep) = task_map.get(&old_dep) {
                    let _ = client.execute(
                        "INSERT INTO task_dependencies (id, task_id, depends_on_task_id, dependency_type, created_at)
                         VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING",
                        &[&Uuid::new_v4().to_string(), new_tid, new_dep, &dep_type, &now_str],
                    );
                }
            }
        }

        Self::emit_pg_notify(&mut client, r#"{"kind":"workspace_updated"}"#);

        Ok(Project {
            id: new_project_id,
            space_id: input.target_space_id,
            folder_id: input.target_folder_id,
            name: new_name,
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

    pub(super) fn pg_projects_list_members(&self, project_id: Uuid) -> AppResult<Vec<ProjectMember>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT pm.project_id, pm.user_id, u.email, u.display_name, u.avatar_color, u.global_role, pm.role, pm.created_at
                 FROM project_members pm JOIN users u ON u.id = pm.user_id
                 WHERE pm.project_id = $1 ORDER BY LOWER(u.display_name) ASC",
                &[&project_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(ProjectMember {
                project_id: parse_uuid(r.get::<_, &str>(0))?,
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

    pub(super) fn pg_projects_upsert_member(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        role: ScopeRole,
    ) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "INSERT INTO project_members (project_id, user_id, role, created_at)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT(project_id, user_id) DO UPDATE SET role = EXCLUDED.role",
                &[
                    &project_id.to_string(),
                    &user_id.to_string(),
                    &scope_role_str(role),
                    &Utc::now().to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_projects_remove_member(&self, project_id: Uuid, user_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM project_members WHERE project_id = $1 AND user_id = $2",
                &[&project_id.to_string(), &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_statuses_list(&self, project_id: Uuid) -> AppResult<Vec<ProjectStatus>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT id, project_id, name, color, category, position, is_default
                 FROM project_statuses WHERE project_id = $1 ORDER BY position ASC",
                &[&project_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        rows.iter().map(map_status).collect()
    }

    pub(super) fn pg_statuses_get(&self, status_id: Uuid) -> AppResult<Option<ProjectStatus>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT id, project_id, name, color, category, position, is_default FROM project_statuses WHERE id = $1",
                &[&status_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(map_status(&r)?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_statuses_create(&self, input: CreateStatusInput) -> AppResult<ProjectStatus> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let name = input.name.trim().to_string();
        let next_pos: i64 = client
            .query_one(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM project_statuses WHERE project_id = $1",
                &[&input.project_id.to_string()],
            )
            .map(|r| r.get(0))
            .unwrap_or(0);
        client
            .execute(
                "INSERT INTO project_statuses (id, project_id, name, color, category, position, is_default)
                 VALUES ($1, $2, $3, $4, $5, $6, FALSE)",
                &[
                    &id.to_string(),
                    &input.project_id.to_string(),
                    &name,
                    &input.color,
                    &input.category.as_str(),
                    &next_pos,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(ProjectStatus {
            id,
            project_id: input.project_id,
            name,
            color: input.color,
            category: input.category,
            position: next_pos,
            is_default: false,
        })
    }

    pub(super) fn pg_statuses_update(
        &self,
        status_id: Uuid,
        input: UpdateStatusInput,
    ) -> AppResult<ProjectStatus> {
        let mut client = self.lock_client()?;
        let name = input.name.trim().to_string();
        let updated = client
            .execute(
                "UPDATE project_statuses SET name = $1, color = $2, category = $3, position = $4 WHERE id = $5",
                &[
                    &name,
                    &input.color,
                    &input.category.as_str(),
                    &input.position,
                    &status_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Statut introuvable.".into()));
        }
        let row = client
            .query_one(
                "SELECT id, project_id, name, color, category, position, is_default FROM project_statuses WHERE id = $1",
                &[&status_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        map_status(&row)
    }

    pub(super) fn pg_statuses_reorder(
        &self,
        project_id: Uuid,
        ordered_ids: &[Uuid],
    ) -> AppResult<Vec<ProjectStatus>> {
        {
            let mut client = self.lock_client()?;
            for (idx, sid) in ordered_ids.iter().enumerate() {
                client
                    .execute(
                        "UPDATE project_statuses SET position = $1 WHERE id = $2 AND project_id = $3",
                        &[&(idx as i64), &sid.to_string(), &project_id.to_string()],
                    )
                    .map_err(|e| AppError::Storage(e.to_string()))?;
            }
        }
        self.pg_statuses_list(project_id)
    }

    pub(super) fn pg_statuses_delete(
        &self,
        status_id: Uuid,
        fallback_status_id: Option<Uuid>,
    ) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT project_id FROM project_statuses WHERE id = $1",
                &[&status_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?
            .ok_or_else(|| AppError::NotFound("Statut introuvable.".into()))?;
        let pid: String = row.get(0);
        let total: i64 = client
            .query_one("SELECT COUNT(*) FROM project_statuses WHERE project_id = $1", &[&pid])
            .map(|r| r.get(0))
            .unwrap_or(0);
        if total <= 1 {
            return Err(AppError::Validation(
                "Un projet doit conserver au moins un statut.".into(),
            ));
        }

        let target: String = match fallback_status_id {
            Some(fid) if fid != status_id => fid.to_string(),
            _ => client
                .query_one(
                    "SELECT id FROM project_statuses WHERE project_id = $1 AND id != $2 ORDER BY position ASC LIMIT 1",
                    &[&pid, &status_id.to_string()],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?
                .get(0),
        };
        client
            .execute(
                "UPDATE tasks SET status_id = $1 WHERE status_id = $2",
                &[&target, &status_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        client
            .execute(
                "DELETE FROM project_statuses WHERE id = $1",
                &[&status_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_custom_fields_list(&self, project_id: Uuid) -> AppResult<Vec<CustomField>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT id, project_id, name, field_type, options_json, position, is_required, created_at
                 FROM custom_fields WHERE project_id = $1 ORDER BY position ASC, created_at ASC",
                &[&project_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        rows.iter().map(map_custom_field).collect()
    }

    pub(super) fn pg_custom_fields_get(&self, field_id: Uuid) -> AppResult<Option<CustomField>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT id, project_id, name, field_type, options_json, position, is_required, created_at FROM custom_fields WHERE id = $1",
                &[&field_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(map_custom_field(&r)?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_custom_fields_create(
        &self,
        input: CreateCustomFieldInput,
    ) -> AppResult<CustomField> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let name = input.name.trim().to_string();
        let next_pos: i64 = client
            .query_one(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM custom_fields WHERE project_id = $1",
                &[&input.project_id.to_string()],
            )
            .map(|r| r.get(0))
            .unwrap_or(0);
        let options_json = serde_json::to_string(&input.options).unwrap_or_else(|_| "[]".into());
        client
            .execute(
                "INSERT INTO custom_fields (id, project_id, name, field_type, options_json, position, is_required, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                &[
                    &id.to_string(),
                    &input.project_id.to_string(),
                    &name,
                    &input.field_type.as_str(),
                    &options_json,
                    &next_pos,
                    &input.is_required,
                    &now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(CustomField {
            id,
            project_id: input.project_id,
            name,
            field_type: input.field_type,
            options: input.options,
            position: next_pos,
            is_required: input.is_required,
            created_at: now,
        })
    }

    pub(super) fn pg_custom_fields_update(
        &self,
        field_id: Uuid,
        input: UpdateCustomFieldInput,
    ) -> AppResult<CustomField> {
        let mut client = self.lock_client()?;
        let name = input.name.trim().to_string();
        let options_json = serde_json::to_string(&input.options).unwrap_or_else(|_| "[]".into());
        let updated = client
            .execute(
                "UPDATE custom_fields SET name = $1, options_json = $2, is_required = $3, position = $4 WHERE id = $5",
                &[&name, &options_json, &input.is_required, &input.position, &field_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Champ personnalisé introuvable.".into()));
        }
        let row = client
            .query_one(
                "SELECT id, project_id, name, field_type, options_json, position, is_required, created_at FROM custom_fields WHERE id = $1",
                &[&field_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        map_custom_field(&row)
    }

    pub(super) fn pg_custom_fields_delete(&self, field_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let deleted = client
            .execute("DELETE FROM custom_fields WHERE id = $1", &[&field_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Champ personnalisé introuvable.".into()));
        }
        Ok(())
    }
}
