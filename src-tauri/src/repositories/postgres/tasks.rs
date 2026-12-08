use super::{parse_dt, parse_uuid, PostgresStore};
use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::GlobalRole;
use crate::domain::task::{
    Attachment, AttachmentPayload, ChecklistItem, Comment, CreateSavedViewInput, CreateTaskInput,
    GlobalSearchHit, ProjectTimeEntry, SavedView, Tag, TaskDependency, TaskDetail, TaskPriority,
    TaskSummary, TimeEntry, UpdateTaskInput,
};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{DateTime, Utc};
use postgres::{Client, Row};
use serde_json::json;
use std::collections::{HashMap, HashSet, VecDeque};
use uuid::Uuid;

fn parse_priority(raw: &str) -> AppResult<TaskPriority> {
    TaskPriority::parse(raw)
        .ok_or_else(|| AppError::Storage(format!("Priorité inconnue : {raw}")))
}

fn load_tags_for_task(client: &mut Client, task_id: &str) -> AppResult<Vec<Tag>> {
    let rows = client
        .query(
            "SELECT t.id, t.space_id, t.name, t.color
             FROM tags t
             JOIN task_tags tt ON tt.tag_id = t.id
             WHERE tt.task_id = $1
             ORDER BY LOWER(t.name) ASC",
            &[&task_id],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

    let mut list = Vec::with_capacity(rows.len());
    for r in rows {
        list.push(Tag {
            id: parse_uuid(r.get::<_, &str>(0))?,
            space_id: parse_uuid(r.get::<_, &str>(1))?,
            name: r.get(2),
            color: r.get(3),
        });
    }
    Ok(list)
}

fn load_custom_values_for_task(
    client: &mut Client,
    task_id: &str,
) -> AppResult<HashMap<Uuid, serde_json::Value>> {
    let rows = client
        .query(
            "SELECT custom_field_id, value_json FROM custom_field_values WHERE task_id = $1",
            &[&task_id],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

    let mut map = HashMap::new();
    for r in rows {
        let fid_str: &str = r.get(0);
        let val_str: &str = r.get(1);
        if let (Ok(fid), Ok(val)) = (Uuid::parse_str(fid_str), serde_json::from_str(val_str)) {
            map.insert(fid, val);
        }
    }
    Ok(map)
}

fn build_task_summary(client: &mut Client, row: &Row) -> AppResult<TaskSummary> {
    let id_str: String = row.get(0);
    let id = parse_uuid(&id_str)?;
    let project_id = parse_uuid(row.get::<_, &str>(1))?;
    let parent_task_id = match row.get::<_, Option<String>>(2) {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    let status_id = parse_uuid(row.get::<_, &str>(3))?;
    let title: String = row.get(4);
    let description: String = row.get(5);
    let priority = parse_priority(row.get::<_, &str>(6))?;
    let assignee_id = match row.get::<_, Option<String>>(7) {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    let start_date: Option<String> = row.get(8);
    let due_date: Option<String> = row.get(9);
    let estimated_minutes: Option<i64> = row.get(10);
    let position: i64 = row.get(11);
    let is_milestone: bool = row.get(12);
    let created_by = parse_uuid(row.get::<_, &str>(13))?;
    let created_at = parse_dt(row.get::<_, &str>(14))?;
    let updated_at = parse_dt(row.get::<_, &str>(15))?;

    let subtask_count: i64 = client
        .query_one(
            "SELECT COUNT(*) FROM tasks WHERE parent_task_id = $1",
            &[&id_str],
        )
        .map(|r| r.get(0))
        .unwrap_or(0);

    let (checklist_total, checklist_done): (i64, i64) = client
        .query_one(
            "SELECT COUNT(*)::BIGINT, COALESCE(SUM(CASE WHEN is_done THEN 1 ELSE 0 END), 0)::BIGINT
             FROM checklist_items WHERE task_id = $1",
            &[&id_str],
        )
        .map(|r| (r.get(0), r.get(1)))
        .unwrap_or((0, 0));

    let comment_count: i64 = client
        .query_one(
            "SELECT COUNT(*) FROM comments WHERE task_id = $1",
            &[&id_str],
        )
        .map(|r| r.get(0))
        .unwrap_or(0);

    let attachment_count: i64 = client
        .query_one(
            "SELECT COUNT(*) FROM attachments WHERE task_id = $1",
            &[&id_str],
        )
        .map(|r| r.get(0))
        .unwrap_or(0);

    let tracked_seconds: i64 = client
        .query_one(
            "SELECT COALESCE(SUM(duration_seconds), 0)::BIGINT FROM time_entries WHERE task_id = $1",
            &[&id_str],
        )
        .map(|r| r.get(0))
        .unwrap_or(0);

    let active_timer_started_at: Option<DateTime<Utc>> = client
        .query_opt(
            "SELECT started_at FROM time_entries WHERE task_id = $1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
            &[&id_str],
        )
        .ok()
        .flatten()
        .and_then(|r| {
            let s: String = r.get(0);
            DateTime::parse_from_rfc3339(&s)
                .ok()
                .map(|dt| dt.with_timezone(&Utc))
        });

    let tags = load_tags_for_task(client, &id_str)?;
    let custom_field_values = load_custom_values_for_task(client, &id_str)?;

    Ok(TaskSummary {
        id,
        project_id,
        parent_task_id,
        status_id,
        title,
        description,
        priority,
        assignee_id,
        start_date,
        due_date,
        estimated_minutes,
        position,
        is_milestone,
        created_by,
        created_at,
        updated_at,
        subtask_count,
        checklist_total,
        checklist_done,
        comment_count,
        attachment_count,
        tracked_seconds,
        active_timer_started_at,
        tags,
        custom_field_values,
    })
}

fn fetch_task_summary(client: &mut Client, task_id: Uuid) -> AppResult<Option<TaskSummary>> {
    let row = client
        .query_opt(
            "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                    start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
             FROM tasks WHERE id = $1",
            &[&task_id.to_string()],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

    match row {
        Some(r) => Ok(Some(build_task_summary(client, &r)?)),
        None => Ok(None),
    }
}

impl PostgresStore {
    pub(super) fn pg_tasks_get_project_id(&self, task_id: Uuid) -> AppResult<Option<Uuid>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT project_id FROM tasks WHERE id = $1",
                &[&task_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(parse_uuid(r.get::<_, &str>(0))?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_tasks_list_by_project(
        &self,
        project_id: Uuid,
        include_subtasks: bool,
    ) -> AppResult<Vec<TaskSummary>> {
        let mut client = self.lock_client()?;
        let sql = if include_subtasks {
            "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                    start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
             FROM tasks
             WHERE project_id = $1
             ORDER BY position ASC, created_at ASC"
        } else {
            "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                    start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
             FROM tasks
             WHERE project_id = $1 AND parent_task_id IS NULL
             ORDER BY position ASC, created_at ASC"
        };

        let rows = client
            .query(sql, &[&project_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in &rows {
            list.push(build_task_summary(&mut client, r)?);
        }
        Ok(list)
    }

    pub(super) fn pg_tasks_get_detail(&self, task_id: Uuid) -> AppResult<Option<TaskDetail>> {
        let mut client = self.lock_client()?;
        let Some(task) = fetch_task_summary(&mut client, task_id)? else {
            return Ok(None);
        };
        let tid = task_id.to_string();

        // Sous-tâches
        let sub_rows = client
            .query(
                "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                        start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
                 FROM tasks WHERE parent_task_id = $1 ORDER BY position ASC, created_at ASC",
                &[&tid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut subtasks = Vec::with_capacity(sub_rows.len());
        for r in &sub_rows {
            subtasks.push(build_task_summary(&mut client, r)?);
        }

        // Checklists
        let chk_rows = client
            .query(
                "SELECT id, task_id, title, is_done, position, created_at
                 FROM checklist_items WHERE task_id = $1 ORDER BY position ASC, created_at ASC",
                &[&tid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut checklist = Vec::with_capacity(chk_rows.len());
        for r in chk_rows {
            checklist.push(ChecklistItem {
                id: parse_uuid(r.get::<_, &str>(0))?,
                task_id: parse_uuid(r.get::<_, &str>(1))?,
                title: r.get(2),
                is_done: r.get(3),
                position: r.get(4),
                created_at: parse_dt(r.get::<_, &str>(5))?,
            });
        }

        // Commentaires
        let com_rows = client
            .query(
                "SELECT c.id, c.task_id, c.author_id, u.display_name, u.avatar_color, c.body_md, c.mentions_json, c.created_at, c.updated_at
                 FROM comments c
                 JOIN users u ON u.id = c.author_id
                 WHERE c.task_id = $1
                 ORDER BY c.created_at ASC",
                &[&tid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut comments = Vec::with_capacity(com_rows.len());
        for r in com_rows {
            let mentions_json: &str = r.get(6);
            let mentions: Vec<String> = serde_json::from_str(mentions_json).unwrap_or_default();
            comments.push(Comment {
                id: parse_uuid(r.get::<_, &str>(0))?,
                task_id: parse_uuid(r.get::<_, &str>(1))?,
                author_id: parse_uuid(r.get::<_, &str>(2))?,
                author_name: r.get(3),
                author_color: r.get(4),
                body_md: r.get(5),
                mentions,
                created_at: parse_dt(r.get::<_, &str>(7))?,
                updated_at: parse_dt(r.get::<_, &str>(8))?,
            });
        }

        // Pièces jointes (métadonnées uniquement)
        let att_rows = client
            .query(
                "SELECT id, task_id, uploader_id, file_name, mime_type, size_bytes, created_at
                 FROM attachments WHERE task_id = $1 ORDER BY created_at DESC",
                &[&tid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut attachments = Vec::with_capacity(att_rows.len());
        for r in att_rows {
            attachments.push(Attachment {
                id: parse_uuid(r.get::<_, &str>(0))?,
                task_id: parse_uuid(r.get::<_, &str>(1))?,
                uploader_id: parse_uuid(r.get::<_, &str>(2))?,
                file_name: r.get(3),
                mime_type: r.get(4),
                size_bytes: r.get(5),
                created_at: parse_dt(r.get::<_, &str>(6))?,
            });
        }

        // Entrées de temps
        let te_rows = client
            .query(
                "SELECT te.id, te.task_id, te.user_id, u.display_name, te.started_at, te.ended_at, te.duration_seconds, te.note, te.created_at
                 FROM time_entries te
                 JOIN users u ON u.id = te.user_id
                 WHERE te.task_id = $1
                 ORDER BY te.started_at DESC",
                &[&tid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut time_entries = Vec::with_capacity(te_rows.len());
        for r in te_rows {
            let ended_str: Option<String> = r.get(5);
            let ended_at = match ended_str {
                Some(s) => Some(parse_dt(&s)?),
                None => None,
            };
            time_entries.push(TimeEntry {
                id: parse_uuid(r.get::<_, &str>(0))?,
                task_id: parse_uuid(r.get::<_, &str>(1))?,
                user_id: parse_uuid(r.get::<_, &str>(2))?,
                user_name: r.get(3),
                started_at: parse_dt(r.get::<_, &str>(4))?,
                ended_at,
                duration_seconds: r.get(6),
                note: r.get(7),
                created_at: parse_dt(r.get::<_, &str>(8))?,
            });
        }

        Ok(Some(TaskDetail {
            task,
            subtasks,
            checklist,
            comments,
            attachments,
            time_entries,
        }))
    }

    pub(super) fn pg_tasks_create(&self, input: CreateTaskInput) -> AppResult<TaskSummary> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now_str = Utc::now().to_rfc3339();
        let pid = input.project_id.to_string();
        let sid = input.status_id.to_string();
        let next_pos: i64 = client
            .query_one(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM tasks WHERE project_id = $1 AND status_id = $2",
                &[&pid, &sid],
            )
            .map(|r| r.get(0))
            .unwrap_or(0);

        let parent_str = input.parent_task_id.map(|p| p.to_string());
        let assignee_str = input.assignee_id.map(|u| u.to_string());
        let title = input.title.trim().to_string();
        let desc = input.description.trim().to_string();
        let priority = input.priority.as_str();
        let created_by = input.created_by.to_string();

        client
            .execute(
                "INSERT INTO tasks (id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                                    start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)",
                &[
                    &id.to_string(),
                    &pid,
                    &parent_str,
                    &sid,
                    &title,
                    &desc,
                    &priority,
                    &assignee_str,
                    &input.start_date,
                    &input.due_date,
                    &input.estimated_minutes,
                    &next_pos,
                    &input.is_milestone,
                    &created_by,
                    &now_str,
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(format!("Création tâche PG échouée : {e}")))?;

        let summary = fetch_task_summary(&mut client, id)?
            .ok_or_else(|| AppError::Internal("Tâche nouvellement créée introuvable.".into()))?;
        let payload = json!({
            "kind": "task",
            "action": "created",
            "projectId": input.project_id,
            "taskId": id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);
        Ok(summary)
    }

    pub(super) fn pg_tasks_update(
        &self,
        task_id: Uuid,
        input: UpdateTaskInput,
    ) -> AppResult<TaskSummary> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        let sid = input.status_id.to_string();
        let title = input.title.trim().to_string();
        let desc = input.description.trim().to_string();
        let priority = input.priority.as_str();
        let assignee_str = input.assignee_id.map(|u| u.to_string());
        let tid = task_id.to_string();

        let updated = client
            .execute(
                "UPDATE tasks
                 SET status_id = $1, title = $2, description = $3, priority = $4, assignee_id = $5,
                     start_date = $6, due_date = $7, estimated_minutes = $8, position = $9, is_milestone = $10, updated_at = $11
                 WHERE id = $12",
                &[
                    &sid,
                    &title,
                    &desc,
                    &priority,
                    &assignee_str,
                    &input.start_date,
                    &input.due_date,
                    &input.estimated_minutes,
                    &input.position,
                    &input.is_milestone,
                    &now_str,
                    &tid,
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour tâche PG échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Tâche introuvable.".into()));
        }

        let summary = fetch_task_summary(&mut client, task_id)?
            .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))?;
        let payload = json!({
            "kind": "task",
            "action": "updated",
            "projectId": summary.project_id,
            "taskId": task_id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);
        Ok(summary)
    }

    pub(super) fn pg_tasks_move(
        &self,
        task_id: Uuid,
        status_id: Uuid,
        position: i64,
    ) -> AppResult<TaskSummary> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        let meta = client
            .query_opt(
                "SELECT project_id, parent_task_id FROM tasks WHERE id = $1",
                &[&task_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some(meta_row) = meta else {
            return Err(AppError::NotFound("Tâche introuvable.".into()));
        };
        let project_id_str: String = meta_row.get(0);
        let parent_id_opt: Option<String> = meta_row.get(1);

        let rows = if let Some(ref pid) = parent_id_opt {
            client
                .query(
                    "SELECT id FROM tasks
                     WHERE project_id = $1 AND status_id = $2 AND parent_task_id = $3 AND id != $4
                     ORDER BY position ASC, created_at ASC",
                    &[&project_id_str, &status_id.to_string(), pid, &task_id.to_string()],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?
        } else {
            client
                .query(
                    "SELECT id FROM tasks
                     WHERE project_id = $1 AND status_id = $2 AND parent_task_id IS NULL AND id != $3
                     ORDER BY position ASC, created_at ASC",
                    &[&project_id_str, &status_id.to_string(), &task_id.to_string()],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?
        };

        let mut sibling_ids: Vec<String> = rows.into_iter().map(|r| r.get::<_, String>(0)).collect();
        let insert_idx = (position.max(0) as usize).min(sibling_ids.len());
        sibling_ids.insert(insert_idx, task_id.to_string());

        client
            .execute(
                "UPDATE tasks SET status_id = $1, updated_at = $2 WHERE id = $3",
                &[&status_id.to_string(), &now_str, &task_id.to_string()],
            )
            .map_err(|e| AppError::Storage(format!("Déplacement tâche PG échoué : {e}")))?;

        for (idx, id_str) in sibling_ids.iter().enumerate() {
            let pos = idx as i64;
            client
                .execute(
                    "UPDATE tasks SET position = $1 WHERE id = $2",
                    &[&pos, id_str],
                )
                .map_err(|e| AppError::Storage(format!("Réordonnancement tâche PG échoué : {e}")))?;
        }

        let summary = fetch_task_summary(&mut client, task_id)?
            .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))?;
        let payload = json!({
            "kind": "task",
            "action": "moved",
            "projectId": summary.project_id,
            "taskId": task_id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);
        Ok(summary)
    }

    pub(super) fn pg_tasks_reparent(
        &self,
        task_id: Uuid,
        new_parent_id: Option<Uuid>,
    ) -> AppResult<TaskSummary> {
        let mut client = self.lock_client()?;
        if let Some(parent_id) = new_parent_id {
            if parent_id == task_id {
                return Err(AppError::Validation(
                    "Une tâche ne peut pas être sa propre tâche parente.".into(),
                ));
            }
            let mut cursor = Some(parent_id.to_string());
            let self_str = task_id.to_string();
            while let Some(curr) = cursor {
                if curr == self_str {
                    return Err(AppError::Validation(
                        "Impossible de déplacer une tâche sous l'une de ses sous-tâches.".into(),
                    ));
                }
                cursor = client
                    .query_opt("SELECT parent_task_id FROM tasks WHERE id = $1", &[&curr])
                    .map_err(|e| AppError::Storage(e.to_string()))?
                    .and_then(|r| r.get::<_, Option<String>>(0));
            }
        }

        let now_str = Utc::now().to_rfc3339();
        let parent_str = new_parent_id.map(|p| p.to_string());
        client
            .execute(
                "UPDATE tasks SET parent_task_id = $1, updated_at = $2 WHERE id = $3",
                &[&parent_str, &now_str, &task_id.to_string()],
            )
            .map_err(|e| AppError::Storage(format!("Réorganisation hiérarchie PG échouée : {e}")))?;

        let summary = fetch_task_summary(&mut client, task_id)?
            .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))?;
        let payload = json!({
            "kind": "task",
            "action": "reparented",
            "projectId": summary.project_id,
            "taskId": task_id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);
        Ok(summary)
    }

    pub(super) fn pg_tasks_delete(&self, task_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let pid_opt: Option<String> = client
            .query_opt(
                "SELECT project_id FROM tasks WHERE id = $1",
                &[&task_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?
            .map(|r| r.get(0));

        let deleted = client
            .execute("DELETE FROM tasks WHERE id = $1", &[&task_id.to_string()])
            .map_err(|e| AppError::Storage(format!("Suppression tâche PG échouée : {e}")))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Tâche introuvable.".into()));
        }

        if let Some(pid) = pid_opt {
            let payload = json!({
                "kind": "task",
                "action": "deleted",
                "projectId": pid,
                "taskId": task_id,
            })
            .to_string();
            Self::emit_pg_notify(&mut client, &payload);
        }
        Ok(())
    }

    pub(super) fn pg_checklist_add(&self, task_id: Uuid, title: &str) -> AppResult<ChecklistItem> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let tid = task_id.to_string();
        let next_pos: i64 = client
            .query_one(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM checklist_items WHERE task_id = $1",
                &[&tid],
            )
            .map(|r| r.get(0))
            .unwrap_or(0);

        let trimmed = title.trim().to_string();
        client
            .execute(
                "INSERT INTO checklist_items (id, task_id, title, is_done, position, created_at)
                 VALUES ($1, $2, $3, FALSE, $4, $5)",
                &[&id.to_string(), &tid, &trimmed, &next_pos, &now.to_rfc3339()],
            )
            .map_err(|e| AppError::Storage(format!("Ajout checklist PG échoué : {e}")))?;

        Ok(ChecklistItem {
            id,
            task_id,
            title: trimmed,
            is_done: false,
            position: next_pos,
            created_at: now,
        })
    }

    pub(super) fn pg_checklist_toggle(
        &self,
        item_id: Uuid,
        is_done: bool,
    ) -> AppResult<ChecklistItem> {
        let mut client = self.lock_client()?;
        let iid = item_id.to_string();
        let updated = client
            .execute(
                "UPDATE checklist_items SET is_done = $1 WHERE id = $2",
                &[&is_done, &iid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Élément de checklist introuvable.".into()));
        }

        let r = client
            .query_one(
                "SELECT id, task_id, title, is_done, position, created_at FROM checklist_items WHERE id = $1",
                &[&iid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        Ok(ChecklistItem {
            id: parse_uuid(r.get::<_, &str>(0))?,
            task_id: parse_uuid(r.get::<_, &str>(1))?,
            title: r.get(2),
            is_done: r.get(3),
            position: r.get(4),
            created_at: parse_dt(r.get::<_, &str>(5))?,
        })
    }

    pub(super) fn pg_checklist_delete(&self, item_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM checklist_items WHERE id = $1",
                &[&item_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_checklist_task_id(&self, item_id: Uuid) -> AppResult<Option<Uuid>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT task_id FROM checklist_items WHERE id = $1",
                &[&item_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(parse_uuid(r.get::<_, &str>(0))?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_tags_list_space(&self, space_id: Uuid) -> AppResult<Vec<Tag>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT id, space_id, name, color FROM tags WHERE space_id = $1 ORDER BY LOWER(name) ASC",
                &[&space_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(Tag {
                id: parse_uuid(r.get::<_, &str>(0))?,
                space_id: parse_uuid(r.get::<_, &str>(1))?,
                name: r.get(2),
                color: r.get(3),
            });
        }
        Ok(list)
    }

    pub(super) fn pg_tags_create(&self, space_id: Uuid, name: &str, color: &str) -> AppResult<Tag> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let trimmed = name.trim().to_string();
        client
            .execute(
                "INSERT INTO tags (id, space_id, name, color) VALUES ($1, $2, $3, $4)",
                &[&id.to_string(), &space_id.to_string(), &trimmed, &color],
            )
            .map_err(|e| {
                if e.to_string().contains("unique") || e.to_string().contains("23505") {
                    AppError::Validation("Un tag portant ce nom existe déjà dans cet espace.".into())
                } else {
                    AppError::Storage(e.to_string())
                }
            })?;
        Ok(Tag {
            id,
            space_id,
            name: trimmed,
            color: color.to_string(),
        })
    }

    pub(super) fn pg_tags_attach(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "INSERT INTO task_tags (task_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING",
                &[&task_id.to_string(), &tag_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_tags_detach(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM task_tags WHERE task_id = $1 AND tag_id = $2",
                &[&task_id.to_string(), &tag_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_custom_field_value_set(
        &self,
        task_id: Uuid,
        custom_field_id: Uuid,
        value: Option<serde_json::Value>,
    ) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let tid = task_id.to_string();
        let fid = custom_field_id.to_string();
        match value {
            Some(v) => {
                let json_str =
                    serde_json::to_string(&v).map_err(|e| AppError::Storage(e.to_string()))?;
                client
                    .execute(
                        "INSERT INTO custom_field_values (task_id, custom_field_id, value_json)
                         VALUES ($1, $2, $3)
                         ON CONFLICT (task_id, custom_field_id) DO UPDATE SET value_json = EXCLUDED.value_json",
                        &[&tid, &fid, &json_str],
                    )
                    .map_err(|e| AppError::Storage(e.to_string()))?;
            }
            None => {
                client
                    .execute(
                        "DELETE FROM custom_field_values WHERE task_id = $1 AND custom_field_id = $2",
                        &[&tid, &fid],
                    )
                    .map_err(|e| AppError::Storage(e.to_string()))?;
            }
        }
        Ok(())
    }

    pub(super) fn pg_comments_add(
        &self,
        task_id: Uuid,
        author_id: Uuid,
        body_md: &str,
        mentions: &[String],
    ) -> AppResult<Comment> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let mentions_json = serde_json::to_string(mentions).unwrap_or_else(|_| "[]".into());
        let body = body_md.trim().to_string();

        client
            .execute(
                "INSERT INTO comments (id, task_id, author_id, body_md, mentions_json, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)",
                &[
                    &id.to_string(),
                    &task_id.to_string(),
                    &author_id.to_string(),
                    &body,
                    &mentions_json,
                    &now_str,
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(format!("Ajout commentaire PG échoué : {e}")))?;

        let (author_name, author_color): (String, String) = client
            .query_opt(
                "SELECT display_name, avatar_color FROM users WHERE id = $1",
                &[&author_id.to_string()],
            )
            .ok()
            .flatten()
            .map(|r| (r.get(0), r.get(1)))
            .unwrap_or_else(|| ("Utilisateur".into(), "#6366F1".into()));

        let payload = json!({
            "kind": "comment",
            "taskId": task_id,
            "commentId": id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);

        Ok(Comment {
            id,
            task_id,
            author_id,
            author_name,
            author_color,
            body_md: body,
            mentions: mentions.to_vec(),
            created_at: now,
            updated_at: now,
        })
    }

    pub(super) fn pg_comments_delete(&self, comment_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute("DELETE FROM comments WHERE id = $1", &[&comment_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_comments_meta(&self, comment_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT task_id, author_id FROM comments WHERE id = $1",
                &[&comment_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some((
                parse_uuid(r.get::<_, &str>(0))?,
                parse_uuid(r.get::<_, &str>(1))?,
            ))),
            None => Ok(None),
        }
    }

    pub(super) fn pg_attachments_add(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<Attachment> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let size_bytes = raw_bytes.len() as i64;
        let trimmed = file_name.trim().to_string();

        client
            .execute(
                "INSERT INTO attachments (id, task_id, uploader_id, file_name, mime_type, size_bytes, content_bytes, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                &[
                    &id.to_string(),
                    &task_id.to_string(),
                    &uploader_id.to_string(),
                    &trimmed,
                    &mime_type,
                    &size_bytes,
                    &raw_bytes,
                    &now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Enregistrement pièce jointe PG échoué : {e}")))?;

        Ok(Attachment {
            id,
            task_id,
            uploader_id,
            file_name: trimmed,
            mime_type: mime_type.to_string(),
            size_bytes,
            created_at: now,
        })
    }

    pub(super) fn pg_attachments_add_verified(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<(Attachment, i64)> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let size_bytes = raw_bytes.len() as i64;
        let trimmed = file_name.trim().to_string();
        let id_str = id.to_string();

        let mut tx = client
            .transaction()
            .map_err(|e| AppError::Storage(format!("Ouverture transaction PG échouée : {e}")))?;

        tx.execute(
            "INSERT INTO attachments (id, task_id, uploader_id, file_name, mime_type, size_bytes, content_bytes, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
            &[
                &id_str,
                &task_id.to_string(),
                &uploader_id.to_string(),
                &trimmed,
                &mime_type,
                &size_bytes,
                &raw_bytes,
                &now.to_rfc3339(),
            ],
        )
        .map_err(|e| AppError::Storage(format!("Insertion pièce jointe PG échouée : {e}")))?;

        let row = tx
            .query_one(
                "SELECT OCTET_LENGTH(content_bytes)::BIGINT FROM attachments WHERE id = $1",
                &[&id_str],
            )
            .map_err(|e| {
                AppError::Storage(format!("Vérification OCTET_LENGTH pièce jointe PG échouée : {e}"))
            })?;
        let stored_len: i64 = row.get(0);

        if stored_len != size_bytes {
            return Err(AppError::Storage(format!(
                "Échec intégrité OCTET_LENGTH pour « {trimmed} » : attendu {size_bytes} octets, stocké {stored_len} octets."
            )));
        }

        tx.commit().map_err(|e| {
            AppError::Storage(format!("Validation transaction pièce jointe PG échouée : {e}"))
        })?;

        Ok((
            Attachment {
                id,
                task_id,
                uploader_id,
                file_name: trimmed,
                mime_type: mime_type.to_string(),
                size_bytes,
                created_at: now,
            },
            stored_len,
        ))
    }

    pub(super) fn pg_attachments_read(
        &self,
        attachment_id: Uuid,
    ) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT task_id, file_name, mime_type, content_bytes FROM attachments WHERE id = $1",
                &[&attachment_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some(r) = row else {
            return Ok(None);
        };
        let task_id = parse_uuid(r.get::<_, &str>(0))?;
        let file_name: String = r.get(1);
        let mime_type: String = r.get(2);
        let bytes: Vec<u8> = r.get(3);

        Ok(Some((
            task_id,
            AttachmentPayload {
                file_name,
                mime_type,
                data_base64: BASE64.encode(bytes),
            },
        )))
    }

    pub(super) fn pg_attachments_delete(&self, attachment_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM attachments WHERE id = $1",
                &[&attachment_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_attachments_task_id(&self, attachment_id: Uuid) -> AppResult<Option<Uuid>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT task_id FROM attachments WHERE id = $1",
                &[&attachment_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(parse_uuid(r.get::<_, &str>(0))?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_time_start(
        &self,
        task_id: Uuid,
        user_id: Uuid,
        note: &str,
    ) -> AppResult<TimeEntry> {
        let mut client = self.lock_client()?;
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let tid = task_id.to_string();
        let uid = user_id.to_string();

        if let Some(existing) = client
            .query_opt(
                "SELECT id, started_at FROM time_entries WHERE task_id = $1 AND user_id = $2 AND ended_at IS NULL LIMIT 1",
                &[&tid, &uid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?
        {
            let old_id: String = existing.get(0);
            let old_started: String = existing.get(1);
            let elapsed = DateTime::parse_from_rfc3339(&old_started)
                .map(|dt| (now - dt.with_timezone(&Utc)).num_seconds().max(1))
                .unwrap_or(1);
            client
                .execute(
                    "UPDATE time_entries SET ended_at = $1, duration_seconds = $2 WHERE id = $3",
                    &[&now_str, &elapsed, &old_id],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
        }

        let id = Uuid::new_v4();
        let trimmed = note.trim().to_string();
        client
            .execute(
                "INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_seconds, note, created_at)
                 VALUES ($1, $2, $3, $4, NULL, 0, $5, $6)",
                &[&id.to_string(), &tid, &uid, &now_str, &trimmed, &now_str],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = client
            .query_opt("SELECT display_name FROM users WHERE id = $1", &[&uid])
            .ok()
            .flatten()
            .map(|r| r.get(0))
            .unwrap_or_else(|| "Utilisateur".into());

        Ok(TimeEntry {
            id,
            task_id,
            user_id,
            user_name,
            started_at: now,
            ended_at: None,
            duration_seconds: 0,
            note: trimmed,
            created_at: now,
        })
    }

    pub(super) fn pg_time_stop(&self, task_id: Uuid, user_id: Uuid) -> AppResult<Option<TimeEntry>> {
        let mut client = self.lock_client()?;
        let tid = task_id.to_string();
        let uid = user_id.to_string();
        let row = client
            .query_opt(
                "SELECT id, started_at, note, created_at FROM time_entries
                 WHERE task_id = $1 AND user_id = $2 AND ended_at IS NULL
                 ORDER BY started_at DESC LIMIT 1",
                &[&tid, &uid],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some(r) = row else {
            return Ok(None);
        };
        let id_str: String = r.get(0);
        let started_at = parse_dt(r.get::<_, &str>(1))?;
        let note: String = r.get(2);
        let created_at = parse_dt(r.get::<_, &str>(3))?;
        let now = Utc::now();
        let duration_seconds = (now - started_at).num_seconds().max(1);

        client
            .execute(
                "UPDATE time_entries SET ended_at = $1, duration_seconds = $2 WHERE id = $3",
                &[&now.to_rfc3339(), &duration_seconds, &id_str],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = client
            .query_opt("SELECT display_name FROM users WHERE id = $1", &[&uid])
            .ok()
            .flatten()
            .map(|row_u| row_u.get(0))
            .unwrap_or_else(|| "Utilisateur".into());

        Ok(Some(TimeEntry {
            id: parse_uuid(&id_str)?,
            task_id,
            user_id,
            user_name,
            started_at,
            ended_at: Some(now),
            duration_seconds,
            note,
            created_at,
        }))
    }

    pub(super) fn pg_time_add_manual(
        &self,
        task_id: Uuid,
        user_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let started = now - chrono::Duration::seconds(duration_seconds);
        let trimmed = note.trim().to_string();
        let uid = user_id.to_string();

        client
            .execute(
                "INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_seconds, note, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                &[
                    &id.to_string(),
                    &task_id.to_string(),
                    &uid,
                    &started.to_rfc3339(),
                    &now.to_rfc3339(),
                    &duration_seconds,
                    &trimmed,
                    &now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = client
            .query_opt("SELECT display_name FROM users WHERE id = $1", &[&uid])
            .ok()
            .flatten()
            .map(|r| r.get(0))
            .unwrap_or_else(|| "Utilisateur".into());

        Ok(TimeEntry {
            id,
            task_id,
            user_id,
            user_name,
            started_at: started,
            ended_at: Some(now),
            duration_seconds,
            note: trimmed,
            created_at: now,
        })
    }

    pub(super) fn pg_time_update(
        &self,
        entry_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT task_id, user_id, ended_at, created_at FROM time_entries WHERE id = $1",
                &[&entry_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?
            .ok_or_else(|| AppError::NotFound("Entrée de temps introuvable.".into()))?;

        let task_str: String = row.get(0);
        let user_str: String = row.get(1);
        let ended_str: Option<String> = row.get(2);
        let created_str: String = row.get(3);

        let Some(ended_raw) = ended_str else {
            return Err(AppError::Validation(
                "Arrêtez le chronomètre en cours avant de modifier cette entrée.".into(),
            ));
        };
        let ended_at = parse_dt(&ended_raw)?;
        let new_started = ended_at - chrono::Duration::seconds(duration_seconds);
        let created_at = parse_dt(&created_str)?;
        let trimmed = note.trim().to_string();

        client
            .execute(
                "UPDATE time_entries SET started_at = $1, duration_seconds = $2, note = $3 WHERE id = $4",
                &[
                    &new_started.to_rfc3339(),
                    &duration_seconds,
                    &trimmed,
                    &entry_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = client
            .query_opt("SELECT display_name FROM users WHERE id = $1", &[&user_str])
            .ok()
            .flatten()
            .map(|r| r.get(0))
            .unwrap_or_else(|| "Utilisateur".into());

        Ok(TimeEntry {
            id: entry_id,
            task_id: parse_uuid(&task_str)?,
            user_id: parse_uuid(&user_str)?,
            user_name,
            started_at: new_started,
            ended_at: Some(ended_at),
            duration_seconds,
            note: trimmed,
            created_at,
        })
    }

    pub(super) fn pg_time_list_project(
        &self,
        project_id: Uuid,
    ) -> AppResult<Vec<ProjectTimeEntry>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT te.id, te.task_id, t.title, te.user_id, u.display_name, te.started_at, te.ended_at, te.duration_seconds, te.note, te.created_at
                 FROM time_entries te
                 JOIN tasks t ON t.id = te.task_id
                 JOIN users u ON u.id = te.user_id
                 WHERE t.project_id = $1
                 ORDER BY te.started_at DESC",
                &[&project_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let ended_str: Option<String> = r.get(6);
            let ended_at = match ended_str {
                Some(s) => Some(parse_dt(&s)?),
                None => None,
            };
            list.push(ProjectTimeEntry {
                id: parse_uuid(r.get::<_, &str>(0))?,
                task_id: parse_uuid(r.get::<_, &str>(1))?,
                task_title: r.get(2),
                user_id: parse_uuid(r.get::<_, &str>(3))?,
                user_name: r.get(4),
                started_at: parse_dt(r.get::<_, &str>(5))?,
                ended_at,
                duration_seconds: r.get(7),
                note: r.get(8),
                created_at: parse_dt(r.get::<_, &str>(9))?,
            });
        }
        Ok(list)
    }

    pub(super) fn pg_time_delete(&self, entry_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM time_entries WHERE id = $1",
                &[&entry_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_time_meta(&self, entry_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT task_id, user_id FROM time_entries WHERE id = $1",
                &[&entry_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some((
                parse_uuid(r.get::<_, &str>(0))?,
                parse_uuid(r.get::<_, &str>(1))?,
            ))),
            None => Ok(None),
        }
    }

    pub(super) fn pg_saved_views_list(
        &self,
        project_id: Uuid,
        user_id: Uuid,
    ) -> AppResult<Vec<SavedView>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT id, project_id, user_id, name, view_type, filters_json, is_shared, created_at
                 FROM saved_views
                 WHERE project_id = $1 AND (is_shared = TRUE OR user_id = $2)
                 ORDER BY created_at DESC",
                &[&project_id.to_string(), &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(SavedView {
                id: parse_uuid(r.get::<_, &str>(0))?,
                project_id: parse_uuid(r.get::<_, &str>(1))?,
                user_id: parse_uuid(r.get::<_, &str>(2))?,
                name: r.get(3),
                view_type: r.get(4),
                filters_json: r.get(5),
                is_shared: r.get(6),
                created_at: parse_dt(r.get::<_, &str>(7))?,
            });
        }
        Ok(list)
    }

    pub(super) fn pg_saved_views_create(&self, input: CreateSavedViewInput) -> AppResult<SavedView> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let name = input.name.trim().to_string();

        client
            .execute(
                "INSERT INTO saved_views (id, project_id, user_id, name, view_type, filters_json, is_shared, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                &[
                    &id.to_string(),
                    &input.project_id.to_string(),
                    &input.user_id.to_string(),
                    &name,
                    &input.view_type,
                    &input.filters_json,
                    &input.is_shared,
                    &now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        Ok(SavedView {
            id,
            project_id: input.project_id,
            user_id: input.user_id,
            name,
            view_type: input.view_type,
            filters_json: input.filters_json,
            is_shared: input.is_shared,
            created_at: now,
        })
    }

    pub(super) fn pg_saved_views_delete(&self, view_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute("DELETE FROM saved_views WHERE id = $1", &[&view_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_saved_views_meta(&self, view_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT project_id, user_id FROM saved_views WHERE id = $1",
                &[&view_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some((
                parse_uuid(r.get::<_, &str>(0))?,
                parse_uuid(r.get::<_, &str>(1))?,
            ))),
            None => Ok(None),
        }
    }

    pub(super) fn pg_search_global(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
        query: &str,
        limit: usize,
    ) -> AppResult<Vec<GlobalSearchHit>> {
        let pattern = format!("%{}%", query.trim().to_lowercase());
        let lim = limit as i64;
        let uid = user_id.to_string();
        let is_admin = global_role == GlobalRole::Admin;
        let mut client = self.lock_client()?;
        let mut hits = Vec::new();

        // 1. Espaces visibles
        let space_rows = if is_admin {
            client.query(
                "SELECT id, name, description, color FROM spaces WHERE LOWER(name) LIKE $1 OR LOWER(description) LIKE $1 LIMIT $2",
                &[&pattern, &lim],
            )
        } else {
            client.query(
                "SELECT DISTINCT s.id, s.name, s.description, s.color
                 FROM spaces s
                 LEFT JOIN space_members sm ON sm.space_id = s.id AND sm.user_id = $3
                 WHERE (sm.user_id IS NOT NULL OR EXISTS (
                     SELECT 1 FROM projects p JOIN project_members pm ON pm.project_id = p.id
                     WHERE p.space_id = s.id AND pm.user_id = $3
                 )) AND (LOWER(s.name) LIKE $1 OR LOWER(s.description) LIKE $1)
                 LIMIT $2",
                &[&pattern, &lim, &uid],
            )
        }
        .map_err(|e| AppError::Storage(e.to_string()))?;

        for r in space_rows {
            let id = parse_uuid(r.get::<_, &str>(0))?;
            hits.push(GlobalSearchHit {
                entity_type: "space".into(),
                id,
                title: r.get(1),
                subtitle: r.get(2),
                space_id: id,
                project_id: None,
                color: Some(r.get(3)),
            });
        }

        // 2. Projets visibles
        let proj_rows = if is_admin {
            client.query(
                "SELECT p.id, p.name, s.name, p.space_id, p.color
                 FROM projects p JOIN spaces s ON s.id = p.space_id
                 WHERE LOWER(p.name) LIKE $1 OR LOWER(p.description) LIKE $1 LIMIT $2",
                &[&pattern, &lim],
            )
        } else {
            client.query(
                "SELECT p.id, p.name, s.name, p.space_id, p.color
                 FROM projects p
                 JOIN spaces s ON s.id = p.space_id
                 LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $3
                 LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = $3
                 WHERE COALESCE(pm.role, sm.role) IS NOT NULL
                   AND (LOWER(p.name) LIKE $1 OR LOWER(p.description) LIKE $1)
                 LIMIT $2",
                &[&pattern, &lim, &uid],
            )
        }
        .map_err(|e| AppError::Storage(e.to_string()))?;

        for r in proj_rows {
            let id = parse_uuid(r.get::<_, &str>(0))?;
            let space_id = parse_uuid(r.get::<_, &str>(3))?;
            hits.push(GlobalSearchHit {
                entity_type: "project".into(),
                id,
                title: r.get(1),
                subtitle: r.get(2),
                space_id,
                project_id: Some(id),
                color: Some(r.get(4)),
            });
        }

        // 3. Tâches visibles (titre, description OU tag associé)
        let tag_term = query.trim().trim_start_matches('#').to_lowercase();
        let tag_pattern = format!("%{tag_term}%");
        let task_rows = if is_admin {
            client.query(
                "SELECT t.id, t.title, p.name, p.space_id, t.project_id, ps.color,
                        COALESCE((SELECT STRING_AGG('#' || tg.name, ' ') FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = t.id), '')
                 FROM tasks t
                 JOIN projects p ON p.id = t.project_id
                 JOIN project_statuses ps ON ps.id = t.status_id
                 WHERE LOWER(t.title) LIKE $1
                    OR LOWER(t.description) LIKE $1
                    OR EXISTS (
                        SELECT 1 FROM task_tags tt
                        JOIN tags tg ON tg.id = tt.tag_id
                        WHERE tt.task_id = t.id AND LOWER(tg.name) LIKE $2
                    )
                 LIMIT $3",
                &[&pattern, &tag_pattern, &lim],
            )
        } else {
            client.query(
                "SELECT t.id, t.title, p.name, p.space_id, t.project_id, ps.color,
                        COALESCE((SELECT STRING_AGG('#' || tg.name, ' ') FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = t.id), '')
                 FROM tasks t
                 JOIN projects p ON p.id = t.project_id
                 JOIN project_statuses ps ON ps.id = t.status_id
                 LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = $4
                 LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = $4
                 WHERE COALESCE(pm.role, sm.role) IS NOT NULL
                   AND (
                       LOWER(t.title) LIKE $1
                       OR LOWER(t.description) LIKE $1
                       OR EXISTS (
                           SELECT 1 FROM task_tags tt
                           JOIN tags tg ON tg.id = tt.tag_id
                           WHERE tt.task_id = t.id AND LOWER(tg.name) LIKE $2
                       )
                   )
                 LIMIT $3",
                &[&pattern, &tag_pattern, &lim, &uid],
            )
        }
        .map_err(|e| AppError::Storage(e.to_string()))?;

        for r in task_rows {
            let project_name: String = r.get(2);
            let tags_str: String = r.get(6);
            let subtitle = if tags_str.is_empty() {
                project_name
            } else {
                format!("{project_name} · {tags_str}")
            };
            hits.push(GlobalSearchHit {
                entity_type: "task".into(),
                id: parse_uuid(r.get::<_, &str>(0))?,
                title: r.get(1),
                subtitle,
                space_id: parse_uuid(r.get::<_, &str>(3))?,
                project_id: Some(parse_uuid(r.get::<_, &str>(4))?),
                color: Some(r.get(5)),
            });
        }

        hits.truncate(limit);
        Ok(hits)
    }

    pub(super) fn pg_dependencies_list_project(
        &self,
        project_id: Uuid,
    ) -> AppResult<Vec<TaskDependency>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT td.id, td.task_id, td.depends_on_task_id, td.dependency_type, td.created_at
                 FROM task_dependencies td
                 JOIN tasks t ON t.id = td.task_id
                 WHERE t.project_id = $1
                 ORDER BY td.created_at ASC",
                &[&project_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(TaskDependency {
                id: parse_uuid(r.get::<_, &str>(0))?,
                task_id: parse_uuid(r.get::<_, &str>(1))?,
                depends_on_task_id: parse_uuid(r.get::<_, &str>(2))?,
                dependency_type: r.get(3),
                created_at: parse_dt(r.get::<_, &str>(4))?,
            });
        }
        Ok(list)
    }

    pub(super) fn pg_dependencies_add(
        &self,
        task_id: Uuid,
        depends_on_task_id: Uuid,
        dependency_type: &str,
    ) -> AppResult<TaskDependency> {
        if task_id == depends_on_task_id {
            return Err(AppError::Validation(
                "Une tâche ne peut pas dépendre d'elle-même.".into(),
            ));
        }

        let mut client = self.lock_client()?;
        let tid = task_id.to_string();
        let dep_id = depends_on_task_id.to_string();

        let proj_a: Option<String> = client
            .query_opt("SELECT project_id FROM tasks WHERE id = $1", &[&tid])
            .map_err(|e| AppError::Storage(e.to_string()))?
            .map(|r| r.get(0));
        let proj_b: Option<String> = client
            .query_opt("SELECT project_id FROM tasks WHERE id = $1", &[&dep_id])
            .map_err(|e| AppError::Storage(e.to_string()))?
            .map(|r| r.get(0));

        if proj_a.is_none() || proj_a != proj_b {
            return Err(AppError::Validation(
                "Les deux tâches doivent appartenir au même projet.".into(),
            ));
        }

        // Détection de cycle BFS
        let mut visited = HashSet::new();
        let mut queue = VecDeque::new();
        queue.push_back(dep_id.clone());

        while let Some(curr) = queue.pop_front() {
            if curr == tid {
                return Err(AppError::Validation(
                    "Dépendance circulaire détectée entre ces tâches.".into(),
                ));
            }
            if !visited.insert(curr.clone()) {
                continue;
            }
            let next_rows = client
                .query(
                    "SELECT depends_on_task_id FROM task_dependencies WHERE task_id = $1",
                    &[&curr],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in next_rows {
                let next_id: String = r.get(0);
                queue.push_back(next_id);
            }
        }

        let id = Uuid::new_v4();
        let now = Utc::now();
        let dep_type = if dependency_type == "blocks" {
            "blocks"
        } else {
            "finish_to_start"
        };

        client
            .execute(
                "INSERT INTO task_dependencies (id, task_id, depends_on_task_id, dependency_type, created_at)
                 VALUES ($1, $2, $3, $4, $5)",
                &[&id.to_string(), &tid, &dep_id, &dep_type, &now.to_rfc3339()],
            )
            .map_err(|e| {
                if e.to_string().contains("unique") || e.to_string().contains("23505") {
                    AppError::Validation("Cette dépendance existe déjà.".into())
                } else {
                    AppError::Storage(format!("Création dépendance PG échouée : {e}"))
                }
            })?;

        Ok(TaskDependency {
            id,
            task_id,
            depends_on_task_id,
            dependency_type: dep_type.to_string(),
            created_at: now,
        })
    }

    pub(super) fn pg_dependencies_delete(&self, dependency_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM task_dependencies WHERE id = $1",
                &[&dependency_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_dependencies_project_id(&self, dependency_id: Uuid) -> AppResult<Option<Uuid>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT t.project_id FROM task_dependencies td JOIN tasks t ON t.id = td.task_id WHERE td.id = $1",
                &[&dependency_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(parse_uuid(r.get::<_, &str>(0))?)),
            None => Ok(None),
        }
    }
}
