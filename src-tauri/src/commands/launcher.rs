use crate::domain::error::AppResult;
use crate::services::launcher_service::{self, SessionStatus};
use crate::AppState;
use tauri::State;

/// Retourne l'état courant du Launcher / de la session active.
#[tauri::command]
pub fn get_session_status(state: State<'_, AppState>) -> AppResult<SessionStatus> {
    state.build_session_status()
}

/// Ouvre (ou initialise) la base SQLite locale chiffrée AES-256-GCM.
#[tauri::command]
pub fn connect_local_mode(
    state: State<'_, AppState>,
    custom_path: Option<String>,
) -> AppResult<SessionStatus> {
    let store = launcher_service::open_local_store(custom_path)?;
    state.set_store(store)?;
    state.build_session_status()
}

/// Ferme l'espace de stockage courant et revient au Launcher (choix Local / Online).
#[tauri::command]
pub fn disconnect_workspace(state: State<'_, AppState>) -> AppResult<SessionStatus> {
    state.disconnect()?;
    state.build_session_status()
}
