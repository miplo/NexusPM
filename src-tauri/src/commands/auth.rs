use crate::domain::error::AppResult;
use crate::services::auth_service::{self, LoginRequest, SetupFirstAdminRequest};
use crate::services::launcher_service::SessionStatus;
use crate::AppState;
use tauri::State;

/// Crée le premier compte Administrateur global lors du premier lancement d'une base vierge.
#[tauri::command]
pub fn setup_first_admin(
    state: State<'_, AppState>,
    request: SetupFirstAdminRequest,
) -> AppResult<SessionStatus> {
    let store = state.require_store()?;
    let user = auth_service::setup_first_admin(store.as_ref(), request)?;
    state.set_current_user(Some(user))?;
    state.build_session_status()
}

/// Authentifie un utilisateur existant par email et mot de passe Argon2id.
#[tauri::command]
pub fn login(state: State<'_, AppState>, request: LoginRequest) -> AppResult<SessionStatus> {
    let store = state.require_store()?;
    let user = auth_service::login(store.as_ref(), request)?;
    state.set_current_user(Some(user))?;
    state.build_session_status()
}

/// Déconnecte l'utilisateur courant tout en conservant la connexion au coffre/BDD active.
#[tauri::command]
pub fn logout(state: State<'_, AppState>) -> AppResult<SessionStatus> {
    if let (Ok(store), Ok(user)) = (state.require_store(), state.require_user()) {
        let _ = store.record_audit_log(
            Some(user.id),
            "auth.logout",
            "user",
            &user.id.to_string(),
            None,
            None,
        );
    }
    state.set_current_user(None)?;
    state.build_session_status()
}
