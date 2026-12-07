use crate::domain::error::AppResult;
use crate::domain::project::SpaceTreeNode;
use crate::domain::space::{Folder, Space, SpaceMember};
use crate::services::space_service::{
    self, CreateFolderRequest, CreateSpaceRequest, SetSpaceMemberRequest, UpdateFolderRequest,
    UpdateSpaceRequest,
};
use crate::AppState;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub fn get_workspace_tree(
    state: State<'_, AppState>,
    include_templates: Option<bool>,
) -> AppResult<Vec<SpaceTreeNode>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::get_workspace_tree(store.as_ref(), &actor, include_templates.unwrap_or(true))
}

#[tauri::command]
pub fn create_space(state: State<'_, AppState>, request: CreateSpaceRequest) -> AppResult<Space> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::create_space(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn update_space(state: State<'_, AppState>, request: UpdateSpaceRequest) -> AppResult<Space> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::update_space(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn delete_space(state: State<'_, AppState>, space_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::delete_space(store.as_ref(), &actor, space_id)
}

#[tauri::command]
pub fn list_space_members(
    state: State<'_, AppState>,
    space_id: Uuid,
) -> AppResult<Vec<SpaceMember>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::list_space_members(store.as_ref(), &actor, space_id)
}

#[tauri::command]
pub fn upsert_space_member(
    state: State<'_, AppState>,
    request: SetSpaceMemberRequest,
) -> AppResult<Vec<SpaceMember>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::upsert_space_member(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn remove_space_member(
    state: State<'_, AppState>,
    space_id: Uuid,
    user_id: Uuid,
) -> AppResult<Vec<SpaceMember>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::remove_space_member(store.as_ref(), &actor, space_id, user_id)
}

#[tauri::command]
pub fn create_folder(
    state: State<'_, AppState>,
    request: CreateFolderRequest,
) -> AppResult<Folder> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::create_folder(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn update_folder(
    state: State<'_, AppState>,
    request: UpdateFolderRequest,
) -> AppResult<Folder> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::update_folder(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn delete_folder(state: State<'_, AppState>, folder_id: Uuid) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    space_service::delete_folder(store.as_ref(), &actor, folder_id)
}
