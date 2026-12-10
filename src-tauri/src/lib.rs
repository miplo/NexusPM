pub mod commands;
pub mod domain;
pub mod migrations;
pub mod realtime;
pub mod repositories;
pub mod security;
pub mod services;

use domain::error::{AppError, AppResult};
use domain::rbac::GlobalRole;
use domain::user::UserProfile;
use realtime::event_bus::EventBus;
use repositories::datastore::DataStore;
use services::launcher_service::{self, SessionStatus};
use std::sync::{Arc, Mutex};

struct SessionContext {
    store: Option<Arc<dyn DataStore>>,
    current_user: Option<UserProfile>,
    realtime_handle: Option<tauri::async_runtime::JoinHandle<()>>,
}

/// État applicatif partagé injecté dans les commandes Tauri IPC.
pub struct AppState {
    pub event_bus: Arc<EventBus>,
    session: Mutex<SessionContext>,
}

impl AppState {
    pub fn new() -> Self {
        Self {
            event_bus: Arc::new(EventBus::new(128)),
            session: Mutex::new(SessionContext {
                store: None,
                current_user: None,
                realtime_handle: None,
            }),
        }
    }

    pub fn set_store(&self, store: Arc<dyn DataStore>) -> AppResult<()> {
        let mut guard = self
            .session
            .lock()
            .map_err(|_| AppError::Internal("Verrou de session indisponible.".into()))?;
        if let Some(handle) = guard.realtime_handle.take() {
            handle.abort();
        }
        guard.store = Some(store);
        guard.current_user = None;
        Ok(())
    }

    pub fn set_realtime_handle(
        &self,
        handle: tauri::async_runtime::JoinHandle<()>,
    ) -> AppResult<()> {
        let mut guard = self
            .session
            .lock()
            .map_err(|_| AppError::Internal("Verrou de session indisponible.".into()))?;
        if let Some(prev) = guard.realtime_handle.replace(handle) {
            prev.abort();
        }
        Ok(())
    }

    pub fn set_current_user(&self, user: Option<UserProfile>) -> AppResult<()> {
        let mut guard = self
            .session
            .lock()
            .map_err(|_| AppError::Internal("Verrou de session indisponible.".into()))?;
        guard.current_user = user;
        Ok(())
    }

    pub fn disconnect(&self) -> AppResult<()> {
        let mut guard = self
            .session
            .lock()
            .map_err(|_| AppError::Internal("Verrou de session indisponible.".into()))?;
        if let Some(handle) = guard.realtime_handle.take() {
            handle.abort();
        }
        guard.store = None;
        guard.current_user = None;
        Ok(())
    }

    pub fn require_store(&self) -> AppResult<Arc<dyn DataStore>> {
        let guard = self
            .session
            .lock()
            .map_err(|_| AppError::Internal("Verrou de session indisponible.".into()))?;
        guard.store.clone().ok_or_else(|| {
            AppError::Unauthorized("Aucun espace de stockage (Local ou Online) n'est connecté.".into())
        })
    }

    pub fn require_user(&self) -> AppResult<UserProfile> {
        let guard = self
            .session
            .lock()
            .map_err(|_| AppError::Internal("Verrou de session indisponible.".into()))?;
        guard
            .current_user
            .clone()
            .ok_or_else(|| AppError::Unauthorized("Authentification requise.".into()))
    }

    pub fn require_global_admin(&self) -> AppResult<UserProfile> {
        let user = self.require_user()?;
        if user.global_role != GlobalRole::Admin {
            return Err(AppError::Forbidden(
                "Action réservée aux administrateurs globaux.".into(),
            ));
        }
        Ok(user)
    }

    pub fn build_session_status(&self) -> AppResult<SessionStatus> {
        let default_path = launcher_service::default_local_vault_path()?;
        let local_vault_exists = default_path.exists();
        let default_vault_path = default_path.display().to_string();

        let (store, current_user) = {
            let guard = self
                .session
                .lock()
                .map_err(|_| AppError::Internal("Verrou de session indisponible.".into()))?;
            (guard.store.clone(), guard.current_user.clone())
        };

        if let Some(store) = store {
            let needs_initial_setup = store.count_users()? == 0;
            Ok(SessionStatus {
                connected: true,
                mode: Some(store.mode()),
                storage_label: Some(store.storage_label()),
                needs_initial_setup,
                current_user,
                default_vault_path,
                local_vault_exists,
            })
        } else {
            Ok(SessionStatus {
                connected: false,
                mode: None,
                storage_label: None,
                needs_initial_setup: false,
                current_user: None,
                default_vault_path,
                local_vault_exists,
            })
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
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState::new())
        .invoke_handler(tauri::generate_handler![
            commands::system::get_app_info,
            commands::system::health_check,
            commands::launcher::get_session_status,
            commands::launcher::connect_local_mode,
            commands::launcher::list_online_profiles,
            commands::launcher::save_online_profile,
            commands::launcher::delete_online_profile,
            commands::launcher::test_online_connection,
            commands::launcher::connect_online_mode,
            commands::launcher::disconnect_workspace,
            commands::launcher::migrate_local_to_postgres,
            commands::launcher::backup_local_vault_for_update,
            commands::launcher::restart_application,
            commands::auth::setup_first_admin,
            commands::auth::login,
            commands::auth::logout,
            commands::admin::admin_list_users,
            commands::admin::list_directory_users,
            commands::admin::admin_create_user,
            commands::admin::admin_update_user,
            commands::admin::admin_reset_password,
            commands::spaces::get_workspace_tree,
            commands::spaces::create_space,
            commands::spaces::update_space,
            commands::spaces::delete_space,
            commands::spaces::list_space_members,
            commands::spaces::upsert_space_member,
            commands::spaces::remove_space_member,
            commands::spaces::create_folder,
            commands::spaces::update_folder,
            commands::spaces::delete_folder,
            commands::projects::get_project_details,
            commands::projects::list_templates,
            commands::projects::create_project,
            commands::projects::update_project,
            commands::projects::delete_project,
            commands::projects::clone_template,
            commands::projects::upsert_project_member,
            commands::projects::remove_project_member,
            commands::projects::create_project_status,
            commands::projects::update_project_status,
            commands::projects::reorder_project_statuses,
            commands::projects::delete_project_status,
            commands::projects::create_custom_field,
            commands::projects::update_custom_field,
            commands::projects::delete_custom_field,
            commands::tasks::list_project_tasks,
            commands::tasks::list_project_all_tasks,
            commands::tasks::reparent_task,
            commands::tasks::get_task_detail,
            commands::tasks::create_task,
            commands::tasks::update_task,
            commands::tasks::move_task,
            commands::tasks::delete_task,
            commands::tasks::add_checklist_item,
            commands::tasks::toggle_checklist_item,
            commands::tasks::delete_checklist_item,
            commands::tasks::list_space_tags,
            commands::tasks::create_tag,
            commands::tasks::attach_tag,
            commands::tasks::detach_tag,
            commands::tasks::set_custom_field_value,
            commands::tasks::add_comment,
            commands::tasks::delete_comment,
            commands::tasks::add_attachment,
            commands::tasks::read_attachment,
            commands::tasks::delete_attachment,
            commands::tasks::start_timer,
            commands::tasks::stop_timer,
            commands::tasks::add_manual_time,
            commands::tasks::update_time_entry,
            commands::tasks::list_project_time_entries,
            commands::tasks::delete_time_entry,
            commands::tasks::list_saved_views,
            commands::tasks::create_saved_view,
            commands::tasks::delete_saved_view,
            commands::tasks::global_search,
            commands::tasks::list_project_dependencies,
            commands::tasks::add_task_dependency,
            commands::tasks::delete_task_dependency,
            commands::audit_export::list_audit_logs,
            commands::audit_export::export_project_json,
            commands::audit_export::import_project_json,
            commands::audit_export::import_tasks_batch,
            commands::audit_export::save_export_file,
            commands::audit_export::reveal_exported_file,
            commands::collaboration::list_chat_channels,
            commands::collaboration::create_chat_channel,
            commands::collaboration::delete_chat_channel,
            commands::collaboration::list_chat_messages,
            commands::collaboration::send_chat_message,
            commands::collaboration::read_chat_attachment,
            commands::collaboration::delete_chat_message,
            commands::collaboration::list_notifications,
            commands::collaboration::mark_notification_read,
            commands::collaboration::mark_all_notifications_read,
            commands::collaboration::get_notification_preferences,
            commands::collaboration::update_notification_preferences,
            commands::collaboration::check_due_reminders,
            commands::ai::get_ai_config,
            commands::ai::save_ai_config,
            commands::ai::delete_ai_api_key,
            commands::ai::test_ai_connection,
            commands::ai::generate_ai_action_plan,
            commands::ai::execute_ai_action_plan,
        ])
        .run(tauri::generate_context!())
        .expect("Erreur critique lors du démarrage de NexusPM");
}
