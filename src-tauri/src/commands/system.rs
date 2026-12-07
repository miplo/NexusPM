use crate::domain::error::AppResult;
use crate::services::system_service::{self, AppInfo, HealthStatus};

/// Retourne les métadonnées applicatives de NexusPM (version, plateforme, modes supportés).
#[tauri::command]
pub fn get_app_info() -> AppResult<AppInfo> {
    Ok(system_service::build_app_info())
}

/// Vérifie la santé du pont IPC et du noyau Rust.
#[tauri::command]
pub fn health_check() -> AppResult<HealthStatus> {
    Ok(system_service::build_health_status())
}
