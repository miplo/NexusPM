use crate::domain::collaboration::{
    ChatChannel, ChatMessage, NotificationItem, NotificationPreferences,
};
use crate::domain::error::AppResult;
use crate::domain::task::AttachmentPayload;
use crate::services::collaboration_service::{
    self, CreateChannelRequest, SendChatMessageRequest, UpdateNotificationPrefsRequest,
};
use crate::AppState;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub fn list_chat_channels(
    state: State<'_, AppState>,
    space_id: Uuid,
    project_id: Option<Uuid>,
) -> AppResult<Vec<ChatChannel>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::list_channels(store.as_ref(), &actor, space_id, project_id)
}

#[tauri::command]
pub fn create_chat_channel(
    state: State<'_, AppState>,
    request: CreateChannelRequest,
) -> AppResult<ChatChannel> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::create_channel(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn delete_chat_channel(state: State<'_, AppState>, channel_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::delete_channel(store.as_ref(), &actor, channel_id)
}

#[tauri::command]
pub fn list_chat_messages(
    state: State<'_, AppState>,
    channel_id: Uuid,
    search: Option<String>,
) -> AppResult<Vec<ChatMessage>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::list_messages(store.as_ref(), &actor, channel_id, search)
}

#[tauri::command]
pub fn send_chat_message(
    state: State<'_, AppState>,
    request: SendChatMessageRequest,
) -> AppResult<ChatMessage> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::send_message(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn read_chat_attachment(
    state: State<'_, AppState>,
    message_id: Uuid,
) -> AppResult<AttachmentPayload> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::read_chat_attachment(store.as_ref(), &actor, message_id)
}

#[tauri::command]
pub fn delete_chat_message(state: State<'_, AppState>, message_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::delete_message(store.as_ref(), &actor, message_id)
}

#[tauri::command]
pub fn list_notifications(state: State<'_, AppState>) -> AppResult<Vec<NotificationItem>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::list_notifications(store.as_ref(), &actor)
}

#[tauri::command]
pub fn mark_notification_read(
    state: State<'_, AppState>,
    notification_id: Uuid,
) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::mark_notification_read(store.as_ref(), &actor, notification_id)
}

#[tauri::command]
pub fn mark_all_notifications_read(state: State<'_, AppState>) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::mark_all_notifications_read(store.as_ref(), &actor)
}

#[tauri::command]
pub fn get_notification_preferences(
    state: State<'_, AppState>,
) -> AppResult<NotificationPreferences> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::get_preferences(store.as_ref(), &actor)
}

#[tauri::command]
pub fn update_notification_preferences(
    state: State<'_, AppState>,
    request: UpdateNotificationPrefsRequest,
) -> AppResult<NotificationPreferences> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::update_preferences(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn check_due_reminders(state: State<'_, AppState>) -> AppResult<Vec<NotificationItem>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    collaboration_service::check_due_reminders(store.as_ref(), &actor)
}
