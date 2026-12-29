mod ai;
mod collaboration;
mod projects;
mod spaces;
mod tasks;
mod users;

use crate::domain::ai::{AiActionPlan, AiExecutionReport};
use crate::domain::audit::{AuditLogEntry, AuditLogFilter};
use crate::domain::collaboration::{
    ChatChannel, ChatMessage, CreateChannelInput, CreateChatMessageInput, CreateNotificationInput,
    NotificationItem, NotificationPreferences,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::mode::StorageMode;
use crate::domain::project::{
    CloneTemplateInput, CreateCustomFieldInput, CreateProjectInput, CreateStatusInput, CustomField,
    Project, ProjectMember, ProjectStatus, UpdateCustomFieldInput, UpdateProjectInput,
    UpdateStatusInput,
};
use crate::domain::rbac::{GlobalRole, ScopeRole};
use crate::domain::space::{
    CreateFolderInput, CreateSpaceInput, Folder, Space, SpaceMember, UpdateFolderInput,
    UpdateSpaceInput,
};
use crate::domain::task::{
    Attachment, AttachmentPayload, ChecklistItem, Comment, CreateSavedViewInput, CreateTaskInput,
    GlobalSearchHit, ProjectTimeEntry, SavedView, Tag, TaskDependency, TaskDetail, TaskSummary,
    TimeEntry, UpdateTaskInput,
};
use crate::domain::user::{CreateUserInput, UpdateUserInput, UserProfile, UserRecord};
use crate::migrations::run_postgres_migrations;
use crate::repositories::datastore::DataStore;
use crate::security::pg_profiles::{plaintext_fallback_allowed, PgConnectionProfile, PgSslMode};
use chrono::{DateTime, Utc};
use native_tls::TlsConnector;
use postgres::{Client, Config, NoTls};
use postgres_native_tls::MakeTlsConnector;
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use uuid::Uuid;

pub const PG_NOTIFY_CHANNEL: &str = "nexuspm_events";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PgConnectionTestResult {
    pub ok: bool,
    pub server_version: String,
    pub latency_ms: u64,
    pub tls_used: bool,
}

pub fn build_pg_config(profile: &PgConnectionProfile, password: &str) -> Config {
    let mut cfg = Config::new();
    cfg.host(&profile.host)
        .port(profile.port)
        .dbname(&profile.database)
        .user(&profile.username)
        .password(password)
        .connect_timeout(Duration::from_secs(10));
    cfg
}

pub fn connect_sync_client(
    profile: &PgConnectionProfile,
    password: &str,
) -> AppResult<(Client, bool)> {
    let cfg = build_pg_config(profile, password);
    match profile.ssl_mode {
        PgSslMode::Disable => {
            let client = cfg.connect(NoTls).map_err(|e| {
                AppError::Storage(format!("Connexion PostgreSQL (sans TLS) échouée : {e}"))
            })?;
            Ok((client, false))
        }
        PgSslMode::Require => {
            let tls = TlsConnector::builder().build().map_err(|e| {
                AppError::Internal(format!("Initialisation TLS Windows Schannel échouée : {e}"))
            })?;
            let connector = MakeTlsConnector::new(tls);
            let client = cfg.connect(connector).map_err(|e| {
                AppError::Storage(format!("Connexion PostgreSQL TLS échouée : {e}"))
            })?;
            Ok((client, true))
        }
        PgSslMode::Prefer => {
            let tls = TlsConnector::builder().build().map_err(|e| {
                AppError::Internal(format!("Initialisation TLS Windows Schannel échouée : {e}"))
            })?;
            match cfg.connect(MakeTlsConnector::new(tls)) {
                Ok(client) => return Ok((client, true)),
                Err(e) if !plaintext_fallback_allowed(&profile.host) => {
                    return Err(AppError::Storage(format!(
                        "Connexion PostgreSQL TLS échouée : {e}. Le repli sans chiffrement est réservé à la machine locale."
                    )));
                }
                Err(_) => {}
            }
            let client = cfg.connect(NoTls).map_err(|e| {
                AppError::Storage(format!("Connexion PostgreSQL échouée : {e}"))
            })?;
            Ok((client, false))
        }
    }
}

pub fn test_connection(
    profile: &PgConnectionProfile,
    password: &str,
) -> AppResult<PgConnectionTestResult> {
    let start = Instant::now();
    let (mut client, tls_used) = connect_sync_client(profile, password)?;
    let row = client
        .query_one("SELECT version()", &[])
        .map_err(|e| AppError::Storage(format!("Requête de test PostgreSQL échouée : {e}")))?;
    let server_version: String = row.get(0);
    let latency_ms = start.elapsed().as_millis() as u64;
    Ok(PgConnectionTestResult {
        ok: true,
        server_version,
        latency_ms,
        tls_used,
    })
}

/// Adaptateur Online PostgreSQL + TLS natif + push temps réel `pg_notify`.
pub struct PostgresStore {
    client: Mutex<Client>,
    label: String,
}

impl PostgresStore {
    pub fn connect(profile: &PgConnectionProfile, password: &str) -> AppResult<Self> {
        let (mut client, tls_used) = connect_sync_client(profile, password)?;
        run_postgres_migrations(&mut client)?;
        let tls_badge = if tls_used { "TLS" } else { "local" };
        let label = format!(
            "{} ({}:{}/{} · {})",
            profile.name, profile.host, profile.port, profile.database, tls_badge
        );
        Ok(Self {
            client: Mutex::new(client),
            label,
        })
    }

    pub(super) fn lock_client(&self) -> AppResult<std::sync::MutexGuard<'_, Client>> {
        self.client
            .lock()
            .map_err(|_| AppError::Internal("Verrou client PostgreSQL indisponible.".into()))
    }

    /// Diffuse un événement JSON sur le canal PostgreSQL `LISTEN / NOTIFY`.
    pub(super) fn emit_pg_notify(client: &mut Client, payload_json: &str) {
        let _ = client.execute(
            "SELECT pg_notify($1, $2)",
            &[&PG_NOTIFY_CHANNEL, &payload_json],
        );
    }
}

pub(super) fn parse_global_role(raw: &str) -> AppResult<GlobalRole> {
    match raw {
        "ADMIN" => Ok(GlobalRole::Admin),
        "MEMBER" => Ok(GlobalRole::Member),
        other => Err(AppError::Storage(format!("Rôle global inconnu : {other}"))),
    }
}

pub(super) fn global_role_str(role: GlobalRole) -> &'static str {
    match role {
        GlobalRole::Admin => "ADMIN",
        GlobalRole::Member => "MEMBER",
    }
}

pub(super) fn parse_scope_role(raw: &str) -> AppResult<ScopeRole> {
    match raw {
        "ADMIN" => Ok(ScopeRole::Admin),
        "CONTRIBUTOR" => Ok(ScopeRole::Contributor),
        "READER" => Ok(ScopeRole::Reader),
        other => Err(AppError::Storage(format!("Rôle de périmètre inconnu : {other}"))),
    }
}

pub(super) fn scope_role_str(role: ScopeRole) -> &'static str {
    match role {
        ScopeRole::Admin => "ADMIN",
        ScopeRole::Contributor => "CONTRIBUTOR",
        ScopeRole::Reader => "READER",
    }
}

pub(super) fn parse_uuid(raw: &str) -> AppResult<Uuid> {
    Uuid::parse_str(raw).map_err(|e| AppError::Storage(format!("UUID invalide ({raw}) : {e}")))
}

pub(super) fn parse_dt(raw: &str) -> AppResult<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|e| AppError::Storage(format!("Horodatage ISO invalide ({raw}) : {e}")))
}

impl DataStore for PostgresStore {
    fn mode(&self) -> StorageMode {
        StorageMode::OnlinePostgres
    }

    fn storage_label(&self) -> String {
        self.label.clone()
    }

    fn ping(&self) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let row = client
            .query_one("SELECT 1::BIGINT", &[])
            .map_err(|e| AppError::Storage(format!("Ping PostgreSQL échoué : {e}")))?;
        let one: i64 = row.get(0);
        if one == 1 {
            Ok(())
        } else {
            Err(AppError::Storage("Réponse ping PostgreSQL inattendue.".into()))
        }
    }

    fn count_users(&self) -> AppResult<i64> {
        self.pg_users_count()
    }
    fn count_active_admins(&self) -> AppResult<i64> {
        self.pg_users_count_active_admins()
    }
    fn list_users(&self) -> AppResult<Vec<UserProfile>> {
        self.pg_users_list()
    }
    fn create_user(&self, input: CreateUserInput) -> AppResult<UserProfile> {
        self.pg_users_create(input)
    }
    fn update_user(&self, user_id: Uuid, input: UpdateUserInput) -> AppResult<UserProfile> {
        self.pg_users_update(user_id, input)
    }
    fn update_user_password(&self, user_id: Uuid, password_hash: String) -> AppResult<()> {
        self.pg_users_update_password(user_id, password_hash)
    }
    fn find_user_by_email(&self, email: &str) -> AppResult<Option<UserRecord>> {
        self.pg_users_find_by_email(email)
    }
    fn find_user_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>> {
        self.pg_users_find_by_id(id)
    }
    fn update_last_login(&self, user_id: Uuid) -> AppResult<()> {
        self.pg_users_update_last_login(user_id)
    }

    fn get_space_role(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        self.pg_spaces_get_role(space_id, user_id, global_role)
    }
    fn list_spaces_for_user(&self, user_id: Uuid, global_role: GlobalRole) -> AppResult<Vec<Space>> {
        self.pg_spaces_list_for_user(user_id, global_role)
    }
    fn get_space(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Space>> {
        self.pg_spaces_get(space_id, user_id, global_role)
    }
    fn create_space(&self, input: CreateSpaceInput) -> AppResult<Space> {
        self.pg_spaces_create(input)
    }
    fn update_space(&self, space_id: Uuid, input: UpdateSpaceInput) -> AppResult<Space> {
        self.pg_spaces_update(space_id, input)
    }
    fn delete_space(&self, space_id: Uuid) -> AppResult<()> {
        self.pg_spaces_delete(space_id)
    }
    fn list_space_members(&self, space_id: Uuid) -> AppResult<Vec<SpaceMember>> {
        self.pg_spaces_list_members(space_id)
    }
    fn upsert_space_member(&self, space_id: Uuid, user_id: Uuid, role: ScopeRole) -> AppResult<()> {
        self.pg_spaces_upsert_member(space_id, user_id, role)
    }
    fn remove_space_member(&self, space_id: Uuid, user_id: Uuid) -> AppResult<()> {
        self.pg_spaces_remove_member(space_id, user_id)
    }
    fn list_folders(&self, space_id: Uuid) -> AppResult<Vec<Folder>> {
        self.pg_folders_list(space_id)
    }
    fn get_folder(&self, folder_id: Uuid) -> AppResult<Option<Folder>> {
        self.pg_folders_get(folder_id)
    }
    fn create_folder(&self, input: CreateFolderInput) -> AppResult<Folder> {
        self.pg_folders_create(input)
    }
    fn update_folder(&self, folder_id: Uuid, input: UpdateFolderInput) -> AppResult<Folder> {
        self.pg_folders_update(folder_id, input)
    }
    fn delete_folder(&self, folder_id: Uuid) -> AppResult<()> {
        self.pg_folders_delete(folder_id)
    }

    fn get_effective_project_role(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        self.pg_projects_get_effective_role(project_id, user_id, global_role)
    }
    fn list_projects_for_user(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
        include_templates: bool,
    ) -> AppResult<Vec<Project>> {
        self.pg_projects_list_for_user(space_id, user_id, global_role, include_templates)
    }
    fn list_templates_for_user(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Vec<Project>> {
        self.pg_projects_list_templates(user_id, global_role)
    }
    fn get_project(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Project>> {
        self.pg_projects_get(project_id, user_id, global_role)
    }
    fn create_project(&self, input: CreateProjectInput) -> AppResult<Project> {
        self.pg_projects_create(input)
    }
    fn update_project(&self, project_id: Uuid, input: UpdateProjectInput) -> AppResult<Project> {
        self.pg_projects_update(project_id, input)
    }
    fn delete_project(&self, project_id: Uuid) -> AppResult<()> {
        self.pg_projects_delete(project_id)
    }
    fn clone_project_from_template(&self, input: CloneTemplateInput) -> AppResult<Project> {
        self.pg_projects_clone_from_template(input)
    }
    fn list_project_members(&self, project_id: Uuid) -> AppResult<Vec<ProjectMember>> {
        self.pg_projects_list_members(project_id)
    }
    fn upsert_project_member(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        role: ScopeRole,
    ) -> AppResult<()> {
        self.pg_projects_upsert_member(project_id, user_id, role)
    }
    fn remove_project_member(&self, project_id: Uuid, user_id: Uuid) -> AppResult<()> {
        self.pg_projects_remove_member(project_id, user_id)
    }
    fn list_project_statuses(&self, project_id: Uuid) -> AppResult<Vec<ProjectStatus>> {
        self.pg_statuses_list(project_id)
    }
    fn get_project_status(&self, status_id: Uuid) -> AppResult<Option<ProjectStatus>> {
        self.pg_statuses_get(status_id)
    }
    fn create_project_status(&self, input: CreateStatusInput) -> AppResult<ProjectStatus> {
        self.pg_statuses_create(input)
    }
    fn update_project_status(
        &self,
        status_id: Uuid,
        input: UpdateStatusInput,
    ) -> AppResult<ProjectStatus> {
        self.pg_statuses_update(status_id, input)
    }
    fn reorder_project_statuses(
        &self,
        project_id: Uuid,
        ordered_ids: &[Uuid],
    ) -> AppResult<Vec<ProjectStatus>> {
        self.pg_statuses_reorder(project_id, ordered_ids)
    }
    fn delete_project_status(
        &self,
        status_id: Uuid,
        fallback_status_id: Option<Uuid>,
    ) -> AppResult<()> {
        self.pg_statuses_delete(status_id, fallback_status_id)
    }
    fn list_custom_fields(&self, project_id: Uuid) -> AppResult<Vec<CustomField>> {
        self.pg_custom_fields_list(project_id)
    }
    fn get_custom_field(&self, field_id: Uuid) -> AppResult<Option<CustomField>> {
        self.pg_custom_fields_get(field_id)
    }
    fn create_custom_field(&self, input: CreateCustomFieldInput) -> AppResult<CustomField> {
        self.pg_custom_fields_create(input)
    }
    fn update_custom_field(
        &self,
        field_id: Uuid,
        input: UpdateCustomFieldInput,
    ) -> AppResult<CustomField> {
        self.pg_custom_fields_update(field_id, input)
    }
    fn delete_custom_field(&self, field_id: Uuid) -> AppResult<()> {
        self.pg_custom_fields_delete(field_id)
    }

    fn get_task_project_id(&self, task_id: Uuid) -> AppResult<Option<Uuid>> {
        self.pg_tasks_get_project_id(task_id)
    }
    fn list_project_tasks(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>> {
        self.pg_tasks_list_by_project(project_id, false)
    }
    fn list_project_all_tasks(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>> {
        self.pg_tasks_list_by_project(project_id, true)
    }
    fn get_task_detail(&self, task_id: Uuid) -> AppResult<Option<TaskDetail>> {
        self.pg_tasks_get_detail(task_id)
    }
    fn create_task(&self, input: CreateTaskInput) -> AppResult<TaskSummary> {
        self.pg_tasks_create(input)
    }
    fn update_task(&self, task_id: Uuid, input: UpdateTaskInput) -> AppResult<TaskSummary> {
        self.pg_tasks_update(task_id, input)
    }
    fn move_task(&self, task_id: Uuid, status_id: Uuid, position: i64) -> AppResult<TaskSummary> {
        self.pg_tasks_move(task_id, status_id, position)
    }
    fn reparent_task(&self, task_id: Uuid, new_parent_id: Option<Uuid>) -> AppResult<TaskSummary> {
        self.pg_tasks_reparent(task_id, new_parent_id)
    }
    fn delete_task(&self, task_id: Uuid) -> AppResult<()> {
        self.pg_tasks_delete(task_id)
    }
    fn add_checklist_item(&self, task_id: Uuid, title: &str) -> AppResult<ChecklistItem> {
        self.pg_checklist_add(task_id, title)
    }
    fn toggle_checklist_item(&self, item_id: Uuid, is_done: bool) -> AppResult<ChecklistItem> {
        self.pg_checklist_toggle(item_id, is_done)
    }
    fn delete_checklist_item(&self, item_id: Uuid) -> AppResult<()> {
        self.pg_checklist_delete(item_id)
    }
    fn get_checklist_task_id(&self, item_id: Uuid) -> AppResult<Option<Uuid>> {
        self.pg_checklist_task_id(item_id)
    }
    fn list_space_tags(&self, space_id: Uuid) -> AppResult<Vec<Tag>> {
        self.pg_tags_list_space(space_id)
    }
    fn create_tag(&self, space_id: Uuid, name: &str, color: &str) -> AppResult<Tag> {
        self.pg_tags_create(space_id, name, color)
    }
    fn attach_tag(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        self.pg_tags_attach(task_id, tag_id)
    }
    fn detach_tag(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        self.pg_tags_detach(task_id, tag_id)
    }
    fn set_custom_field_value(
        &self,
        task_id: Uuid,
        custom_field_id: Uuid,
        value: Option<serde_json::Value>,
    ) -> AppResult<()> {
        self.pg_custom_field_value_set(task_id, custom_field_id, value)
    }
    fn add_comment(
        &self,
        task_id: Uuid,
        author_id: Uuid,
        body_md: &str,
        mentions: &[String],
    ) -> AppResult<Comment> {
        self.pg_comments_add(task_id, author_id, body_md, mentions)
    }
    fn delete_comment(&self, comment_id: Uuid) -> AppResult<()> {
        self.pg_comments_delete(comment_id)
    }
    fn get_comment_meta(&self, comment_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.pg_comments_meta(comment_id)
    }
    fn add_attachment(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<Attachment> {
        self.pg_attachments_add(task_id, uploader_id, file_name, mime_type, raw_bytes)
    }
    fn add_attachment_verified(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<(Attachment, i64)> {
        self.pg_attachments_add_verified(task_id, uploader_id, file_name, mime_type, raw_bytes)
    }
    fn read_attachment(&self, attachment_id: Uuid) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        self.pg_attachments_read(attachment_id)
    }
    fn delete_attachment(&self, attachment_id: Uuid) -> AppResult<()> {
        self.pg_attachments_delete(attachment_id)
    }
    fn get_attachment_task_id(&self, attachment_id: Uuid) -> AppResult<Option<Uuid>> {
        self.pg_attachments_task_id(attachment_id)
    }
    fn start_timer(&self, task_id: Uuid, user_id: Uuid, note: &str) -> AppResult<TimeEntry> {
        self.pg_time_start(task_id, user_id, note)
    }
    fn stop_timer(&self, task_id: Uuid, user_id: Uuid) -> AppResult<Option<TimeEntry>> {
        self.pg_time_stop(task_id, user_id)
    }
    fn add_manual_time(
        &self,
        task_id: Uuid,
        user_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        self.pg_time_add_manual(task_id, user_id, duration_seconds, note)
    }
    fn update_time_entry(
        &self,
        entry_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        self.pg_time_update(entry_id, duration_seconds, note)
    }
    fn delete_time_entry(&self, entry_id: Uuid) -> AppResult<()> {
        self.pg_time_delete(entry_id)
    }
    fn get_time_entry_meta(&self, entry_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.pg_time_meta(entry_id)
    }
    fn list_project_time_entries(&self, project_id: Uuid) -> AppResult<Vec<ProjectTimeEntry>> {
        self.pg_time_list_project(project_id)
    }
    fn list_saved_views(&self, project_id: Uuid, user_id: Uuid) -> AppResult<Vec<SavedView>> {
        self.pg_saved_views_list(project_id, user_id)
    }
    fn create_saved_view(&self, input: CreateSavedViewInput) -> AppResult<SavedView> {
        self.pg_saved_views_create(input)
    }
    fn delete_saved_view(&self, view_id: Uuid) -> AppResult<()> {
        self.pg_saved_views_delete(view_id)
    }
    fn get_saved_view_meta(&self, view_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.pg_saved_views_meta(view_id)
    }
    fn global_search(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
        query: &str,
        limit: usize,
    ) -> AppResult<Vec<GlobalSearchHit>> {
        self.pg_search_global(user_id, global_role, query, limit)
    }
    fn list_project_dependencies(&self, project_id: Uuid) -> AppResult<Vec<TaskDependency>> {
        self.pg_dependencies_list_project(project_id)
    }
    fn add_task_dependency(
        &self,
        task_id: Uuid,
        depends_on_task_id: Uuid,
        dependency_type: &str,
    ) -> AppResult<TaskDependency> {
        self.pg_dependencies_add(task_id, depends_on_task_id, dependency_type)
    }
    fn delete_task_dependency(&self, dependency_id: Uuid) -> AppResult<()> {
        self.pg_dependencies_delete(dependency_id)
    }
    fn get_dependency_project_id(&self, dependency_id: Uuid) -> AppResult<Option<Uuid>> {
        self.pg_dependencies_project_id(dependency_id)
    }

    fn list_channels(
        &self,
        space_id: Uuid,
        project_id: Option<Uuid>,
    ) -> AppResult<Vec<ChatChannel>> {
        self.pg_collab_list_channels(space_id, project_id)
    }
    fn get_channel(&self, channel_id: Uuid) -> AppResult<Option<ChatChannel>> {
        self.pg_collab_get_channel(channel_id)
    }
    fn create_channel(&self, input: CreateChannelInput) -> AppResult<ChatChannel> {
        self.pg_collab_create_channel(input)
    }
    fn delete_channel(&self, channel_id: Uuid) -> AppResult<()> {
        self.pg_collab_delete_channel(channel_id)
    }
    fn list_chat_messages(
        &self,
        channel_id: Uuid,
        search: Option<&str>,
    ) -> AppResult<Vec<ChatMessage>> {
        self.pg_collab_list_messages(channel_id, search)
    }
    fn add_chat_message(&self, input: CreateChatMessageInput) -> AppResult<ChatMessage> {
        self.pg_collab_add_message(input)
    }
    fn add_chat_message_verified(
        &self,
        input: CreateChatMessageInput,
    ) -> AppResult<(ChatMessage, i64)> {
        self.pg_collab_add_message_verified(input)
    }
    fn read_chat_attachment(
        &self,
        message_id: Uuid,
    ) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        self.pg_collab_read_attachment(message_id)
    }
    fn delete_chat_message(&self, message_id: Uuid) -> AppResult<()> {
        self.pg_collab_delete_message(message_id)
    }
    fn get_chat_message_meta(&self, message_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.pg_collab_message_meta(message_id)
    }
    fn list_notifications(&self, user_id: Uuid, limit: usize) -> AppResult<Vec<NotificationItem>> {
        self.pg_notif_list(user_id, limit)
    }
    fn create_notification(
        &self,
        input: CreateNotificationInput,
    ) -> AppResult<Option<NotificationItem>> {
        self.pg_notif_create(input)
    }
    fn mark_notification_read(&self, user_id: Uuid, notification_id: Uuid) -> AppResult<()> {
        self.pg_notif_mark_read(user_id, notification_id)
    }
    fn mark_all_notifications_read(&self, user_id: Uuid) -> AppResult<()> {
        self.pg_notif_mark_all_read(user_id)
    }
    fn get_notification_preferences(&self, user_id: Uuid) -> AppResult<NotificationPreferences> {
        self.pg_notif_get_prefs(user_id)
    }
    fn save_notification_preferences(
        &self,
        prefs: NotificationPreferences,
    ) -> AppResult<NotificationPreferences> {
        self.pg_notif_save_prefs(prefs)
    }
    fn list_user_due_tasks(&self, user_id: Uuid) -> AppResult<Vec<(Uuid, Uuid, String, String)>> {
        self.pg_notif_list_user_due_tasks(user_id)
    }

    fn list_audit_logs(&self, filter: &AuditLogFilter) -> AppResult<Vec<AuditLogEntry>> {
        self.pg_audit_list(filter)
    }
    fn record_audit_log(
        &self,
        actor_id: Option<Uuid>,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        before_json: Option<&str>,
        after_json: Option<&str>,
    ) -> AppResult<()> {
        self.pg_audit_record(actor_id, action, entity_type, entity_id, before_json, after_json)
    }

    fn execute_ai_action_plan(
        &self,
        space_id: Uuid,
        actor_id: Uuid,
        plan: &AiActionPlan,
    ) -> AppResult<AiExecutionReport> {
        self.pg_execute_ai_plan_tx(space_id, actor_id, plan)
    }
}
