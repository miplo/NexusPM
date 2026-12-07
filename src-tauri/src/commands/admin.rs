use crate::domain::error::AppResult;
use crate::domain::user::UserProfile;
use crate::services::admin_service::{
    self, AdminCreateUserRequest, AdminResetPasswordRequest, AdminUpdateUserRequest,
};
use crate::AppState;
use tauri::State;

#[tauri::command]
pub fn admin_list_users(state: State<'_, AppState>) -> AppResult<Vec<UserProfile>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    admin_service::list_users(store.as_ref(), &actor)
}

#[tauri::command]
pub fn list_directory_users(state: State<'_, AppState>) -> AppResult<Vec<UserProfile>> {
    let store = state.require_store()?;
    let _ = state.require_user()?;
    admin_service::list_active_directory(store.as_ref())
}

#[tauri::command]
pub fn admin_create_user(
    state: State<'_, AppState>,
    request: AdminCreateUserRequest,
) -> AppResult<UserProfile> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    admin_service::create_user(store.as_ref(), &actor, request)
}

#[tauri::command]
pub fn admin_update_user(
    state: State<'_, AppState>,
    request: AdminUpdateUserRequest,
) -> AppResult<UserProfile> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    let updated = admin_service::update_user(store.as_ref(), &actor, request)?;
    if updated.id == actor.id {
        state.set_current_user(Some(updated.clone()))?;
    }
    Ok(updated)
}

#[tauri::command]
pub fn admin_reset_password(
    state: State<'_, AppState>,
    request: AdminResetPasswordRequest,
) -> AppResult<()> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    admin_service::reset_password(store.as_ref(), &actor, request)
}
