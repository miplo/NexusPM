use crate::domain::error::AppResult;
use crate::domain::project::{CustomField, Project, ProjectMember, ProjectStatus};
use crate::services::project_service::{
    self, CloneTemplateRequest, CreateCustomFieldRequest, CreateProjectRequest,
    CreateStatusRequest, ProjectDetails, SetProjectMemberRequest, UpdateCustomFieldRequest,
    UpdateProjectRequest, UpdateStatusRequest,
};
use crate::AppState;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub fn get_project_details(
    state: State<'_, AppState>,
    project_id: Uuid,
) -> AppResult<ProjectDetails> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::get_project_details(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn list_templates(state: State<'_, AppState>) -> AppResult<Vec<Project>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::list_templates(store.as_ref(), &actor)
}

#[tauri::command]
pub fn create_project(
    state: State<'_, AppState>,
    request: CreateProjectRequest,
) -> AppResult<Project> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::create_project(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn update_project(
    state: State<'_, AppState>,
    request: UpdateProjectRequest,
) -> AppResult<Project> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::update_project(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn delete_project(state: State<'_, AppState>, project_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::delete_project(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn clone_template(
    state: State<'_, AppState>,
    request: CloneTemplateRequest,
) -> AppResult<Project> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::clone_template(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn upsert_project_member(
    state: State<'_, AppState>,
    request: SetProjectMemberRequest,
) -> AppResult<Vec<ProjectMember>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::upsert_project_member(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn remove_project_member(
    state: State<'_, AppState>,
    project_id: Uuid,
    user_id: Uuid,
) -> AppResult<Vec<ProjectMember>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::remove_project_member(store.as_ref(), &actor, project_id, user_id)
}

#[tauri::command]
pub fn create_project_status(
    state: State<'_, AppState>,
    request: CreateStatusRequest,
) -> AppResult<ProjectStatus> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::create_status(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn update_project_status(
    state: State<'_, AppState>,
    request: UpdateStatusRequest,
) -> AppResult<ProjectStatus> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::update_status(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn reorder_project_statuses(
    state: State<'_, AppState>,
    project_id: Uuid,
    ordered_ids: Vec<Uuid>,
) -> AppResult<Vec<ProjectStatus>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::reorder_statuses(store.as_ref(), &actor, project_id, ordered_ids)
}

#[tauri::command]
pub fn delete_project_status(
    state: State<'_, AppState>,
    status_id: Uuid,
    fallback_status_id: Option<Uuid>,
) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::delete_status(store.as_ref(), &actor, status_id, fallback_status_id)
}

#[tauri::command]
pub fn create_custom_field(
    state: State<'_, AppState>,
    request: CreateCustomFieldRequest,
) -> AppResult<CustomField> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::create_custom_field(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn update_custom_field(
    state: State<'_, AppState>,
    request: UpdateCustomFieldRequest,
) -> AppResult<CustomField> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::update_custom_field(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn delete_custom_field(state: State<'_, AppState>, field_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    project_service::delete_custom_field(store.as_ref(), &actor, field_id)
}
