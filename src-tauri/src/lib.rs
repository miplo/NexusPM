pub mod commands;
pub mod domain;
pub mod migrations;
pub mod realtime;
pub mod repositories;
pub mod security;
pub mod services;

use realtime::event_bus::EventBus;
use std::sync::Arc;

/// État applicatif partagé injecté dans les commandes Tauri IPC.
pub struct AppState {
    pub event_bus: Arc<EventBus>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            event_bus: Arc::new(EventBus::new(128)),
        }
    }
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::system::get_app_info,
            commands::system::health_check,
        ])
        .run(tauri::generate_context!())
        .expect("Erreur critique lors du démarrage de NexusPM");
}
