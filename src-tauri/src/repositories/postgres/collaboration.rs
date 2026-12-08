use super::{parse_dt, parse_uuid, PostgresStore};
use crate::domain::collaboration::{
    ChatChannel, ChatMessage, CreateChannelInput, CreateChatMessageInput, CreateNotificationInput,
    NotificationItem, NotificationPreferences,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::task::AttachmentPayload;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::Utc;
use postgres::Row;
use serde_json::json;
use uuid::Uuid;

fn map_channel(r: &Row) -> AppResult<ChatChannel> {
    let project_str: Option<String> = r.get(2);
    let project_id = match project_str {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    Ok(ChatChannel {
        id: parse_uuid(r.get::<_, &str>(0))?,
        space_id: parse_uuid(r.get::<_, &str>(1))?,
        project_id,
        name: r.get(3),
        description: r.get(4),
        created_by: parse_uuid(r.get::<_, &str>(5))?,
        created_at: parse_dt(r.get::<_, &str>(6))?,
        message_count: r.get(7),
    })
}

fn map_message(r: &Row) -> AppResult<ChatMessage> {
    let parent_str: Option<String> = r.get(5);
    let parent_message_id = match parent_str {
        Some(s) => Some(parse_uuid(&s)?),
        None => None,
    };
    let mentions_json: &str = r.get(7);
    let mentions: Vec<String> = serde_json::from_str(mentions_json).unwrap_or_default();

    Ok(ChatMessage {
        id: parse_uuid(r.get::<_, &str>(0))?,
        channel_id: parse_uuid(r.get::<_, &str>(1))?,
        author_id: parse_uuid(r.get::<_, &str>(2))?,
        author_name: r.get(3),
        author_color: r.get(4),
        parent_message_id,
        body_md: r.get(6),
        mentions,
        attachment_name: r.get(8),
        attachment_mime: r.get(9),
        created_at: parse_dt(r.get::<_, &str>(10))?,
    })
}

impl PostgresStore {
    pub(super) fn pg_collab_list_channels(
        &self,
        space_id: Uuid,
        project_id: Option<Uuid>,
    ) -> AppResult<Vec<ChatChannel>> {
        let mut client = self.lock_client()?;
        let rows = if let Some(pid) = project_id {
            client.query(
                "SELECT c.id, c.space_id, c.project_id, c.name, c.description, c.created_by, c.created_at,
                        (SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id = c.id)::BIGINT
                 FROM chat_channels c
                 WHERE c.space_id = $1 AND c.project_id = $2
                 ORDER BY c.created_at ASC",
                &[&space_id.to_string(), &pid.to_string()],
            )
        } else {
            client.query(
                "SELECT c.id, c.space_id, c.project_id, c.name, c.description, c.created_by, c.created_at,
                        (SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id = c.id)::BIGINT
                 FROM chat_channels c
                 WHERE c.space_id = $1 AND c.project_id IS NULL
                 ORDER BY c.created_at ASC",
                &[&space_id.to_string()],
            )
        }
        .map_err(|e| AppError::Storage(e.to_string()))?;

        rows.iter().map(map_channel).collect()
    }

    pub(super) fn pg_collab_get_channel(&self, channel_id: Uuid) -> AppResult<Option<ChatChannel>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT c.id, c.space_id, c.project_id, c.name, c.description, c.created_by, c.created_at,
                        (SELECT COUNT(*) FROM chat_messages m WHERE m.channel_id = c.id)::BIGINT
                 FROM chat_channels c WHERE c.id = $1",
                &[&channel_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(map_channel(&r)?)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_collab_create_channel(
        &self,
        input: CreateChannelInput,
    ) -> AppResult<ChatChannel> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let pid_str = input.project_id.map(|p| p.to_string());
        let name = input.name.trim().to_string();
        let desc = input.description.trim().to_string();

        client
            .execute(
                "INSERT INTO chat_channels (id, space_id, project_id, name, description, created_by, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)",
                &[
                    &id.to_string(),
                    &input.space_id.to_string(),
                    &pid_str,
                    &name,
                    &desc,
                    &input.created_by.to_string(),
                    &now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Création canal chat PG échouée : {e}")))?;

        let payload = json!({
            "kind": "chat",
            "action": "channel_created",
            "spaceId": input.space_id,
            "projectId": input.project_id,
            "channelId": id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);

        Ok(ChatChannel {
            id,
            space_id: input.space_id,
            project_id: input.project_id,
            name,
            description: desc,
            created_by: input.created_by,
            created_at: now,
            message_count: 0,
        })
    }

    pub(super) fn pg_collab_delete_channel(&self, channel_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM chat_channels WHERE id = $1",
                &[&channel_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let payload = json!({
            "kind": "chat",
            "action": "channel_deleted",
            "channelId": channel_id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);
        Ok(())
    }

    pub(super) fn pg_collab_list_messages(
        &self,
        channel_id: Uuid,
        search: Option<&str>,
    ) -> AppResult<Vec<ChatMessage>> {
        let mut client = self.lock_client()?;
        let pattern = search
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s.to_lowercase()))
            .unwrap_or_default();

        let rows = client
            .query(
                "SELECT m.id, m.channel_id, m.author_id, u.display_name, u.avatar_color,
                        m.parent_message_id, m.body_md, m.mentions_json,
                        m.attachment_name, m.attachment_mime, m.created_at
                 FROM chat_messages m
                 JOIN users u ON u.id = m.author_id
                 WHERE m.channel_id = $1
                   AND ($2 = '' OR LOWER(m.body_md) LIKE $2 OR LOWER(u.display_name) LIKE $2)
                 ORDER BY m.created_at ASC",
                &[&channel_id.to_string(), &pattern],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        rows.iter().map(map_message).collect()
    }

    pub(super) fn pg_collab_add_message(
        &self,
        input: CreateChatMessageInput,
    ) -> AppResult<ChatMessage> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let mentions_json =
            serde_json::to_string(&input.mentions).unwrap_or_else(|_| "[]".into());
        let parent_str = input.parent_message_id.map(|p| p.to_string());
        let body = input.body_md.trim().to_string();
        let author_str = input.author_id.to_string();

        client
            .execute(
                "INSERT INTO chat_messages (id, channel_id, author_id, parent_message_id, body_md, mentions_json, attachment_name, attachment_mime, attachment_bytes, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
                &[
                    &id.to_string(),
                    &input.channel_id.to_string(),
                    &author_str,
                    &parent_str,
                    &body,
                    &mentions_json,
                    &input.attachment_name,
                    &input.attachment_mime,
                    &input.attachment_bytes,
                    &now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Envoi message chat PG échoué : {e}")))?;

        let (author_name, author_color): (String, String) = client
            .query_opt(
                "SELECT display_name, avatar_color FROM users WHERE id = $1",
                &[&author_str],
            )
            .ok()
            .flatten()
            .map(|r| (r.get(0), r.get(1)))
            .unwrap_or_else(|| ("Utilisateur".into(), "#6366F1".into()));

        let payload = json!({
            "kind": "chat",
            "action": "message_added",
            "channelId": input.channel_id,
            "messageId": id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);

        Ok(ChatMessage {
            id,
            channel_id: input.channel_id,
            author_id: input.author_id,
            author_name,
            author_color,
            parent_message_id: input.parent_message_id,
            body_md: body,
            mentions: input.mentions,
            attachment_name: input.attachment_name,
            attachment_mime: input.attachment_mime,
            created_at: now,
        })
    }

    pub(super) fn pg_collab_add_message_verified(
        &self,
        input: CreateChatMessageInput,
    ) -> AppResult<(ChatMessage, i64)> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let mentions_json =
            serde_json::to_string(&input.mentions).unwrap_or_else(|_| "[]".into());
        let parent_str = input.parent_message_id.map(|p| p.to_string());
        let body = input.body_md.trim().to_string();
        let author_str = input.author_id.to_string();
        let id_str = id.to_string();
        let expected_len = input
            .attachment_bytes
            .as_ref()
            .map(|b| b.len() as i64)
            .unwrap_or(0);

        let mut tx = client.transaction().map_err(|e| {
            AppError::Storage(format!("Ouverture transaction chat PG échouée : {e}"))
        })?;

        tx.execute(
            "INSERT INTO chat_messages (id, channel_id, author_id, parent_message_id, body_md, mentions_json, attachment_name, attachment_mime, attachment_bytes, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
            &[
                &id_str,
                &input.channel_id.to_string(),
                &author_str,
                &parent_str,
                &body,
                &mentions_json,
                &input.attachment_name,
                &input.attachment_mime,
                &input.attachment_bytes,
                &now.to_rfc3339(),
            ],
        )
        .map_err(|e| AppError::Storage(format!("Insertion message chat PG échouée : {e}")))?;

        let stored_len: i64 = if input.attachment_bytes.is_some() {
            let row = tx
                .query_one(
                    "SELECT COALESCE(OCTET_LENGTH(attachment_bytes), 0)::BIGINT FROM chat_messages WHERE id = $1",
                    &[&id_str],
                )
                .map_err(|e| {
                    AppError::Storage(format!(
                        "Vérification OCTET_LENGTH pièce jointe chat PG échouée : {e}"
                    ))
                })?;
            row.get(0)
        } else {
            0
        };

        if stored_len != expected_len {
            return Err(AppError::Storage(format!(
                "Échec intégrité OCTET_LENGTH pièce jointe chat : attendu {expected_len} octets, stocké {stored_len} octets."
            )));
        }

        let (author_name, author_color): (String, String) = tx
            .query_opt(
                "SELECT display_name, avatar_color FROM users WHERE id = $1",
                &[&author_str],
            )
            .ok()
            .flatten()
            .map(|r| (r.get(0), r.get(1)))
            .unwrap_or_else(|| ("Utilisateur".into(), "#6366F1".into()));

        tx.commit().map_err(|e| {
            AppError::Storage(format!("Validation transaction chat PG échouée : {e}"))
        })?;

        Ok((
            ChatMessage {
                id,
                channel_id: input.channel_id,
                author_id: input.author_id,
                author_name,
                author_color,
                parent_message_id: input.parent_message_id,
                body_md: body,
                mentions: input.mentions,
                attachment_name: input.attachment_name,
                attachment_mime: input.attachment_mime,
                created_at: now,
            },
            stored_len,
        ))
    }

    pub(super) fn pg_collab_read_attachment(
        &self,
        message_id: Uuid,
    ) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT channel_id, attachment_name, attachment_mime, attachment_bytes
                 FROM chat_messages WHERE id = $1",
                &[&message_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let Some(r) = row else {
            return Ok(None);
        };
        let channel_id = parse_uuid(r.get::<_, &str>(0))?;
        let name: Option<String> = r.get(1);
        let mime: Option<String> = r.get(2);
        let bytes: Option<Vec<u8>> = r.get(3);

        let (Some(file_name), Some(raw)) = (name, bytes) else {
            return Ok(None);
        };

        Ok(Some((
            channel_id,
            AttachmentPayload {
                file_name,
                mime_type: mime.unwrap_or_else(|| "application/octet-stream".into()),
                data_base64: BASE64.encode(raw),
            },
        )))
    }

    pub(super) fn pg_collab_delete_message(&self, message_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "DELETE FROM chat_messages WHERE id = $1",
                &[&message_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        let payload = json!({
            "kind": "chat",
            "action": "message_deleted",
            "messageId": message_id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);
        Ok(())
    }

    pub(super) fn pg_collab_message_meta(
        &self,
        message_id: Uuid,
    ) -> AppResult<Option<(Uuid, Uuid)>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT channel_id, author_id FROM chat_messages WHERE id = $1",
                &[&message_id.to_string()],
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

    pub(super) fn pg_notif_list(
        &self,
        user_id: Uuid,
        limit: usize,
    ) -> AppResult<Vec<NotificationItem>> {
        let mut client = self.lock_client()?;
        let lim = limit.min(200) as i64;
        let rows = client
            .query(
                "SELECT id, user_id, kind, title, body, entity_type, entity_id, is_read, created_at
                 FROM notifications
                 WHERE user_id = $1
                 ORDER BY created_at DESC
                 LIMIT $2",
                &[&user_id.to_string(), &lim],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push(NotificationItem {
                id: parse_uuid(r.get::<_, &str>(0))?,
                user_id: parse_uuid(r.get::<_, &str>(1))?,
                kind: r.get(2),
                title: r.get(3),
                body: r.get(4),
                entity_type: r.get(5),
                entity_id: r.get(6),
                is_read: r.get(7),
                created_at: parse_dt(r.get::<_, &str>(8))?,
            });
        }
        Ok(list)
    }

    pub(super) fn pg_notif_create(
        &self,
        input: CreateNotificationInput,
    ) -> AppResult<Option<NotificationItem>> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();

        let inserted = client
            .execute(
                "INSERT INTO notifications (id, user_id, kind, title, body, entity_type, entity_id, dedupe_key, is_read, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, FALSE, $9)
                 ON CONFLICT DO NOTHING",
                &[
                    &id.to_string(),
                    &input.user_id.to_string(),
                    &input.kind,
                    &input.title,
                    &input.body,
                    &input.entity_type,
                    &input.entity_id,
                    &input.dedupe_key,
                    &now.to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        if inserted == 0 {
            return Ok(None);
        }

        let payload = json!({
            "kind": "notification",
            "userId": input.user_id,
            "notificationId": id,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &payload);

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

    pub(super) fn pg_notif_mark_read(&self, user_id: Uuid, notification_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2",
                &[&notification_id.to_string(), &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_notif_mark_all_read(&self, user_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        client
            .execute(
                "UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE",
                &[&user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_notif_get_prefs(&self, user_id: Uuid) -> AppResult<NotificationPreferences> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT in_app_enabled, windows_native_enabled, due_reminder_hours, mentions_enabled, chat_enabled
                 FROM notification_preferences WHERE user_id = $1",
                &[&user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        Ok(match row {
            Some(r) => NotificationPreferences {
                user_id,
                in_app_enabled: r.get(0),
                windows_native_enabled: r.get(1),
                due_reminder_hours: r.get(2),
                mentions_enabled: r.get(3),
                chat_enabled: r.get(4),
            },
            None => NotificationPreferences {
                user_id,
                in_app_enabled: true,
                windows_native_enabled: true,
                due_reminder_hours: 24,
                mentions_enabled: true,
                chat_enabled: true,
            },
        })
    }

    pub(super) fn pg_notif_save_prefs(
        &self,
        prefs: NotificationPreferences,
    ) -> AppResult<NotificationPreferences> {
        let mut client = self.lock_client()?;
        let clamped = prefs.due_reminder_hours.clamp(1, 168);
        client
            .execute(
                "INSERT INTO notification_preferences (user_id, in_app_enabled, windows_native_enabled, due_reminder_hours, mentions_enabled, chat_enabled, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)
                 ON CONFLICT (user_id) DO UPDATE SET
                   in_app_enabled = EXCLUDED.in_app_enabled,
                   windows_native_enabled = EXCLUDED.windows_native_enabled,
                   due_reminder_hours = EXCLUDED.due_reminder_hours,
                   mentions_enabled = EXCLUDED.mentions_enabled,
                   chat_enabled = EXCLUDED.chat_enabled,
                   updated_at = EXCLUDED.updated_at",
                &[
                    &prefs.user_id.to_string(),
                    &prefs.in_app_enabled,
                    &prefs.windows_native_enabled,
                    &clamped,
                    &prefs.mentions_enabled,
                    &prefs.chat_enabled,
                    &Utc::now().to_rfc3339(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(NotificationPreferences {
            due_reminder_hours: clamped,
            ..prefs
        })
    }

    pub(super) fn pg_notif_list_user_due_tasks(
        &self,
        user_id: Uuid,
    ) -> AppResult<Vec<(Uuid, Uuid, String, String)>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT t.id, t.project_id, t.title, t.due_date
                 FROM tasks t
                 JOIN project_statuses ps ON ps.id = t.status_id
                 WHERE (t.assignee_id = $1 OR (t.assignee_id IS NULL AND t.created_by = $1))
                   AND t.due_date IS NOT NULL
                   AND ps.category != 'done'",
                &[&user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            list.push((
                parse_uuid(r.get::<_, &str>(0))?,
                parse_uuid(r.get::<_, &str>(1))?,
                r.get(2),
                r.get(3),
            ));
        }
        Ok(list)
    }
}
