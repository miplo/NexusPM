use crate::domain::collaboration::{
    ChatChannel, ChatMessage, CreateChannelInput, CreateChatMessageInput, CreateNotificationInput,
    NotificationItem, NotificationPreferences,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::{has_permission, Permission};
use crate::domain::task::AttachmentPayload;
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use crate::services::task_service::extract_mentions;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{NaiveDate, Utc};
use serde::Deserialize;
use uuid::Uuid;

const MAX_CHAT_ATTACHMENT_BYTES: usize = 15 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateChannelRequest {
    pub space_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendChatMessageRequest {
    pub channel_id: Uuid,
    pub parent_message_id: Option<Uuid>,
    pub body_md: String,
    pub attachment_name: Option<String>,
    pub attachment_mime: Option<String>,
    pub attachment_base64: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNotificationPrefsRequest {
    pub in_app_enabled: bool,
    pub windows_native_enabled: bool,
    pub due_reminder_hours: i64,
    pub mentions_enabled: bool,
    pub chat_enabled: bool,
}

fn require_scope_perm(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    project_id: Option<Uuid>,
    perm: Permission,
) -> AppResult<()> {
    let role = match project_id {
        Some(pid) => store.get_effective_project_role(pid, actor.id, actor.global_role)?,
        None => store.get_space_role(space_id, actor.id, actor.global_role)?,
    };
    if !has_permission(actor.global_role, role, perm) {
        return Err(AppError::Forbidden(
            "Droits insuffisants sur cet espace d'échange.".into(),
        ));
    }
    Ok(())
}

pub fn list_channels(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    project_id: Option<Uuid>,
) -> AppResult<Vec<ChatChannel>> {
    require_scope_perm(store, actor, space_id, project_id, Permission::ReadContent)?;
    let mut channels = store.list_channels(space_id, project_id)?;
    // Crée automatiquement le canal `#général` au premier accès
    if channels.is_empty() {
        let created = store.create_channel(CreateChannelInput {
            space_id,
            project_id,
            name: "général".into(),
            description: "Canal principal d'équipe".into(),
            created_by: actor.id,
        })?;
        channels.push(created);
    }
    Ok(channels)
}

pub fn create_channel(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateChannelRequest,
) -> AppResult<ChatChannel> {
    require_scope_perm(
        store,
        actor,
        req.space_id,
        req.project_id,
        Permission::PostCommentOrChat,
    )?;
    let clean_name = req.name.trim().trim_start_matches('#').to_string();
    if clean_name.is_empty() {
        return Err(AppError::Validation("Le nom du canal est requis.".into()));
    }
    store.create_channel(CreateChannelInput {
        space_id: req.space_id,
        project_id: req.project_id,
        name: clean_name,
        description: req.description.unwrap_or_default(),
        created_by: actor.id,
    })
}

pub fn delete_channel(
    store: &dyn DataStore,
    actor: &UserProfile,
    channel_id: Uuid,
) -> AppResult<()> {
    let channel = store
        .get_channel(channel_id)?
        .ok_or_else(|| AppError::NotFound("Canal introuvable.".into()))?;
    require_scope_perm(
        store,
        actor,
        channel.space_id,
        channel.project_id,
        Permission::ManageProjectStructure,
    )?;
    store.delete_channel(channel_id)
}

pub fn list_messages(
    store: &dyn DataStore,
    actor: &UserProfile,
    channel_id: Uuid,
    search: Option<String>,
) -> AppResult<Vec<ChatMessage>> {
    let channel = store
        .get_channel(channel_id)?
        .ok_or_else(|| AppError::NotFound("Canal introuvable.".into()))?;
    require_scope_perm(
        store,
        actor,
        channel.space_id,
        channel.project_id,
        Permission::ReadContent,
    )?;
    store.list_chat_messages(channel_id, search.as_deref())
}

pub fn send_message(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: SendChatMessageRequest,
) -> AppResult<ChatMessage> {
    let channel = store
        .get_channel(req.channel_id)?
        .ok_or_else(|| AppError::NotFound("Canal introuvable.".into()))?;
    require_scope_perm(
        store,
        actor,
        channel.space_id,
        channel.project_id,
        Permission::PostCommentOrChat,
    )?;

    if req.body_md.trim().is_empty() && req.attachment_base64.is_none() {
        return Err(AppError::Validation("Le message ne peut pas être vide.".into()));
    }

    let attachment_bytes = match req.attachment_base64.as_deref() {
        Some(b64) if !b64.trim().is_empty() => {
            let bytes = BASE64
                .decode(b64.trim())
                .map_err(|_| AppError::Validation("Pièce jointe Base64 invalide.".into()))?;
            if bytes.len() > MAX_CHAT_ATTACHMENT_BYTES {
                return Err(AppError::Validation(
                    "La pièce jointe dépasse la limite autorisée (15 Mo).".into(),
                ));
            }
            Some(bytes)
        }
        _ => None,
    };

    let mentions = extract_mentions(&req.body_md);

    let msg = store.add_chat_message(CreateChatMessageInput {
        channel_id: req.channel_id,
        author_id: actor.id,
        parent_message_id: req.parent_message_id,
        body_md: req.body_md,
        mentions: mentions.clone(),
        attachment_name: req.attachment_name,
        attachment_mime: req.attachment_mime,
        attachment_bytes,
    })?;

    // Génère des notifications pour chaque utilisateur mentionné via `@email` ou `@nom`
    if !mentions.is_empty() {
        if let Ok(all_users) = store.list_users() {
            for target in all_users {
                if !target.is_active || target.id == actor.id {
                    continue;
                }
                let matched = mentions.iter().any(|m| {
                    let ml = m.to_lowercase();
                    target.email.to_lowercase() == ml
                        || target.display_name.to_lowercase().replace(' ', ".") == ml
                        || target.display_name.to_lowercase().starts_with(&ml)
                });
                if matched {
                    let prefs = store.get_notification_preferences(target.id)?;
                    if prefs.mentions_enabled {
                        let _ = store.create_notification(CreateNotificationInput {
                            user_id: target.id,
                            kind: "mention".into(),
                            title: format!("{} vous a mentionné dans #{}", actor.display_name, channel.name),
                            body: msg.body_md.chars().take(160).collect(),
                            entity_type: Some("chat".into()),
                            entity_id: Some(channel.id.to_string()),
                            dedupe_key: None,
                        });
                    }
                }
            }
        }
    }

    Ok(msg)
}

pub fn read_chat_attachment(
    store: &dyn DataStore,
    actor: &UserProfile,
    message_id: Uuid,
) -> AppResult<AttachmentPayload> {
    let (channel_id, payload) = store
        .read_chat_attachment(message_id)?
        .ok_or_else(|| AppError::NotFound("Pièce jointe introuvable.".into()))?;
    let channel = store
        .get_channel(channel_id)?
        .ok_or_else(|| AppError::NotFound("Canal introuvable.".into()))?;
    require_scope_perm(
        store,
        actor,
        channel.space_id,
        channel.project_id,
        Permission::ReadContent,
    )?;
    Ok(payload)
}

pub fn delete_message(
    store: &dyn DataStore,
    actor: &UserProfile,
    message_id: Uuid,
) -> AppResult<()> {
    let (channel_id, author_id) = store
        .get_chat_message_meta(message_id)?
        .ok_or_else(|| AppError::NotFound("Message introuvable.".into()))?;
    let channel = store
        .get_channel(channel_id)?
        .ok_or_else(|| AppError::NotFound("Canal introuvable.".into()))?;
    if author_id != actor.id {
        require_scope_perm(
            store,
            actor,
            channel.space_id,
            channel.project_id,
            Permission::ManageProjectStructure,
        )?;
    } else {
        require_scope_perm(
            store,
            actor,
            channel.space_id,
            channel.project_id,
            Permission::PostCommentOrChat,
        )?;
    }
    store.delete_chat_message(message_id)
}

pub fn list_notifications(
    store: &dyn DataStore,
    actor: &UserProfile,
) -> AppResult<Vec<NotificationItem>> {
    store.list_notifications(actor.id, 100)
}

pub fn mark_notification_read(
    store: &dyn DataStore,
    actor: &UserProfile,
    notification_id: Uuid,
) -> AppResult<()> {
    store.mark_notification_read(actor.id, notification_id)
}

pub fn mark_all_notifications_read(store: &dyn DataStore, actor: &UserProfile) -> AppResult<()> {
    store.mark_all_notifications_read(actor.id)
}

pub fn get_preferences(
    store: &dyn DataStore,
    actor: &UserProfile,
) -> AppResult<NotificationPreferences> {
    store.get_notification_preferences(actor.id)
}

pub fn update_preferences(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: UpdateNotificationPrefsRequest,
) -> AppResult<NotificationPreferences> {
    store.save_notification_preferences(NotificationPreferences {
        user_id: actor.id,
        in_app_enabled: req.in_app_enabled,
        windows_native_enabled: req.windows_native_enabled,
        due_reminder_hours: req.due_reminder_hours,
        mentions_enabled: req.mentions_enabled,
        chat_enabled: req.chat_enabled,
    })
}

/// Génère sans doublon les rappels d'échéance (tâches en retard ou dues dans la fenêtre configurée).
pub fn check_due_reminders(
    store: &dyn DataStore,
    actor: &UserProfile,
) -> AppResult<Vec<NotificationItem>> {
    let prefs = store.get_notification_preferences(actor.id)?;
    let horizon_days = (prefs.due_reminder_hours + 23) / 24;
    let today = Utc::now().date_naive();
    let limit_date = today + chrono::Duration::days(horizon_days);

    let due_tasks = store.list_user_due_tasks(actor.id)?;
    let mut created = Vec::new();

    for (task_id, project_id, title, due_str) in due_tasks {
        let Ok(due_date) = NaiveDate::parse_from_str(&due_str, "%Y-%m-%d") else {
            continue;
        };
        if due_date <= limit_date {
            let status_label = if due_date < today {
                "Échéance dépassée"
            } else if due_date == today {
                "Échéance aujourd'hui"
            } else {
                "Échéance proche"
            };
            let dedupe = format!("due:{task_id}:{today}");
            if let Some(notif) = store.create_notification(CreateNotificationInput {
                user_id: actor.id,
                kind: "due_reminder".into(),
                title: format!("{status_label} : {title}"),
                body: format!("Échéance prévue le {due_str}"),
                entity_type: Some("task".into()),
                entity_id: Some(format!("{project_id}:{task_id}")),
                dedupe_key: Some(dedupe),
            })? {
                created.push(notif);
            }
        }
    }

    Ok(created)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::rbac::{GlobalRole, ScopeRole};
    use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
    use crate::security::crypto::MasterKey;
    use crate::services::admin_service::{self, AdminCreateUserRequest};
    use crate::services::auth_service::{self, SetupFirstAdminRequest};
    use crate::services::project_service::{self, CreateProjectRequest};
    use crate::services::space_service::{self, CreateSpaceRequest, SetSpaceMemberRequest};
    use crate::services::task_service::{self, CreateTaskRequest};
    use tempfile::tempdir;

    #[test]
    fn chat_mentions_encrypted_attachments_due_reminders_and_mindmap_reparent() {
        let dir = tempdir().expect("tempdir");
        let store =
            SqliteEncryptedStore::open(dir.path().join("j3.nxdb"), MasterKey::generate())
                .expect("open");

        let admin = auth_service::setup_first_admin(
            &store,
            SetupFirstAdminRequest {
                email: "admin@nexus.fr".into(),
                display_name: "Admin".into(),
                password: "Password123!".into(),
                confirm_password: "Password123!".into(),
                locale: Some("fr".into()),
            },
        )
        .expect("admin");

        let bob = admin_service::create_user(
            &store,
            &admin,
            AdminCreateUserRequest {
                email: "bob@nexus.fr".into(),
                display_name: "Bob".into(),
                first_name: None,
                last_name: None,
                phone: None,
                organization: None,
                job_title: None,
                department: None,
                notes: None,
                password: "Password123!".into(),
                global_role: GlobalRole::Member,
                avatar_color: None,
                locale: Some("fr".into()),
            },
        )
        .expect("bob");

        let space = space_service::create_space(
            &store,
            &admin,
            CreateSpaceRequest {
                name: "Équipe".into(),
                description: None,
                color: None,
                icon: None,
            },
        )
        .expect("space");

        space_service::upsert_space_member(
            &store,
            &admin,
            SetSpaceMemberRequest {
                space_id: space.id,
                user_id: bob.id,
                role: ScopeRole::Reader,
            },
        )
        .expect("grant reader");

        // Auto-création canal #général + message avec @mention + pièce jointe chiffrée
        let channels = list_channels(&store, &admin, space.id, None).expect("channels");
        assert_eq!(channels.len(), 1);
        assert_eq!(channels[0].name, "général");

        // Un lecteur ne peut pas poster dans le chat
        assert!(matches!(
            send_message(
                &store,
                &bob,
                SendChatMessageRequest {
                    channel_id: channels[0].id,
                    parent_message_id: None,
                    body_md: "Interdit".into(),
                    attachment_name: None,
                    attachment_mime: None,
                    attachment_base64: None,
                }
            ),
            Err(AppError::Forbidden(_))
        ));

        let msg = send_message(
            &store,
            &admin,
            SendChatMessageRequest {
                channel_id: channels[0].id,
                parent_message_id: None,
                body_md: "Salut @bob@nexus.fr voici le doc !".into(),
                attachment_name: Some("plan.txt".into()),
                attachment_mime: Some("text/plain".into()),
                attachment_base64: Some(BASE64.encode(b"SECRET-CHAT-FILE")),
            },
        )
        .expect("send msg");

        let att = read_chat_attachment(&store, &bob, msg.id).expect("read att");
        assert_eq!(BASE64.decode(att.data_base64).expect("b64"), b"SECRET-CHAT-FILE");

        // Bob a reçu la notification de @mention !
        let bob_notifs = list_notifications(&store, &bob).expect("notifs");
        assert_eq!(bob_notifs.len(), 1);
        assert_eq!(bob_notifs[0].kind, "mention");

        // Tâches + reparentage MindMap + rappel d'échéance
        let project = project_service::create_project(
            &store,
            &admin,
            CreateProjectRequest {
                space_id: space.id,
                folder_id: None,
                name: "MindMap & Charge".into(),
                description: None,
                color: None,
                icon: None,
                is_template: Some(false),
                start_date: None,
                due_date: None,
                end_date: None,
            },
        )
        .expect("project");

        let today = Utc::now().date_naive().format("%Y-%m-%d").to_string();
        let t1 = task_service::create_task(
            &store,
            &admin,
            CreateTaskRequest {
                project_id: project.id,
                parent_task_id: None,
                status_id: None,
                title: "Parent".into(),
                description: None,
                priority: None,
                assignee_id: Some(admin.id),
                start_date: None,
                due_date: Some(today),
                estimated_minutes: Some(120),
                is_milestone: None,
            },
        )
        .expect("t1");

        let t2 = task_service::create_task(
            &store,
            &admin,
            CreateTaskRequest {
                project_id: project.id,
                parent_task_id: None,
                status_id: None,
                title: "Enfant".into(),
                description: None,
                priority: None,
                assignee_id: None,
                start_date: None,
                due_date: None,
                estimated_minutes: None,
                is_milestone: None,
            },
        )
        .expect("t2");

        let reparented = task_service::reparent_task(&store, &admin, t2.id, Some(t1.id)).expect("reparent");
        assert_eq!(reparented.parent_task_id, Some(t1.id));

        // Boucle hiérarchique t1 sous t2 refusée !
        assert!(matches!(
            task_service::reparent_task(&store, &admin, t1.id, Some(t2.id)),
            Err(AppError::Validation(_))
        ));

        // Rappel d'échéance déclenché une seule fois (déduplication)
        let r1 = check_due_reminders(&store, &admin).expect("reminders 1");
        assert_eq!(r1.len(), 1);
        let r2 = check_due_reminders(&store, &admin).expect("reminders 2");
        assert_eq!(r2.len(), 0);
    }
}
