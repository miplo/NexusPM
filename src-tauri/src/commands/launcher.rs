use crate::domain::error::AppResult;
use crate::realtime::postgres_listener::spawn_postgres_listener;
use crate::repositories::postgres::PgConnectionTestResult;
use crate::security::pg_profiles::{self, PgConnectionProfile, SavePgProfileRequest};
use crate::services::launcher_service::{self, SessionStatus, TestPgConnectionRequest};
use crate::AppState;
use tauri::{AppHandle, State};
use uuid::Uuid;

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

/// Liste les profils de connexion PostgreSQL enregistrés (sans aucun mot de passe).
#[tauri::command]
pub fn list_online_profiles() -> AppResult<Vec<PgConnectionProfile>> {
    pg_profiles::list_profiles()
}

/// Crée ou met à jour un profil PostgreSQL (mot de passe stocké dans Windows Credential Manager).
#[tauri::command]
pub fn save_online_profile(request: SavePgProfileRequest) -> AppResult<PgConnectionProfile> {
    pg_profiles::save_profile(request)
}

/// Supprime un profil PostgreSQL et son secret associé dans Windows Credential Manager.
#[tauri::command]
pub fn delete_online_profile(profile_id: Uuid) -> AppResult<()> {
    pg_profiles::delete_profile(profile_id)
}

/// Teste la connectivité réseau + TLS + authentification d'un serveur PostgreSQL.
#[tauri::command]
pub fn test_online_connection(
    request: TestPgConnectionRequest,
) -> AppResult<PgConnectionTestResult> {
    launcher_service::test_online_connection(request)
}

/// Connecte l'espace en Mode Online PostgreSQL et démarre le listener temps réel LISTEN/NOTIFY.
#[tauri::command]
pub fn connect_online_mode(
    app_handle: AppHandle,
    state: State<'_, AppState>,
    profile_id: Uuid,
) -> AppResult<SessionStatus> {
    let (store, profile, password) = launcher_service::open_online_store(profile_id)?;
    state.set_store(store)?;
    let handle = spawn_postgres_listener(app_handle, profile, password);
    state.set_realtime_handle(handle)?;
    state.build_session_status()
}

/// Ferme l'espace de stockage courant et revient au Launcher (choix Local / Online).
#[tauri::command]
pub fn disconnect_workspace(state: State<'_, AppState>) -> AppResult<SessionStatus> {
    state.disconnect()?;
    state.build_session_status()
}
