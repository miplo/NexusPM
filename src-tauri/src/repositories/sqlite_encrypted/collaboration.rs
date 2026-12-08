use super::{parse_dt_col, parse_uuid_col, SqliteEncryptedStore};
use crate::domain::collaboration::{
    ChatChannel, ChatMessage, CreateChannelInput, CreateChatMessageInput, CreateNotificationInput,
    NotificationItem, NotificationPreferences,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::task::AttachmentPayload;
use crate::security::crypto::{decrypt_bytes, encrypt_bytes};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use std::fs;
use std::path::PathBuf;
use uuid::Uuid;

fn map_channel_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ChatChannel> {
    let project_str: Option<String> = r.get(2)?;
    let project_id = match project_str {
        Some(s) => Some(parse_uuid_col(2, &s)?),
        None => None,
    };
    Ok(ChatChannel {
        id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
        space_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
        project_id,
        name: r.get(3)?,
        description: r.get(4)?,
        created_by: parse_uuid_col(5, &r.get::<_, String>(5)?)?,
        created_at: parse_dt_col(6, &r.get::<_, String>(6)?)?,
        message_count: r.get(7)?,
    })
}

fn map_message_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ChatMessage> {
    let parent_str: Option<String> = r.get(5)?;
    let parent_message_id = match parent_str {
        Some(s) => Some(parse_uuid_col(5, &s)?),
        None => None,
    };
    let mentions_json: String = r.get(7)?;
    let mentions: Vec<String> = serde_json::from_str(&mentions_json).unwrap_or_default();

    Ok(ChatMessage {
        id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
        channel_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
        author_id: parse_uuid_col(2, &r.get::<_, String>(2)?)?,
        author_name: r.get(3)?,
        author_color: r.get(4)?,
        parent_message_id,
        body_md: r.get(6)?,
        mentions,
        attachment_name: r.get(8)?,
        attachment_mime: r.get(9)?,
        created_at: parse_dt_col(10, &r.get::<_, String>(10)?)?,
    })
}

impl SqliteEncryptedStore {
    fn chat_attachments_dir(&self) -> PathBuf {
        self.vault_path
            .parent()
            .unwrap_or_else(|| std::path::Path::new("."))
            .join("chat_attachments")
    }

    pub(super) fn collab_list_channels(
        &self,
        space_id: Uuid,
        project_id: Option<Uuid>,
    ) -> AppResult<Vec<ChatChannel>> {
        let conn = self.lock_conn()?;
        let mut list = Vec::new();
        if let Some(pid) = project_id {
            let mut stmt = conn
                .prepare(
                    "SELECT c.id, c.space_id, c.project_id, c.name, c.description, c.created_by, c.created_at,
                            (SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id = c.id)
                     FROM chat_channels c
                     WHERE c.space_id = ?1 AND c.project_id = ?2
                     ORDER BY c.created_at ASC",
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let rows = stmt
                .query_map(params![space_id.to_string(), pid.to_string()], map_channel_row)
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in rows {
                list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
            }
        } else {
            let mut stmt = conn
                .prepare(
                    "SELECT c.id, c.space_id, c.project_id, c.name, c.description, c.created_by, c.created_at,
                            (SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id = c.id)
                     FROM chat_channels c
                     WHERE c.space_id = ?1 AND c.project_id IS NULL
                     ORDER BY c.created_at ASC",
                )
                .map_err(|e| AppError::Storage(e.to_string()))?;
            let rows = stmt
                .query_map([space_id.to_string()], map_channel_row)
                .map_err(|e| AppError::Storage(e.to_string()))?;
            for r in rows {
                list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
            }
        }
        Ok(list)
    }

    pub(super) fn collab_get_channel(&self, channel_id: Uuid) -> AppResult<Option<ChatChannel>> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT c.id, c.space_id, c.project_id, c.name, c.description, c.created_by, c.created_at,
                    (SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id = c.id)
             FROM chat_channels c WHERE c.id = ?1",
            [channel_id.to_string()],
            map_channel_row,
        )
        .optional()
        .map_err(|e| AppError::Storage(e.to_string()))
    }

    pub(super) fn collab_create_channel(&self, input: CreateChannelInput) -> AppResult<ChatChannel> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        conn.execute(
            "INSERT INTO chat_channels (id, space_id, project_id, name, description, created_by, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                id.to_string(),
                input.space_id.to_string(),
                input.project_id.map(|p| p.to_string()),
                input.name.trim(),
                input.description.trim(),
                input.created_by.to_string(),
                now.to_rfc3339(),
            ],
        )
        .map_err(|e| AppError::Storage(format!("Création canal chat échouée : {e}")))?;

        self.persist_locked(&conn)?;

        Ok(ChatChannel {
            id,
            space_id: input.space_id,
            project_id: input.project_id,
            name: input.name.trim().to_string(),
            description: input.description.trim().to_string(),
            created_by: input.created_by,
            created_at: now,
            message_count: 0,
        })
    }

    pub(super) fn collab_delete_channel(&self, channel_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare("SELECT attachment_path FROM chat_messages WHERE channel_id = ?1 AND attachment_path IS NOT NULL")
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let paths: Vec<String> = stmt
            .query_map([channel_id.to_string()], |r| r.get(0))
            .map_err(|e| AppError::Storage(e.to_string()))?
            .collect::<Result<_, _>>()
            .unwrap_or_default();

        conn.execute("DELETE FROM chat_channels WHERE id = ?1", [channel_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;

        for p in paths {
            let _ = fs::remove_file(p);
        }

        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn collab_list_messages(
        &self,
        channel_id: Uuid,
        search: Option<&str>,
    ) -> AppResult<Vec<ChatMessage>> {
        let conn = self.lock_conn()?;
        let pattern = search
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s.to_lowercase()))
            .unwrap_or_default();

        let mut stmt = conn
            .prepare(
                "SELECT m.id, m.channel_id, m.author_id, u.display_name, u.avatar_color,
                        m.parent_message_id, m.body_md, m.mentions_json,
                        m.attachment_name, m.attachment_mime, m.created_at
                 FROM chat_messages m
                 JOIN users u ON u.id = m.author_id
                 WHERE m.channel_id = ?1
                   AND (?2 = '' OR LOWER(m.body_md) LIKE ?2 OR LOWER(u.display_name) LIKE ?2)
                 ORDER BY m.created_at ASC",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let rows = stmt
            .query_map(params![channel_id.to_string(), pattern], map_message_row)
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn collab_add_message(&self, input: CreateChatMessageInput) -> AppResult<ChatMessage> {
        let id = Uuid::new_v4();
        let mut stored_path: Option<String> = None;

        if let Some(raw_bytes) = input.attachment_bytes {
            let dir = self.chat_attachments_dir();
            fs::create_dir_all(&dir).map_err(|e| {
                AppError::Storage(format!("Création dossier pièces jointes chat échouée : {e}"))
            })?;
            let enc = encrypt_bytes(&self.master_key, &raw_bytes)?;
            let path = dir.join(format!("{id}.enc"));
            fs::write(&path, enc).map_err(|e| {
                AppError::Storage(format!("Écriture pièce jointe chat chiffrée échouée : {e}"))
            })?;
            stored_path = Some(path.display().to_string());
        }

        let conn = self.lock_conn()?;
        let now = Utc::now();
        let mentions_json =
            serde_json::to_string(&input.mentions).unwrap_or_else(|_| "[]".into());

        conn.execute(
            "INSERT INTO chat_messages (id, channel_id, author_id, parent_message_id, body_md, mentions_json, attachment_name, attachment_mime, attachment_path, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                id.to_string(),
                input.channel_id.to_string(),
                input.author_id.to_string(),
                input.parent_message_id.map(|p| p.to_string()),
                input.body_md.trim(),
                mentions_json,
                input.attachment_name,
                input.attachment_mime,
                stored_path,
                now.to_rfc3339(),
            ],
        )
        .map_err(|e| AppError::Storage(format!("Envoi message chat échoué : {e}")))?;

        let (author_name, author_color): (String, String) = conn
            .query_row(
                "SELECT display_name, avatar_color FROM users WHERE id = ?1",
                [input.author_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or_else(|_| ("Utilisateur".into(), "#6366F1".into()));

        self.persist_locked(&conn)?;

        Ok(ChatMessage {
            id,
            channel_id: input.channel_id,
            author_id: input.author_id,
            author_name,
            author_color,
            parent_message_id: input.parent_message_id,
            body_md: input.body_md.trim().to_string(),
            mentions: input.mentions,
            attachment_name: input.attachment_name,
            attachment_mime: input.attachment_mime,
            created_at: now,
        })
    }

    pub(super) fn collab_read_attachment(
        &self,
        message_id: Uuid,
    ) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        let conn = self.lock_conn()?;
        struct ChatAttachmentRow {
            channel_id: String,
            name: Option<String>,
            mime: Option<String>,
            path: Option<String>,
        }
        let row = conn
            .query_row(
                "SELECT channel_id, attachment_name, attachment_mime, attachment_path
                 FROM chat_messages WHERE id = ?1",
                [message_id.to_string()],
                |r| {
                    Ok(ChatAttachmentRow {
                        channel_id: r.get(0)?,
                        name: r.get(1)?,
                        mime: r.get(2)?,
                        path: r.get(3)?,
                    })
                },
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some(ChatAttachmentRow {
            channel_id: chan_str,
            name: Some(name),
            mime,
            path: Some(path),
        }) = row
        else {
            return Ok(None);
        };
        let channel_id = Uuid::parse_str(&chan_str).map_err(|e| AppError::Storage(e.to_string()))?;
        let enc = fs::read(&path)
            .map_err(|e| AppError::Storage(format!("Lecture pièce jointe chat échouée : {e}")))?;
        let plain = decrypt_bytes(&self.master_key, &enc)?;

        Ok(Some((
            channel_id,
            AttachmentPayload {
                file_name: name,
                mime_type: mime.unwrap_or_else(|| "application/octet-stream".into()),
                data_base64: BASE64.encode(plain),
            },
        )))
    }

    pub(super) fn collab_delete_message(&self, message_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let path: Option<String> = conn
            .query_row(
                "SELECT attachment_path FROM chat_messages WHERE id = ?1",
                [message_id.to_string()],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?
            .flatten();
        conn.execute("DELETE FROM chat_messages WHERE id = ?1", [message_id.to_string()])
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if let Some(p) = path {
            let _ = fs::remove_file(p);
        }
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn collab_message_meta(&self, message_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        let conn = self.lock_conn()?;
        let row: Option<(String, String)> = conn
            .query_row(
                "SELECT channel_id, author_id FROM chat_messages WHERE id = ?1",
                [message_id.to_string()],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some((c, a)) => Ok(Some((
                Uuid::parse_str(&c).map_err(|e| AppError::Storage(e.to_string()))?,
                Uuid::parse_str(&a).map_err(|e| AppError::Storage(e.to_string()))?,
            ))),
            None => Ok(None),
        }
    }

    pub(super) fn notif_list(&self, user_id: Uuid, limit: usize) -> AppResult<Vec<NotificationItem>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, user_id, kind, title, body, entity_type, entity_id, is_read, created_at
                 FROM notifications
                 WHERE user_id = ?1
                 ORDER BY created_at DESC
                 LIMIT ?2",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map(params![user_id.to_string(), limit.min(200) as i64], |r| {
                Ok(NotificationItem {
                    id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    user_id: parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    kind: r.get(2)?,
                    title: r.get(3)?,
                    body: r.get(4)?,
                    entity_type: r.get(5)?,
                    entity_id: r.get(6)?,
                    is_read: r.get::<_, i64>(7)? != 0,
                    created_at: parse_dt_col(8, &r.get::<_, String>(8)?)?,
                })
            })
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }

    pub(super) fn notif_create(
        &self,
        input: CreateNotificationInput,
    ) -> AppResult<Option<NotificationItem>> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let inserted = conn
            .execute(
                "INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, entity_type, entity_id, dedupe_key, is_read, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 0, ?9)",
                params![
                    id.to_string(),
                    input.user_id.to_string(),
                    input.kind,
                    input.title,
                    input.body,
                    input.entity_type,
                    input.entity_id,
                    input.dedupe_key,
                    now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        if inserted == 0 {
            return Ok(None);
        }

        self.persist_locked(&conn)?;
        Ok(Some(NotificationItem {
            id,
            user_id: input.user_id,
            kind: input.kind,
            title: input.title,
            body: input.body,
            entity_type: input.entity_type,
            entity_id: input.entity_id,
            is_read: false,
            created_at: now,
        }))
    }

    pub(super) fn notif_mark_read(&self, user_id: Uuid, notification_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE notifications SET is_read = 1 WHERE id = ?1 AND user_id = ?2",
            params![notification_id.to_string(), user_id.to_string()],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn notif_mark_all_read(&self, user_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        conn.execute(
            "UPDATE notifications SET is_read = 1 WHERE user_id = ?1 AND is_read = 0",
            [user_id.to_string()],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn notif_get_prefs(&self, user_id: Uuid) -> AppResult<NotificationPreferences> {
        let conn = self.lock_conn()?;
        let row = conn
            .query_row(
                "SELECT in_app_enabled, windows_native_enabled, due_reminder_hours, mentions_enabled, chat_enabled
                 FROM notification_preferences WHERE user_id = ?1",
                [user_id.to_string()],
                |r| {
                    Ok(NotificationPreferences {
                        user_id,
                        in_app_enabled: r.get::<_, i64>(0)? != 0,
                        windows_native_enabled: r.get::<_, i64>(1)? != 0,
                        due_reminder_hours: r.get(2)?,
                        mentions_enabled: r.get::<_, i64>(3)? != 0,
                        chat_enabled: r.get::<_, i64>(4)? != 0,
                    })
                },
            )
            .optional()
            .map_err(|e| AppError::Storage(e.to_string()))?;

        Ok(row.unwrap_or(NotificationPreferences {
            user_id,
            in_app_enabled: true,
            windows_native_enabled: true,
            due_reminder_hours: 24,
            mentions_enabled: true,
            chat_enabled: true,
        }))
    }

    pub(super) fn notif_save_prefs(
        &self,
        prefs: NotificationPreferences,
    ) -> AppResult<NotificationPreferences> {
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO notification_preferences (user_id, in_app_enabled, windows_native_enabled, due_reminder_hours, mentions_enabled, chat_enabled, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(user_id) DO UPDATE SET
               in_app_enabled = excluded.in_app_enabled,
               windows_native_enabled = excluded.windows_native_enabled,
               due_reminder_hours = excluded.due_reminder_hours,
               mentions_enabled = excluded.mentions_enabled,
               chat_enabled = excluded.chat_enabled,
               updated_at = excluded.updated_at",
            params![
                prefs.user_id.to_string(),
                if prefs.in_app_enabled { 1 } else { 0 },
                if prefs.windows_native_enabled { 1 } else { 0 },
                prefs.due_reminder_hours.clamp(1, 168),
                if prefs.mentions_enabled { 1 } else { 0 },
                if prefs.chat_enabled { 1 } else { 0 },
                Utc::now().to_rfc3339(),
            ],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
        self.persist_locked(&conn)?;
        Ok(prefs)
    }

    pub(super) fn notif_list_user_due_tasks(
        &self,
        user_id: Uuid,
    ) -> AppResult<Vec<(Uuid, Uuid, String, String)>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT t.id, t.project_id, t.title, t.due_date
                 FROM tasks t
                 JOIN project_statuses ps ON ps.id = t.status_id
                 WHERE (t.assignee_id = ?1 OR (t.assignee_id IS NULL AND t.created_by = ?1))
                   AND t.due_date IS NOT NULL
                   AND ps.category != 'done'",
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let rows = stmt
            .query_map([user_id.to_string()], |r| {
                Ok((
                    parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                    parse_uuid_col(1, &r.get::<_, String>(1)?)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                ))
            })
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }
}
