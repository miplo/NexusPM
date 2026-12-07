use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatChannel {
    pub id: Uuid,
    pub space_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub description: String,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub message_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatMessage {
    pub id: Uuid,
    pub channel_id: Uuid,
    pub author_id: Uuid,
    pub author_name: String,
    pub author_color: String,
    pub parent_message_id: Option<Uuid>,
    pub body_md: String,
    pub mentions: Vec<String>,
    pub attachment_name: Option<String>,
    pub attachment_mime: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationItem {
    pub id: Uuid,
    pub user_id: Uuid,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub entity_type: Option<String>,
    pub entity_id: Option<String>,
    pub is_read: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotificationPreferences {
    pub user_id: Uuid,
    pub in_app_enabled: bool,
    pub windows_native_enabled: bool,
    pub due_reminder_hours: i64,
    pub mentions_enabled: bool,
    pub chat_enabled: bool,
}

#[derive(Debug, Clone)]
pub struct CreateChannelInput {
    pub space_id: Uuid,
    pub project_id: Option<Uuid>,
    pub name: String,
    pub description: String,
    pub created_by: Uuid,
}

#[derive(Debug, Clone)]
pub struct CreateChatMessageInput {
    pub channel_id: Uuid,
    pub author_id: Uuid,
    pub parent_message_id: Option<Uuid>,
    pub body_md: String,
    pub mentions: Vec<String>,
    pub attachment_name: Option<String>,
    pub attachment_mime: Option<String>,
    pub attachment_bytes: Option<Vec<u8>>,
}

#[derive(Debug, Clone)]
pub struct CreateNotificationInput {
    pub user_id: Uuid,
    pub kind: String,
    pub title: String,
    pub body: String,
    pub entity_type: Option<String>,
    pub entity_id: Option<String>,
    pub dedupe_key: Option<String>,
}
