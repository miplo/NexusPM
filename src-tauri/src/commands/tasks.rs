use crate::domain::error::AppResult;
use crate::domain::task::{
    Attachment, AttachmentPayload, ChecklistItem, Comment, GlobalSearchHit, ProjectTimeEntry,
    SavedView, Tag, TaskDependency, TaskDetail, TaskSummary, TimeEntry,
};
use crate::services::task_service::{
    self, AddAttachmentRequest, CreateSavedViewRequest, CreateTaskRequest, MoveTaskRequest,
    UpdateTaskRequest,
};
use crate::AppState;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub fn list_project_tasks(
    state: State<'_, AppState>,
    project_id: Uuid,
) -> AppResult<Vec<TaskSummary>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::list_project_tasks(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn list_project_all_tasks(
    state: State<'_, AppState>,
    project_id: Uuid,
) -> AppResult<Vec<TaskSummary>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::list_project_all_tasks(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn reparent_task(
    state: State<'_, AppState>,
    task_id: Uuid,
    new_parent_id: Option<Uuid>,
) -> AppResult<TaskSummary> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::reparent_task(store.as_ref(), &actor, task_id, new_parent_id)
}

#[tauri::command]
pub fn get_task_detail(state: State<'_, AppState>, task_id: Uuid) -> AppResult<TaskDetail> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::get_task_detail(store.as_ref(), &actor, task_id)
}

#[tauri::command]
pub fn create_task(
    state: State<'_, AppState>,
    request: CreateTaskRequest,
) -> AppResult<TaskSummary> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::create_task(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn update_task(
    state: State<'_, AppState>,
    request: UpdateTaskRequest,
) -> AppResult<TaskSummary> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::update_task(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn move_task(state: State<'_, AppState>, request: MoveTaskRequest) -> AppResult<TaskSummary> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::move_task(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn delete_task(state: State<'_, AppState>, task_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::delete_task(store.as_ref(), &actor, task_id)
}

#[tauri::command]
pub fn add_checklist_item(
    state: State<'_, AppState>,
    task_id: Uuid,
    title: String,
) -> AppResult<ChecklistItem> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::add_checklist_item(store.as_ref(), &actor, task_id, title)
}

#[tauri::command]
pub fn toggle_checklist_item(
    state: State<'_, AppState>,
    item_id: Uuid,
    is_done: bool,
) -> AppResult<ChecklistItem> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::toggle_checklist_item(store.as_ref(), &actor, item_id, is_done)
}

#[tauri::command]
pub fn delete_checklist_item(state: State<'_, AppState>, item_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::delete_checklist_item(store.as_ref(), &actor, item_id)
}

#[tauri::command]
pub fn list_space_tags(state: State<'_, AppState>, space_id: Uuid) -> AppResult<Vec<Tag>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::list_space_tags(store.as_ref(), &actor, space_id)
}

#[tauri::command]
pub fn create_tag(
    state: State<'_, AppState>,
    space_id: Uuid,
    name: String,
    color: String,
) -> AppResult<Tag> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::create_tag(store.as_ref(), &actor, space_id, name, color)
}

#[tauri::command]
pub fn attach_tag(state: State<'_, AppState>, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::attach_tag(store.as_ref(), &actor, task_id, tag_id)
}

#[tauri::command]
pub fn detach_tag(state: State<'_, AppState>, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::detach_tag(store.as_ref(), &actor, task_id, tag_id)
}

#[tauri::command]
pub fn set_custom_field_value(
    state: State<'_, AppState>,
    task_id: Uuid,
    custom_field_id: Uuid,
    value: Option<serde_json::Value>,
) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::set_custom_field_value(store.as_ref(), &actor, task_id, custom_field_id, value)
}

#[tauri::command]
pub fn add_comment(
    state: State<'_, AppState>,
    task_id: Uuid,
    body_md: String,
) -> AppResult<Comment> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::add_comment(store.as_ref(), &actor, task_id, body_md)
}

#[tauri::command]
pub fn delete_comment(state: State<'_, AppState>, comment_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::delete_comment(store.as_ref(), &actor, comment_id)
}

#[tauri::command]
pub fn add_attachment(
    state: State<'_, AppState>,
    request: AddAttachmentRequest,
) -> AppResult<Attachment> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::add_attachment(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn read_attachment(
    state: State<'_, AppState>,
    attachment_id: Uuid,
) -> AppResult<AttachmentPayload> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::read_attachment(store.as_ref(), &actor, attachment_id)
}

#[tauri::command]
pub fn delete_attachment(state: State<'_, AppState>, attachment_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::delete_attachment(store.as_ref(), &actor, attachment_id)
}

#[tauri::command]
pub fn start_timer(
    state: State<'_, AppState>,
    task_id: Uuid,
    note: Option<String>,
) -> AppResult<TimeEntry> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::start_timer(store.as_ref(), &actor, task_id, note)
}

#[tauri::command]
pub fn stop_timer(state: State<'_, AppState>, task_id: Uuid) -> AppResult<Option<TimeEntry>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::stop_timer(store.as_ref(), &actor, task_id)
}

#[tauri::command]
pub fn add_manual_time(
    state: State<'_, AppState>,
    task_id: Uuid,
    duration_minutes: i64,
    note: Option<String>,
) -> AppResult<TimeEntry> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::add_manual_time(store.as_ref(), &actor, task_id, duration_minutes, note)
}

#[tauri::command]
pub fn update_time_entry(
    state: State<'_, AppState>,
    entry_id: Uuid,
    duration_minutes: i64,
    note: Option<String>,
) -> AppResult<TimeEntry> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::update_time_entry(store.as_ref(), &actor, entry_id, duration_minutes, note)
}

#[tauri::command]
pub fn list_project_time_entries(
    state: State<'_, AppState>,
    project_id: Uuid,
) -> AppResult<Vec<ProjectTimeEntry>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::list_project_time_entries(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn delete_time_entry(state: State<'_, AppState>, entry_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::delete_time_entry(store.as_ref(), &actor, entry_id)
}

#[tauri::command]
pub fn list_saved_views(
    state: State<'_, AppState>,
    project_id: Uuid,
) -> AppResult<Vec<SavedView>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::list_saved_views(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn create_saved_view(
    state: State<'_, AppState>,
    request: CreateSavedViewRequest,
) -> AppResult<SavedView> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::create_saved_view(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn delete_saved_view(state: State<'_, AppState>, view_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::delete_saved_view(store.as_ref(), &actor, view_id)
}

#[tauri::command]
pub fn global_search(
    state: State<'_, AppState>,
    query: String,
) -> AppResult<Vec<GlobalSearchHit>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::global_search(store.as_ref(), &actor, query)
}

#[tauri::command]
pub fn list_project_dependencies(
    state: State<'_, AppState>,
    project_id: Uuid,
) -> AppResult<Vec<TaskDependency>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::list_project_dependencies(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn add_task_dependency(
    state: State<'_, AppState>,
    task_id: Uuid,
    depends_on_task_id: Uuid,
    dependency_type: Option<String>,
) -> AppResult<TaskDependency> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::add_task_dependency(
        store.as_ref(),
        &actor,
        task_id,
        depends_on_task_id,
        dependency_type,
    )
}

#[tauri::command]
pub fn delete_task_dependency(state: State<'_, AppState>, dependency_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    task_service::delete_task_dependency(store.as_ref(), &actor, dependency_id)
}
