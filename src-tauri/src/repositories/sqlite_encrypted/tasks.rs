use super::{parse_dt_col, parse_uuid_col, SqliteEncryptedStore};
use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::GlobalRole;
use crate::domain::task::{
    Attachment, AttachmentPayload, ChecklistItem, Comment, CreateSavedViewInput, CreateTaskInput,
    GlobalSearchHit, ProjectTimeEntry, SavedView, Tag, TaskDependency, TaskDetail, TaskPriority,
    TaskSummary, TimeEntry, UpdateTaskInput,
};
use crate::security::crypto::{decrypt_bytes, encrypt_bytes};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

fn parse_priority_col(col: usize, raw: &str) -> rusqlite::Result<TaskPriority> {
    TaskPriority::parse(raw).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            col,
            rusqlite::types::Type::Text,
            Box::new(AppError::Storage(format!("Priorité inconnue : {raw}"))),
        )
    })
}

fn load_tags_for_task(conn: &Connection, task_id: &str) -> AppResult<Vec<Tag>> {
    let mut stmt = conn
        .prepare(
            "SELECT t.id, t.space_id, t.name, t.color
             FROM tags t
             JOIN task_tags tt ON tt.tag_id = t.id
             WHERE tt.task_id = ?1
             ORDER BY t.name COLLATE NOCASE ASC",
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
    let rows = stmt
        .query_map([task_id], |r| {
            Ok(Tag {
                id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                space_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                name: r.get(2)?,
                color: r.get(3)?,
            })
        })
        .map_err(|e| AppError::Storage(e.to_string()))?;

    let mut list = Vec::new();
    for r in rows {
        list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
    }
    Ok(list)
}

fn load_custom_values_for_task(
    conn: &Connection,
    task_id: &str,
) -> AppResult<HashMap<Uuid, serde_json::Value>> {
    let mut stmt = conn
        .prepare("SELECT custom_field_id, value_json FROM custom_field_values WHERE task_id = ?1")
        .map_err(|e| AppError::Storage(e.to_string()))?;
    let rows = stmt
        .query_map([task_id], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|e| AppError::Storage(e.to_string()))?;

    let mut map = HashMap::new();
    for r in rows {
        let (fid_str, val_str) = r.map_err(|e| AppError::Storage(e.to_string()))?;
        if let (Ok(fid), Ok(val)) = (Uuid::parse_str(&fid_str), serde_json::from_str(&val_str)) {
            map.insert(fid, val);
        }
    }
    Ok(map)
}

fn build_task_summary(conn: &Connection, row: &rusqlite::Row<'_>) -> AppResult<TaskSummary> {
    let id_str: String = row.get(0).map_err(|e| AppError::Storage(e.to_string()))?;
    let id = parse_uuid_col(0, &id_str).map_err(|e| AppError::Storage(e.to_string()))?;
    let project_id = parse_uuid_col(
        1,
        &row.get::<_, String>(1)
            .map_err(|e| AppError::Storage(e.to_string()))?,
    )
    .map_err(|e| AppError::Storage(e.to_string()))?;
    let parent_task_id = match row
        .get::<_, Option<String>>(2)
        .map_err(|e| AppError::Storage(e.to_string()))?
    {
        Some(s) => Some(parse_uuid_col(2, &s).map_err(|e| AppError::Storage(e.to_string()))?),
        None => None,
    };
    let status_id = parse_uuid_col(
        3,
        &row.get::<_, String>(3)
            .map_err(|e| AppError::Storage(e.to_string()))?,
    )
    .map_err(|e| AppError::Storage(e.to_string()))?;
    let title: String = row.get(4).map_err(|e| AppError::Storage(e.to_string()))?;
    let description: String = row.get(5).map_err(|e| AppError::Storage(e.to_string()))?;
    let priority = parse_priority_col(
        6,
        &row.get::<_, String>(6)
            .map_err(|e| AppError::Storage(e.to_string()))?,
    )
    .map_err(|e| AppError::Storage(e.to_string()))?;
    let assignee_id = match row
        .get::<_, Option<String>>(7)
        .map_err(|e| AppError::Storage(e.to_string()))?
    {
        Some(s) => Some(parse_uuid_col(7, &s).map_err(|e| AppError::Storage(e.to_string()))?),
        None => None,
    };
    let start_date: Option<String> = row.get(8).map_err(|e| AppError::Storage(e.to_string()))?;
    let due_date: Option<String> = row.get(9).map_err(|e| AppError::Storage(e.to_string()))?;
    let estimated_minutes: Option<i64> =
        row.get(10).map_err(|e| AppError::Storage(e.to_string()))?;
    let position: i64 = row.get(11).map_err(|e| AppError::Storage(e.to_string()))?;
    let is_milestone: bool = row
        .get::<_, i64>(12)
        .map_err(|e| AppError::Storage(e.to_string()))?
        != 0;
    let created_by = parse_uuid_col(
        13,
        &row.get::<_, String>(13)
            .map_err(|e| AppError::Storage(e.to_string()))?,
    )
    .map_err(|e| AppError::Storage(e.to_string()))?;
    let created_at = parse_dt_col(
        14,
        &row.get::<_, String>(14)
            .map_err(|e| AppError::Storage(e.to_string()))?,
    )
    .map_err(|e| AppError::Storage(e.to_string()))?;
    let updated_at = parse_dt_col(
        15,
        &row.get::<_, String>(15)
            .map_err(|e| AppError::Storage(e.to_string()))?,
    )
    .map_err(|e| AppError::Storage(e.to_string()))?;

    let subtask_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM tasks WHERE parent_task_id = ?1",
            [&id_str],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let (checklist_total, checklist_done): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(CASE WHEN is_done = 1 THEN 1 ELSE 0 END), 0)
             FROM checklist_items WHERE task_id = ?1",
            [&id_str],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or((0, 0));
    let comment_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM comments WHERE task_id = ?1",
            [&id_str],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let attachment_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM attachments WHERE task_id = ?1",
            [&id_str],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let tracked_seconds: i64 = conn
        .query_row(
            "SELECT COALESCE(SUM(duration_seconds), 0) FROM time_entries WHERE task_id = ?1",
            [&id_str],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let active_timer_started_at: Option<DateTime<Utc>> = conn
        .query_row(
            "SELECT started_at FROM time_entries WHERE task_id = ?1 AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1",
            [&id_str],
            |r| r.get::<_, String>(0),
        )
        .optional()
        .unwrap_or(None)
        .and_then(|s| DateTime::parse_from_rfc3339(&s).ok())
        .map(|dt| dt.with_timezone(&Utc));

    let tags = load_tags_for_task(conn, &id_str)?;
    let custom_field_values = load_custom_values_for_task(conn, &id_str)?;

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

fn fetch_task_summary(conn: &Connection, task_id: Uuid) -> AppResult<Option<TaskSummary>> {
    let mut stmt = conn
        .prepare(
            "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                    start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
             FROM tasks WHERE id = ?1",
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

    let mut rows = stmt
        .query([task_id.to_string()])
        .map_err(|e| AppError::Storage(e.to_string()))?;

    if let Some(row) = rows.next().map_err(|e| AppError::Storage(e.to_string()))? {
        Ok(Some(build_task_summary(conn, row)?))
    } else {
        Ok(None)
    }
}

impl SqliteEncryptedStore {
    fn attachments_dir(&self) -> PathBuf {
        self.vault_path
            .parent()
            .unwrap_or_else(|| std::path::Path::new("."))
            .join("attachments")
    }

    pub(super) fn tasks_get_project_id(&self, task_id: Uuid) -> AppResult<Option<Uuid>> {
        let conn = self.lock_conn()?;
        let pid: Option<String> = conn
            .query_row(
                "SELECT project_id FROM tasks WHERE id = ?1",
                [task_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match pid {
            Some(s) => Ok(Some(
                Uuid::parse_str(&s).map_err(|e| AppError::Storage(e.to_string()))?,
            )),
            None => Ok(None),
        }
    }

    pub(super) fn tasks_list_by_project(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                        start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
                 FROM tasks
                 WHERE project_id = ?1 AND parent_task_id IS NULL
                 ORDER BY position ASC, created_at ASC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut rows = stmt
            .query([project_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::new();
        while let Some(row) = rows.next().map_err(|e| AppError::Storage(e.to_string()))? {
            list.push(build_task_summary(&conn, row)?);
        }
        Ok(list)
    }

    pub(super) fn tasks_list_all_by_project(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                        start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
                 FROM tasks
                 WHERE project_id = ?1
                 ORDER BY position ASC, created_at ASC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut rows = stmt
            .query([project_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::new();
        while let Some(row) = rows.next().map_err(|e| AppError::Storage(e.to_string()))? {
            list.push(build_task_summary(&conn, row)?);
        }
        Ok(list)
    }

    pub(super) fn tasks_get_detail(&self, task_id: Uuid) -> AppResult<Option<TaskDetail>> {
        let conn = self.lock_conn()?;
        let Some(task) = fetch_task_summary(&conn, task_id)? else {
            return Ok(None);
        };

        // Sous-tâches
        let mut sub_stmt = conn
            .prepare(
                "SELECT id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                        start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at
                 FROM tasks WHERE parent_task_id = ?1 ORDER BY position ASC, created_at ASC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut sub_rows = sub_stmt
            .query([task_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut subtasks = Vec::new();
        while let Some(row) = sub_rows.next().map_err(|e| AppError::Storage(e.to_string()))? {
            subtasks.push(build_task_summary(&conn, row)?);
        }

        // Checklists
        let mut chk_stmt = conn
            .prepare(
                "SELECT id, task_id, title, is_done, position, created_at
                 FROM checklist_items WHERE task_id = ?1 ORDER BY position ASC, created_at ASC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let checklist: Vec<ChecklistItem> = chk_stmt
            .query_map([task_id.to_string()], |r| {
                Ok(ChecklistItem {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    task_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    title: r.get(2)?,
                    is_done: r.get::<_, i64>(3)? != 0,
                    position: r.get(4)?,
                    created_at: parse_dt_col(5, &r.get::<_, String>(5)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?
            .collect::<Result<_, _>>()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        // Commentaires
        let mut com_stmt = conn
            .prepare(
                "SELECT c.id, c.task_id, c.author_id, u.display_name, u.avatar_color, c.body_md, c.mentions_json, c.created_at, c.updated_at
                 FROM comments c
                 JOIN users u ON u.id = c.author_id
                 WHERE c.task_id = ?1
                 ORDER BY c.created_at ASC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let comments: Vec<Comment> = com_stmt
            .query_map([task_id.to_string()], |r| {
                let mentions_json: String = r.get(6)?;
                let mentions: Vec<String> = serde_json::from_str(&mentions_json).unwrap_or_default();
                Ok(Comment {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    task_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    author_id: parse_uuid_col(2, &r.get::<_, String>(2)?)?,
                    author_name: r.get(3)?,
                    author_color: r.get(4)?,
                    body_md: r.get(5)?,
                    mentions,
                    created_at: parse_dt_col(7, &r.get::<_, String>(7)?)?,
                    updated_at: parse_dt_col(8, &r.get::<_, String>(8)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?
            .collect::<Result<_, _>>()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        // Pièces jointes
        let mut att_stmt = conn
            .prepare(
                "SELECT id, task_id, uploader_id, file_name, mime_type, size_bytes, created_at
                 FROM attachments WHERE task_id = ?1 ORDER BY created_at DESC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let attachments: Vec<Attachment> = att_stmt
            .query_map([task_id.to_string()], |r| {
                Ok(Attachment {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    task_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    uploader_id: parse_uuid_col(2, &r.get::<_, String>(2)?)?,
                    file_name: r.get(3)?,
                    mime_type: r.get(4)?,
                    size_bytes: r.get(5)?,
                    created_at: parse_dt_col(6, &r.get::<_, String>(6)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?
            .collect::<Result<_, _>>()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        // Entrées de temps
        let mut te_stmt = conn
            .prepare(
                "SELECT te.id, te.task_id, te.user_id, u.display_name, te.started_at, te.ended_at, te.duration_seconds, te.note, te.created_at
                 FROM time_entries te
                 JOIN users u ON u.id = te.user_id
                 WHERE te.task_id = ?1
                 ORDER BY te.started_at DESC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let time_entries: Vec<TimeEntry> = te_stmt
            .query_map([task_id.to_string()], |r| {
                let ended_str: Option<String> = r.get(5)?;
                let ended_at = match ended_str {
                    Some(s) => Some(parse_dt_col(5, &s)?),
                    None => None,
                };
                Ok(TimeEntry {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    task_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    user_id: parse_uuid_col(2, &r.get::<_, String>(2)?)?,
                    user_name: r.get(3)?,
                    started_at: parse_dt_col(4, &r.get::<_, String>(4)?)?,
                    ended_at,
                    duration_seconds: r.get(6)?,
                    note: r.get(7)?,
                    created_at: parse_dt_col(8, &r.get::<_, String>(8)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?
            .collect::<Result<_, _>>()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        Ok(Some(TaskDetail {
            task,
            subtasks,
            checklist,
            comments,
            attachments,
            time_entries,
        }))
    }

    pub(super) fn tasks_create(&self, input: CreateTaskInput) -> AppResult<TaskSummary> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now_str = Utc::now().to_rfc3339();
        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM tasks WHERE project_id = ?1 AND status_id = ?2",
                params![input.project_id.to_string(), input.status_id.to_string()],
                |r| r.get(0),
            )
            .unwrap_or(0);

        conn.execute(
            "INSERT INTO tasks (id, project_id, parent_task_id, status_id, title, description, priority, assignee_id,
                                start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
            params![
                id.to_string(),
                input.project_id.to_string(),
                input.parent_task_id.map(|p| p.to_string()),
                input.status_id.to_string(),
                input.title.trim(),
                input.description.trim(),
                input.priority.as_str(),
                input.assignee_id.map(|u| u.to_string()),
                input.start_date,
                input.due_date,
                input.estimated_minutes,
                next_pos,
                if input.is_milestone { 1 } else { 0 },
                input.created_by.to_string(),
                now_str,
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création tâche échouée : {e}")))?;

        let summary = fetch_task_summary(&conn, id)?
            .ok_or_else(|| AppError::Internal("Tâche nouvellement créée introuvable.".into()))?;
        self.persist_locked(&conn)?;
        Ok(summary)
    }

    pub(super) fn tasks_update(&self, task_id: Uuid, input: UpdateTaskInput) -> AppResult<TaskSummary> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE tasks
                 SET status_id = ?1, title = ?2, description = ?3, priority = ?4, assignee_id = ?5,
                     start_date = ?6, due_date = ?7, estimated_minutes = ?8, position = ?9, is_milestone = ?10, updated_at = ?11
                 WHERE id = ?12",
                params![
                    input.status_id.to_string(),
                    input.title.trim(),
                    input.description.trim(),
                    input.priority.as_str(),
                    input.assignee_id.map(|u| u.to_string()),
                    input.start_date,
                    input.due_date,
                    input.estimated_minutes,
                    input.position,
                    if input.is_milestone { 1 } else { 0 },
                    now_str,
                    task_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour tâche échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Tâche introuvable.".into()));
        }

        let summary = fetch_task_summary(&conn, task_id)?
            .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))?;
        self.persist_locked(&conn)?;
        Ok(summary)
    }

    pub(super) fn tasks_move(
        &self,
        task_id: Uuid,
        status_id: Uuid,
        position: i64,
    ) -> AppResult<TaskSummary> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        let meta: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT project_id, parent_task_id FROM tasks WHERE id = ?1",
                [task_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some((project_id_str, parent_id_opt)) = meta else {
            return Err(AppError::NotFound("Tâche introuvable.".into()));
        };

        // Récupérer les tâches sœurs dans la colonne cible (hors tâche déplacée)
        let mut sibling_ids: Vec<String> = Vec::new();
        if let Some(ref pid) = parent_id_opt {
            let mut stmt = conn
                .prepare(
                    "SELECT id FROM tasks
                     WHERE project_id = ?1 AND status_id = ?2 AND parent_task_id = ?3 AND id != ?4
                     ORDER BY position ASC, created_at ASC",
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let rows = stmt
                .query_map(
                    params![project_id_str, status_id.to_string(), pid, task_id.to_string()],
                    |r| r.get::<_, String>(0),
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in rows {
                sibling_ids.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
            }
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT id FROM tasks
                     WHERE project_id = ?1 AND status_id = ?2 AND parent_task_id IS NULL AND id != ?3
                     ORDER BY position ASC, created_at ASC",
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let rows = stmt
                .query_map(
                    params![project_id_str, status_id.to_string(), task_id.to_string()],
                    |r| r.get::<_, String>(0),
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in rows {
                sibling_ids.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
            }
        }

        let insert_idx = (position.max(0) as usize).min(sibling_ids.len());
        sibling_ids.insert(insert_idx, task_id.to_string());

        conn.execute(
            "UPDATE tasks SET status_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![status_id.to_string(), now_str, task_id.to_string()],
        )
        .map_err(|e| AppError::Storage(format!("Déplacement tâche échoué : {e}")))?;

        for (idx, id_str) in sibling_ids.iter().enumerate() {
            conn.execute(
                "UPDATE tasks SET position = ?1 WHERE id = ?2",
                params![idx as i64, id_str],
            )
            .map_err(|e| AppError::Storage(format!("Réordonnancement tâche échoué : {e}")))?;
        }

        let summary = fetch_task_summary(&conn, task_id)?
            .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))?;
        self.persist_locked(&conn)?;
        Ok(summary)
    }

    pub(super) fn tasks_reparent(
        &self,
        task_id: Uuid,
        new_parent_id: Option<Uuid>,
    ) -> AppResult<TaskSummary> {
        let conn = self.lock_conn()?;
        if let Some(parent_id) = new_parent_id {
            if parent_id == task_id {
                return Err(AppError::Validation(
                    "Une tâche ne peut pas être sa propre tâche parente.".into(),
                ));
            }
            // Empêcher les boucles : remonter les ancêtres de parent_id
            let mut cursor = Some(parent_id.to_string());
            let self_str = task_id.to_string();
            while let Some(curr) = cursor {
                if curr == self_str {
                    return Err(AppError::Validation(
                        "Impossible de déplacer une tâche sous l'une de ses sous-tâches.".into(),
                    ));
                }
                cursor = conn
                    .query_row(
                        "SELECT parent_task_id FROM tasks WHERE id = ?1",
                        [&curr],
                        |r| r.get::<_, Option<String>>(0),
                    )
                    .optional()
                    .map_err(|e| AppError::Storage(e.to_string()))?
                    .flatten();
            }
        }

        let now_str = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE tasks SET parent_task_id = ?1, updated_at = ?2 WHERE id = ?3",
            params![
                new_parent_id.map(|p| p.to_string()),
                now_str,
                task_id.to_string()
            ],
        )
        .map_err(|e| AppError::Storage(format!("Réorganisation hiérarchie échouée : {e}")))?;

        let summary = fetch_task_summary(&conn, task_id)?
            .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))?;
        self.persist_locked(&conn)?;
        Ok(summary)
    }

    pub(super) fn tasks_delete(&self, task_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        // Nettoyer les fichiers chiffrés des pièces jointes de la tâche
        let mut att_stmt = conn
            .prepare("SELECT storage_path FROM attachments WHERE task_id = ?1")
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let paths: Vec<String> = att_stmt
            .query_map([task_id.to_string()], |r| r.get(0))
            .map_err(|e| AppError::Storage(e.to_string()))?
            .collect::<Result<_, _>>()
            .unwrap_or_default();

        let deleted = conn
            .execute("DELETE FROM tasks WHERE id = ?1", [task_id.to_string()])
            .map_err(|e| AppError::Storage(format!("Suppression tâche échouée : {e}")))?;
        if deleted == 0 {
            return Err(AppError::NotFound("Tâche introuvable.".into()));
        }

        for p in paths {
            let _ = fs::remove_file(p);
        }

        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn checklist_add(&self, task_id: Uuid, title: &str) -> AppResult<ChecklistItem> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM checklist_items WHERE task_id = ?1",
                [task_id.to_string()],
                |r| r.get(0),
            )
            .unwrap_or(0);

        conn.execute(
            "INSERT INTO checklist_items (id, task_id, title, is_done, position, created_at)
             VALUES (?1, ?2, ?3, 0, ?4, ?5)",
            params![id.to_string(), task_id.to_string(), title.trim(), next_pos, now.to_rfc3339()],
        )
        .map_err(|e| AppError::Storage(format!("Ajout checklist échoué : {e}")))?;
        self.persist_locked(&conn)?;

        Ok(ChecklistItem {
            id,
            task_id,
            title: title.trim().to_string(),
            is_done: false,
            position: next_pos,
            created_at: now,
        })
    }

    pub(super) fn checklist_toggle(&self, item_id: Uuid, is_done: bool) -> AppResult<ChecklistItem> {
        let conn = self.lock_conn()?;
        let updated = conn
            .execute(
                "UPDATE checklist_items SET is_done = ?1 WHERE id = ?2",
                params![if is_done { 1 } else { 0 }, item_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Élément de checklist introuvable.".into()));
        }

        let item = conn
            .query_row(
                "SELECT id, task_id, title, is_done, position, created_at FROM checklist_items WHERE id = ?1",
                [item_id.to_string()],
                |r| {
                    Ok(ChecklistItem {
                        id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                        task_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                        title: r.get(2)?,
                        is_done: r.get::<_, i64>(3)? != 0,
                        position: r.get(4)?,
                        created_at: parse_dt_col(5, &r.get::<_, String>(5)?)?,
                    })
                },
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(item)
    }

    pub(super) fn checklist_delete(&self, item_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute("DELETE FROM checklist_items WHERE id = ?1", [item_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn checklist_task_id(&self, item_id: Uuid) -> AppResult<Option<Uuid>> {
        let conn = self.lock_conn()?;
        let tid: Option<String> = conn
            .query_row(
                "SELECT task_id FROM checklist_items WHERE id = ?1",
                [item_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match tid {
            Some(s) => Ok(Some(Uuid::parse_str(&s).map_err(|e| AppError::Storage(e.to_string()))?)),
            None => Ok(None),
        }
    }

    pub(super) fn tags_list_space(&self, space_id: Uuid) -> AppResult<Vec<Tag>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare("SELECT id, space_id, name, color FROM tags WHERE space_id = ?1 ORDER BY name COLLATE NOCASE ASC")
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map([space_id.to_string()], |r| {
                Ok(Tag {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    space_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    name: r.get(2)?,
                    color: r.get(3)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn tags_create(&self, space_id: Uuid, name: &str, color: &str) -> AppResult<Tag> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        conn.execute(
            "INSERT INTO tags (id, space_id, name, color) VALUES (?1, ?2, ?3, ?4)",
            params![id.to_string(), space_id.to_string(), name.trim(), color],
        )
        .map_err(|e| {
            if e.to_string().contains("UNIQUE") {
                AppError::Validation("Un tag portant ce nom existe déjà dans cet espace.".into())
            } else {
                AppError::Storage(e.to_string())
            }
        })?;
        self.persist_locked(&conn)?;
        Ok(Tag {
            id,
            space_id,
            name: name.trim().to_string(),
            color: color.to_string(),
        })
    }

    pub(super) fn tags_attach(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT OR IGNORE INTO task_tags (task_id, tag_id) VALUES (?1, ?2)",
            params![task_id.to_string(), tag_id.to_string()],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn tags_detach(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "DELETE FROM task_tags WHERE task_id = ?1 AND tag_id = ?2",
            params![task_id.to_string(), tag_id.to_string()],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn custom_field_value_set(
        &self,
        task_id: Uuid,
        custom_field_id: Uuid,
        value: Option<serde_json::Value>,
    ) -> AppResult<()> {
        let conn = self.lock_conn()?;
        match value {
            Some(v) => {
                let json_str = serde_json::to_string(&v).map_err(|e| AppError::Storage(e.to_string()))?;
                conn.execute(
                    "INSERT INTO custom_field_values (task_id, custom_field_id, value_json)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(task_id, custom_field_id) DO UPDATE SET value_json = excluded.value_json",
                    params![task_id.to_string(), custom_field_id.to_string(), json_str],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            }
            None => {
                conn.execute(
                    "DELETE FROM custom_field_values WHERE task_id = ?1 AND custom_field_id = ?2",
                    params![task_id.to_string(), custom_field_id.to_string()],
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            }
        }
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn comments_add(
        &self,
        task_id: Uuid,
        author_id: Uuid,
        body_md: &str,
        mentions: &[String],
    ) -> AppResult<Comment> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let mentions_json = serde_json::to_string(mentions).unwrap_or_else(|_| "[]".into());

        conn.execute(
            "INSERT INTO comments (id, task_id, author_id, body_md, mentions_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id.to_string(),
                task_id.to_string(),
                author_id.to_string(),
                body_md.trim(),
                mentions_json,
                now_str,
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Ajout commentaire échoué : {e}")))?;

        let (author_name, author_color): (String, String) = conn
            .query_row(
                "SELECT display_name, avatar_color FROM users WHERE id = ?1",
                [author_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or_else(|_| ("Utilisateur".into(), "#6366F1".into()));

        self.persist_locked(&conn)?;

        Ok(Comment {
            id,
            task_id,
            author_id,
            author_name,
            author_color,
            body_md: body_md.trim().to_string(),
            mentions: mentions.to_vec(),
            created_at: now,
            updated_at: now,
        })
    }

    pub(super) fn comments_delete(&self, comment_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute("DELETE FROM comments WHERE id = ?1", [comment_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn comments_meta(&self, comment_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        let conn = self.lock_conn()?;
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT task_id, author_id FROM comments WHERE id = ?1",
                [comment_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some((t, a)) => Ok(Some((
                Uuid::parse_str(&t).map_err(|e| AppError::Storage(e.to_string()))?,
                Uuid::parse_str(&a).map_err(|e| AppError::Storage(e.to_string()))?,
            ))),
            None => Ok(None),
        }
    }

    pub(super) fn attachments_add(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<Attachment> {
        let id = Uuid::new_v4();
        let att_dir = self.attachments_dir();
        fs::create_dir_all(&att_dir)
            .map_err(|e| AppError::Storage(format!("Création dossier pièces jointes échouée : {e}")))?;

        let encrypted = encrypt_bytes(&self.master_key, raw_bytes)?;
        let file_path = att_dir.join(format!("{id}.enc"));
        fs::write(&file_path, encrypted)
            .map_err(|e| AppError::Storage(format!("Écriture pièce jointe chiffrée échouée : {e}")))?;

        let conn = self.lock_conn()?;
        let now = Utc::now();
        let size_bytes = raw_bytes.len() as i64;
        conn.execute(
            "INSERT INTO attachments (id, task_id, uploader_id, file_name, mime_type, size_bytes, storage_path, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id.to_string(),
                task_id.to_string(),
                uploader_id.to_string(),
                file_name.trim(),
                mime_type,
                size_bytes,
                file_path.display().to_string(),
                now.to_rfc3339(),
            ],
        )
        .map_err(|e| {
            let _ = fs::remove_file(&file_path);
            AppError::Storage(format!("Enregistrement pièce jointe échoué : {e}"))
        })?;

        self.persist_locked(&conn)?;

        Ok(Attachment {
            id,
            task_id,
            uploader_id,
            file_name: file_name.trim().to_string(),
            mime_type: mime_type.to_string(),
            size_bytes,
            created_at: now,
        })
    }

    pub(super) fn attachments_read(
        &self,
        attachment_id: Uuid,
    ) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        let conn = self.lock_conn()?;
        let row: Option<(String, String, String, String)> = conn
            .query_row(
                "SELECT task_id, file_name, mime_type, storage_path FROM attachments WHERE id = ?1",
                [attachment_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some((task_id_str, file_name, mime_type, storage_path)) = row else {
            return Ok(None);
        };
        let task_id = Uuid::parse_str(&task_id_str).map_err(|e| AppError::Storage(e.to_string()))?;
        let encrypted = fs::read(&storage_path)
            .map_err(|e| AppError::Storage(format!("Lecture pièce jointe chiffrée échouée : {e}")))?;
        let plain = decrypt_bytes(&self.master_key, &encrypted)?;

        Ok(Some((
            task_id,
            AttachmentPayload {
                file_name,
                mime_type,
                data_base64: BASE64.encode(plain),
            },
        )))
    }

    pub(super) fn attachments_delete(&self, attachment_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let path: Option<String> = conn
            .query_row(
                "SELECT storage_path FROM attachments WHERE id = ?1",
                [attachment_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        conn.execute("DELETE FROM attachments WHERE id = ?1", [attachment_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if let Some(p) = path {
            let _ = fs::remove_file(p);
        }
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn attachments_task_id(&self, attachment_id: Uuid) -> AppResult<Option<Uuid>> {
        let conn = self.lock_conn()?;
        let tid: Option<String> = conn
            .query_row(
                "SELECT task_id FROM attachments WHERE id = ?1",
                [attachment_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match tid {
            Some(s) => Ok(Some(Uuid::parse_str(&s).map_err(|e| AppError::Storage(e.to_string()))?)),
            None => Ok(None),
        }
    }

    pub(super) fn time_start(&self, task_id: Uuid, user_id: Uuid, note: &str) -> AppResult<TimeEntry> {
        let conn = self.lock_conn()?;
        let now = Utc::now();
        let now_str = now.to_rfc3339();

        // Arrêter un éventuel chronomètre en cours pour cet utilisateur sur cette tâche
        let existing: Option<(String, String)> = conn
            .query_row(
                "SELECT id, started_at FROM time_entries WHERE task_id = ?1 AND user_id = ?2 AND ended_at IS NULL LIMIT 1",
                params![task_id.to_string(), user_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        if let Some((old_id, old_started)) = existing {
            let elapsed = DateTime::parse_from_rfc3339(&old_started)
                .map(|dt| (now - dt.with_timezone(&Utc)).num_seconds().max(1))
                .unwrap_or(1);
            conn.execute(
                "UPDATE time_entries SET ended_at = ?1, duration_seconds = ?2 WHERE id = ?3",
                params![now_str, elapsed, old_id],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        }

        let id = Uuid::new_v4();
        conn.execute(
            "INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_seconds, note, created_at)
             VALUES (?1, ?2, ?3, ?4, NULL, 0, ?5, ?6)",
            params![id.to_string(), task_id.to_string(), user_id.to_string(), now_str, note.trim(), now_str],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = conn
            .query_row("SELECT display_name FROM users WHERE id = ?1", [user_id.to_string()], |r| r.get(0))
            .unwrap_or_else(|_| "Utilisateur".into());

        self.persist_locked(&conn)?;
        Ok(TimeEntry {
            id,
            task_id,
            user_id,
            user_name,
            started_at: now,
            ended_at: None,
            duration_seconds: 0,
            note: note.trim().to_string(),
            created_at: now,
        })
    }

    pub(super) fn time_stop(&self, task_id: Uuid, user_id: Uuid) -> AppResult<Option<TimeEntry>> {
        let conn = self.lock_conn()?;
        let row: Option<(String, String, String, String)> = conn
            .query_row(
                "SELECT id, started_at, note, created_at FROM time_entries
                 WHERE task_id = ?1 AND user_id = ?2 AND ended_at IS NULL
                 ORDER BY started_at DESC LIMIT 1",
                params![task_id.to_string(), user_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some((id_str, started_str, note, created_str)) = row else {
            return Ok(None);
        };
        let now = Utc::now();
        let started_at = parse_dt_col(1, &started_str).map_err(|e| AppError::Storage(e.to_string()))?;
        let created_at = parse_dt_col(3, &created_str).map_err(|e| AppError::Storage(e.to_string()))?;
        let duration_seconds = (now - started_at).num_seconds().max(1);

        conn.execute(
            "UPDATE time_entries SET ended_at = ?1, duration_seconds = ?2 WHERE id = ?3",
            params![now.to_rfc3339(), duration_seconds, &id_str],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = conn
            .query_row("SELECT display_name FROM users WHERE id = ?1", [user_id.to_string()], |r| r.get(0))
            .unwrap_or_else(|_| "Utilisateur".into());

        self.persist_locked(&conn)?;
        Ok(Some(TimeEntry {
            id: Uuid::parse_str(&id_str).map_err(|e| AppError::Storage(e.to_string()))?,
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

    pub(super) fn time_add_manual(
        &self,
        task_id: Uuid,
        user_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let started = now - chrono::Duration::seconds(duration_seconds);

        conn.execute(
            "INSERT INTO time_entries (id, task_id, user_id, started_at, ended_at, duration_seconds, note, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id.to_string(),
                task_id.to_string(),
                user_id.to_string(),
                started.to_rfc3339(),
                now.to_rfc3339(),
                duration_seconds,
                note.trim(),
                now.to_rfc3339(),
            ],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = conn
            .query_row("SELECT display_name FROM users WHERE id = ?1", [user_id.to_string()], |r| r.get(0))
            .unwrap_or_else(|_| "Utilisateur".into());

        self.persist_locked(&conn)?;
        Ok(TimeEntry {
            id,
            task_id,
            user_id,
            user_name,
            started_at: started,
            ended_at: Some(now),
            duration_seconds,
            note: note.trim().to_string(),
            created_at: now,
        })
    }

    pub(super) fn time_update(
        &self,
        entry_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        let conn = self.lock_conn()?;
        let row: Option<(String, String, String, Option<String>, String)> = conn
            .query_row(
                "SELECT task_id, user_id, started_at, ended_at, created_at FROM time_entries WHERE id = ?1",
                [entry_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some((task_str, user_str, started_str, ended_str, created_str)) = row else {
            return Err(AppError::NotFound("Entrée de temps introuvable.".into()));
        };
        if ended_str.is_none() {
            return Err(AppError::Validation(
                "Arrêtez le chronomètre en cours avant de modifier cette entrée.".into(),
            ));
        }

        let ended_at = parse_dt_col(3, ended_str.as_deref().unwrap_or_default())
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let new_started = ended_at - chrono::Duration::seconds(duration_seconds);
        let created_at =
            parse_dt_col(4, &created_str).map_err(|e| AppError::Storage(e.to_string()))?;

        conn.execute(
            "UPDATE time_entries SET started_at = ?1, duration_seconds = ?2, note = ?3 WHERE id = ?4",
            params![
                new_started.to_rfc3339(),
                duration_seconds,
                note.trim(),
                entry_id.to_string(),
            ],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;

        let user_name: String = conn
            .query_row("SELECT display_name FROM users WHERE id = ?1", [&user_str], |r| r.get(0))
            .unwrap_or_else(|_| "Utilisateur".into());

        let _ = started_str;
        self.persist_locked(&conn)?;
        Ok(TimeEntry {
            id: entry_id,
            task_id: Uuid::parse_str(&task_str).map_err(|e| AppError::Storage(e.to_string()))?,
            user_id: Uuid::parse_str(&user_str).map_err(|e| AppError::Storage(e.to_string()))?,
            user_name,
            started_at: new_started,
            ended_at: Some(ended_at),
            duration_seconds,
            note: note.trim().to_string(),
            created_at,
        })
    }

    pub(super) fn time_list_project(&self, project_id: Uuid) -> AppResult<Vec<ProjectTimeEntry>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT te.id, te.task_id, t.title, te.user_id, u.display_name, te.started_at, te.ended_at, te.duration_seconds, te.note, te.created_at
                 FROM time_entries te
                 JOIN tasks t ON t.id = te.task_id
                 JOIN users u ON u.id = te.user_id
                 WHERE t.project_id = ?1
                 ORDER BY te.started_at DESC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map([project_id.to_string()], |r| {
                let ended_str: Option<String> = r.get(6)?;
                let ended_at = match ended_str {
                    Some(s) => Some(parse_dt_col(6, &s)?),
                    None => None,
                };
                Ok(ProjectTimeEntry {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    task_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    task_title: r.get(2)?,
                    user_id: parse_uuid_col(3, &r.get::<_, String>(3)?)?,
                    user_name: r.get(4)?,
                    started_at: parse_dt_col(5, &r.get::<_, String>(5)?)?,
                    ended_at,
                    duration_seconds: r.get(7)?,
                    note: r.get(8)?,
                    created_at: parse_dt_col(9, &r.get::<_, String>(9)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn time_delete(&self, entry_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute("DELETE FROM time_entries WHERE id = ?1", [entry_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn time_meta(&self, entry_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        let conn = self.lock_conn()?;
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT task_id, user_id FROM time_entries WHERE id = ?1",
                [entry_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some((t, u)) => Ok(Some((
                Uuid::parse_str(&t).map_err(|e| AppError::Storage(e.to_string()))?,
                Uuid::parse_str(&u).map_err(|e| AppError::Storage(e.to_string()))?,
            ))),
            None => Ok(None),
        }
    }

    pub(super) fn saved_views_list(&self, project_id: Uuid, user_id: Uuid) -> AppResult<Vec<SavedView>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, project_id, user_id, name, view_type, filters_json, is_shared, created_at
                 FROM saved_views
                 WHERE project_id = ?1 AND (is_shared = 1 OR user_id = ?2)
                 ORDER BY created_at DESC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map(params![project_id.to_string(), user_id.to_string()], |r| {
                Ok(SavedView {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    project_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    user_id: parse_uuid_col(2, &r.get::<_, String>(2)?)?,
                    name: r.get(3)?,
                    view_type: r.get(4)?,
                    filters_json: r.get(5)?,
                    is_shared: r.get::<_, i64>(6)? != 0,
                    created_at: parse_dt_col(7, &r.get::<_, String>(7)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn saved_views_create(&self, input: CreateSavedViewInput) -> AppResult<SavedView> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        conn.execute(
            "INSERT INTO saved_views (id, project_id, user_id, name, view_type, filters_json, is_shared, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id.to_string(),
                input.project_id.to_string(),
                input.user_id.to_string(),
                input.name.trim(),
                input.view_type,
                input.filters_json,
                if input.is_shared { 1 } else { 0 },
                now.to_rfc3339(),
            ],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;

        Ok(SavedView {
            id,
            project_id: input.project_id,
            user_id: input.user_id,
            name: input.name.trim().to_string(),
            view_type: input.view_type,
            filters_json: input.filters_json,
            is_shared: input.is_shared,
            created_at: now,
        })
    }

    pub(super) fn saved_views_delete(&self, view_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute("DELETE FROM saved_views WHERE id = ?1", [view_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn saved_views_meta(&self, view_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        let conn = self.lock_conn()?;
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT project_id, user_id FROM saved_views WHERE id = ?1",
                [view_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some((p, u)) => Ok(Some((
                Uuid::parse_str(&p).map_err(|e| AppError::Storage(e.to_string()))?,
                Uuid::parse_str(&u).map_err(|e| AppError::Storage(e.to_string()))?,
            ))),
            None => Ok(None),
        }
    }

    pub(super) fn search_global(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
        query: &str,
        limit: usize,
    ) -> AppResult<Vec<GlobalSearchHit>> {
        let pattern = format!("%{}%", query.trim().to_lowercase());
        let conn = self.lock_conn()?;
        let mut hits = Vec::new();
        let is_admin = global_role == GlobalRole::Admin;

        // 1. Espaces visibles
        let space_sql = if is_admin {
            "SELECT id, name, description, color FROM spaces WHERE LOWER(name) LIKE ?1 OR LOWER(description) LIKE ?1 LIMIT ?2"
        } else {
            "SELECT DISTINCT s.id, s.name, s.description, s.color
             FROM spaces s
             LEFT JOIN space_members sm ON sm.space_id = s.id AND sm.user_id = ?3
             WHERE (sm.user_id IS NOT NULL OR EXISTS (
                 SELECT 1 FROM projects p JOIN project_members pm ON pm.project_id = p.id
                 WHERE p.space_id = s.id AND pm.user_id = ?3
             )) AND (LOWER(s.name) LIKE ?1 OR LOWER(s.description) LIKE ?1)
             LIMIT ?2"
        };
        {
            let mut stmt = conn.prepare(space_sql).map_err(|e| AppError::Storage(e.to_string()))?;
            let mapper = |r: &rusqlite::Row<'_>| -> rusqlite::Result<GlobalSearchHit> {
                let id = parse_uuid_col(0, &r.get::<_, String>(0)?)?;
                Ok(GlobalSearchHit {
                    entity_type: "space".into(),
                    id,
                    title: r.get(1)?,
                    subtitle: r.get(2)?,
                    space_id: id,
                    project_id: None,
                    color: Some(r.get(3)?),
                })
            };
            let rows = if is_admin {
                stmt.query_map(params![&pattern, limit as i64], mapper)
            } else {
                stmt.query_map(params![&pattern, limit as i64, user_id.to_string()], mapper)
            }
            .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in rows {
                hits.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
            }
        }

        // 2. Projets visibles
        let proj_sql = if is_admin {
            "SELECT p.id, p.name, s.name, p.space_id, p.color
             FROM projects p JOIN spaces s ON s.id = p.space_id
             WHERE LOWER(p.name) LIKE ?1 OR LOWER(p.description) LIKE ?1 LIMIT ?2"
        } else {
            "SELECT p.id, p.name, s.name, p.space_id, p.color
             FROM projects p
             JOIN spaces s ON s.id = p.space_id
             LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?3
             LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = ?3
             WHERE COALESCE(pm.role, sm.role) IS NOT NULL
               AND (LOWER(p.name) LIKE ?1 OR LOWER(p.description) LIKE ?1)
             LIMIT ?2"
        };
        {
            let mut stmt = conn.prepare(proj_sql).map_err(|e| AppError::Storage(e.to_string()))?;
            let mapper = |r: &rusqlite::Row<'_>| -> rusqlite::Result<GlobalSearchHit> {
                let id = parse_uuid_col(0, &r.get::<_, String>(0)?)?;
                let space_id = parse_uuid_col(3, &r.get::<_, String>(3)?)?;
                Ok(GlobalSearchHit {
                    entity_type: "project".into(),
                    id,
                    title: r.get(1)?,
                    subtitle: r.get(2)?,
                    space_id,
                    project_id: Some(id),
                    color: Some(r.get(4)?),
                })
            };
            let rows = if is_admin {
                stmt.query_map(params![&pattern, limit as i64], mapper)
            } else {
                stmt.query_map(params![&pattern, limit as i64, user_id.to_string()], mapper)
            }
            .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in rows {
                hits.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
            }
        }

        // 3. Tâches visibles (titre, description OU tag associé)
        let tag_term = query.trim().trim_start_matches('#').to_lowercase();
        let tag_pattern = format!("%{tag_term}%");
        let task_sql = if is_admin {
            "SELECT t.id, t.title, p.name, p.space_id, t.project_id, ps.color,
                    COALESCE((SELECT GROUP_CONCAT('#' || tg.name, ' ') FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = t.id), '')
             FROM tasks t
             JOIN projects p ON p.id = t.project_id
             JOIN project_statuses ps ON ps.id = t.status_id
             WHERE LOWER(t.title) LIKE ?1
                OR LOWER(t.description) LIKE ?1
                OR EXISTS (
                    SELECT 1 FROM task_tags tt
                    JOIN tags tg ON tg.id = tt.tag_id
                    WHERE tt.task_id = t.id AND LOWER(tg.name) LIKE ?2
                )
             LIMIT ?3"
        } else {
            "SELECT t.id, t.title, p.name, p.space_id, t.project_id, ps.color,
                    COALESCE((SELECT GROUP_CONCAT('#' || tg.name, ' ') FROM task_tags tt JOIN tags tg ON tg.id = tt.tag_id WHERE tt.task_id = t.id), '')
             FROM tasks t
             JOIN projects p ON p.id = t.project_id
             JOIN project_statuses ps ON ps.id = t.status_id
             LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = ?4
             LEFT JOIN space_members sm ON sm.space_id = p.space_id AND sm.user_id = ?4
             WHERE COALESCE(pm.role, sm.role) IS NOT NULL
               AND (
                   LOWER(t.title) LIKE ?1
                   OR LOWER(t.description) LIKE ?1
                   OR EXISTS (
                       SELECT 1 FROM task_tags tt
                       JOIN tags tg ON tg.id = tt.tag_id
                       WHERE tt.task_id = t.id AND LOWER(tg.name) LIKE ?2
                   )
               )
             LIMIT ?3"
        };
        {
            let mut stmt = conn.prepare(task_sql).map_err(|e| AppError::Storage(e.to_string()))?;
            let mapper = |r: &rusqlite::Row<'_>| -> rusqlite::Result<GlobalSearchHit> {
                let project_name: String = r.get(2)?;
                let tags_str: String = r.get(6)?;
                let subtitle = if tags_str.is_empty() {
                    project_name
                } else {
                    format!("{project_name} · {tags_str}")
                };
                Ok(GlobalSearchHit {
                    entity_type: "task".into(),
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    title: r.get(1)?,
                    subtitle,
                    space_id: parse_uuid_col(3, &r.get::<_, String>(3)?)?,
                    project_id: Some(parse_uuid_col(4, &r.get::<_, String>(4)?)?),
                    color: Some(r.get(5)?),
                })
            };
            let rows = if is_admin {
                stmt.query_map(params![&pattern, &tag_pattern, limit as i64], mapper)
            } else {
                stmt.query_map(
                    params![&pattern, &tag_pattern, limit as i64, user_id.to_string()],
                    mapper,
                )
            }
            .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in rows {
                hits.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
            }
        }

        hits.truncate(limit);
        Ok(hits)
    }

    pub(super) fn dependencies_list_project(&self, project_id: Uuid) -> AppResult<Vec<TaskDependency>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT td.id, td.task_id, td.depends_on_task_id, td.dependency_type, td.created_at
                 FROM task_dependencies td
                 JOIN tasks t ON t.id = td.task_id
                 WHERE t.project_id = ?1
                 ORDER BY td.created_at ASC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map([project_id.to_string()], |r| {
                Ok(TaskDependency {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    task_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    depends_on_task_id: parse_uuid_col(2, &r.get::<_, String>(2)?)?,
                    dependency_type: r.get(3)?,
                    created_at: parse_dt_col(4, &r.get::<_, String>(4)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn dependencies_add(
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

        let conn = self.lock_conn()?;
        let proj_a: Option<String> = conn
            .query_row("SELECT project_id FROM tasks WHERE id = ?1", [task_id.to_string()], |r| r.get(0))
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let proj_b: Option<String> = conn
            .query_row(
                "SELECT project_id FROM tasks WHERE id = ?1",
                [depends_on_task_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        if proj_a.is_none() || proj_a != proj_b {
            return Err(AppError::Validation(
                "Les deux tâches doivent appartenir au même projet.".into(),
            ));
        }

        // Détection de cycle BFS : vérifier si `depends_on_task_id` atteint déjà `task_id`
        let mut visited = std::collections::HashSet::new();
        let mut queue = std::collections::VecDeque::new();
        queue.push_back(depends_on_task_id.to_string());
        let target_str = task_id.to_string();

        while let Some(curr) = queue.pop_front() {
            if curr == target_str {
                return Err(AppError::Validation(
                    "Dépendance circulaire détectée entre ces tâches.".into(),
                ));
            }
            if !visited.insert(curr.clone()) {
                continue;
            }
            let mut stmt = conn
                .prepare("SELECT depends_on_task_id FROM task_dependencies WHERE task_id = ?1")
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let nexts: Vec<String> = stmt
                .query_map([&curr], |r| r.get(0))
                .map_err(|e| AppError::Storage(e.to_string()))?
                .collect::<Result<_, _>>()
                .unwrap_or_default();
            for n in nexts {
                queue.push_back(n);
            }
        }

        let id = Uuid::new_v4();
        let now = Utc::now();
        let dep_type = if dependency_type == "blocks" {
            "blocks"
        } else {
            "finish_to_start"
        };

        conn.execute(
            "INSERT INTO task_dependencies (id, task_id, depends_on_task_id, dependency_type, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                id.to_string(),
                task_id.to_string(),
                depends_on_task_id.to_string(),
                dep_type,
                now.to_rfc3339(),
            ],
        )
        .map_err(|e| {
            if e.to_string().contains("UNIQUE") {
                AppError::Validation("Cette dépendance existe déjà.".into())
            } else {
                AppError::Storage(format!("Création dépendance échouée : {e}"))
            }
        })?;

        self.persist_locked(&conn)?;

        Ok(TaskDependency {
            id,
            task_id,
            depends_on_task_id,
            dependency_type: dep_type.to_string(),
            created_at: now,
        })
    }

    pub(super) fn dependencies_delete(&self, dependency_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "DELETE FROM task_dependencies WHERE id = ?1",
            [dependency_id.to_string()],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn dependencies_project_id(&self, dependency_id: Uuid) -> AppResult<Option<Uuid>> {
        let conn = self.lock_conn()?;
        let pid: Option<String> = conn
            .query_row(
                "SELECT t.project_id FROM task_dependencies td JOIN tasks t ON t.id = td.task_id WHERE td.id = ?1",
                [dependency_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match pid {
            Some(s) => Ok(Some(Uuid::parse_str(&s).map_err(|e| AppError::Storage(e.to_string()))?)),
            None => Ok(None),
        }
    }
}
