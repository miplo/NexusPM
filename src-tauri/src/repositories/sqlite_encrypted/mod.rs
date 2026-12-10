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
use crate::migrations::run_sqlite_migrations;
use crate::repositories::datastore::DataStore;
use crate::security::crypto::{decrypt_bytes, encrypt_bytes, MasterKey};
use chrono::{DateTime, Utc};
use rusqlite::{Connection, DatabaseName};
use std::fs::{self, File};
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use uuid::Uuid;

/// Adaptateur local hors ligne : SQLite en mémoire persisté de façon atomique
/// dans un coffre binaire chiffré AES-256-GCM (`*.nxdb`).
/// Aucun octet SQLite en clair n'est écrit sur disque.
pub struct SqliteEncryptedStore {
    conn: Mutex<Connection>,
    vault_path: PathBuf,
    master_key: MasterKey,
}

impl SqliteEncryptedStore {
    pub fn open(vault_path: PathBuf, master_key: MasterKey) -> AppResult<Self> {
        if let Some(parent) = vault_path.parent() {
            fs::create_dir_all(parent).map_err(|e| {
                AppError::Storage(format!(
                    "Impossible de créer le dossier du coffre local ({}) : {e}",
                    parent.display()
                ))
            })?;
        }

        let mut conn = Connection::open_in_memory()
            .map_err(|e| AppError::Storage(format!("Ouverture moteur SQLite impossible : {e}")))?;

        let existed = vault_path.exists();
        if existed {
            let encrypted = fs::read(&vault_path).map_err(|e| {
                AppError::Storage(format!(
                    "Lecture du coffre chiffré impossible ({}) : {e}",
                    vault_path.display()
                ))
            })?;
            let plain_db = decrypt_bytes(&master_key, &encrypted)?;
            let len = plain_db.len();
            conn.deserialize_read_exact(DatabaseName::Main, Cursor::new(plain_db), len, false)
                .map_err(|e| {
                    AppError::Storage(format!("Chargement de la base SQLite déchiffrée échoué : {e}"))
                })?;
        }

        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .map_err(|e| AppError::Storage(format!("Activation foreign_keys échouée : {e}")))?;

        let applied = run_sqlite_migrations(&mut conn)?;

        let store = Self {
            conn: Mutex::new(conn),
            vault_path,
            master_key,
        };

        if !existed || applied > 0 {
            let guard = store.lock_conn()?;
            store.persist_locked(&guard)?;
        }

        Ok(store)
    }

    pub fn vault_path(&self) -> &Path {
        &self.vault_path
    }

    pub(super) fn persist_locked(&self, conn: &Connection) -> AppResult<()> {
        let serialized = conn
            .serialize(DatabaseName::Main)
            .map_err(|e| AppError::Storage(format!("Sérialisation SQLite échouée : {e}")))?;
        let encrypted = encrypt_bytes(&self.master_key, &serialized)?;

        let tmp_path = self.vault_path.with_extension("nxdb.tmp");
        {
            let mut file = File::create(&tmp_path).map_err(|e| {
                AppError::Storage(format!("Création fichier temporaire coffre échouée : {e}"))
            })?;
            file.write_all(&encrypted).map_err(|e| {
                AppError::Storage(format!("Écriture du coffre chiffré échouée : {e}"))
            })?;
            file.sync_all().map_err(|e| {
                AppError::Storage(format!("Synchronisation disque du coffre échouée : {e}"))
            })?;
        }

        fs::rename(&tmp_path, &self.vault_path).map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            AppError::Storage(format!("Remplacement atomique du coffre échoué : {e}"))
        })?;

        Ok(())
    }

    pub(super) fn lock_conn(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| AppError::Internal("Verrou interne de la base locale indisponible.".into()))
    }
}

pub(super) fn parse_global_role(raw: &str) -> AppResult<GlobalRole> {
    match raw {
        "ADMIN" => Ok(GlobalRole::Admin),
        "MEMBER" => Ok(GlobalRole::Member),
        other => Err(AppError::Storage(format!("Rôle global inconnu en BDD : {other}"))),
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
        other => Err(AppError::Storage(format!("Rôle de périmètre inconnu en BDD : {other}"))),
    }
}

pub(super) fn scope_role_str(role: ScopeRole) -> &'static str {
    match role {
        ScopeRole::Admin => "ADMIN",
        ScopeRole::Contributor => "CONTRIBUTOR",
        ScopeRole::Reader => "READER",
    }
}

pub(super) fn parse_dt(raw: &str) -> AppResult<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|e| AppError::Storage(format!("Horodatage ISO invalide en BDD ({raw}) : {e}")))
}

pub(super) fn parse_uuid_col(col: usize, raw: &str) -> rusqlite::Result<Uuid> {
    Uuid::parse_str(raw)
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, Box::new(e)))
}

pub(super) fn parse_dt_col(col: usize, raw: &str) -> rusqlite::Result<DateTime<Utc>> {
    parse_dt(raw)
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(col, rusqlite::types::Type::Text, Box::new(e)))
}

impl DataStore for SqliteEncryptedStore {
    fn mode(&self) -> StorageMode {
        StorageMode::LocalOffline
    }

    fn storage_label(&self) -> String {
        self.vault_path.display().to_string()
    }

    fn ping(&self) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let one: i64 = conn
            .query_row("SELECT 1", [], |r| r.get(0))
            .map_err(|e| AppError::Storage(format!("Ping SQLite échoué : {e}")))?;
        if one == 1 {
            Ok(())
        } else {
            Err(AppError::Storage("Réponse ping SQLite inattendue.".into()))
        }
    }

    fn count_users(&self) -> AppResult<i64> {
        self.users_count()
    }

    fn count_active_admins(&self) -> AppResult<i64> {
        self.users_count_active_admins()
    }

    fn list_users(&self) -> AppResult<Vec<UserProfile>> {
        self.users_list()
    }

    fn create_user(&self, input: CreateUserInput) -> AppResult<UserProfile> {
        self.users_create(input)
    }

    fn update_user(&self, user_id: Uuid, input: UpdateUserInput) -> AppResult<UserProfile> {
        self.users_update(user_id, input)
    }

    fn update_user_password(&self, user_id: Uuid, password_hash: String) -> AppResult<()> {
        self.users_update_password(user_id, password_hash)
    }

    fn find_user_by_email(&self, email: &str) -> AppResult<Option<UserRecord>> {
        self.users_find_by_email(email)
    }

    fn find_user_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>> {
        self.users_find_by_id(id)
    }

    fn update_last_login(&self, user_id: Uuid) -> AppResult<()> {
        self.users_update_last_login(user_id)
    }

    fn get_space_role(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        self.spaces_get_role(space_id, user_id, global_role)
    }

    fn list_spaces_for_user(&self, user_id: Uuid, global_role: GlobalRole) -> AppResult<Vec<Space>> {
        self.spaces_list_for_user(user_id, global_role)
    }

    fn get_space(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Space>> {
        self.spaces_get(space_id, user_id, global_role)
    }

    fn create_space(&self, input: CreateSpaceInput) -> AppResult<Space> {
        self.spaces_create(input)
    }

    fn update_space(&self, space_id: Uuid, input: UpdateSpaceInput) -> AppResult<Space> {
        self.spaces_update(space_id, input)
    }

    fn delete_space(&self, space_id: Uuid) -> AppResult<()> {
        self.spaces_delete(space_id)
    }

    fn list_space_members(&self, space_id: Uuid) -> AppResult<Vec<SpaceMember>> {
        self.spaces_list_members(space_id)
    }

    fn upsert_space_member(&self, space_id: Uuid, user_id: Uuid, role: ScopeRole) -> AppResult<()> {
        self.spaces_upsert_member(space_id, user_id, role)
    }

    fn remove_space_member(&self, space_id: Uuid, user_id: Uuid) -> AppResult<()> {
        self.spaces_remove_member(space_id, user_id)
    }

    fn list_folders(&self, space_id: Uuid) -> AppResult<Vec<Folder>> {
        self.folders_list(space_id)
    }

    fn get_folder(&self, folder_id: Uuid) -> AppResult<Option<Folder>> {
        self.folders_get(folder_id)
    }

    fn create_folder(&self, input: CreateFolderInput) -> AppResult<Folder> {
        self.folders_create(input)
    }

    fn update_folder(&self, folder_id: Uuid, input: UpdateFolderInput) -> AppResult<Folder> {
        self.folders_update(folder_id, input)
    }

    fn delete_folder(&self, folder_id: Uuid) -> AppResult<()> {
        self.folders_delete(folder_id)
    }

    fn get_effective_project_role(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>> {
        self.projects_get_effective_role(project_id, user_id, global_role)
    }

    fn list_projects_for_user(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
        include_templates: bool,
    ) -> AppResult<Vec<Project>> {
        self.projects_list_for_user(space_id, user_id, global_role, include_templates)
    }

    fn list_templates_for_user(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Vec<Project>> {
        self.projects_list_templates(user_id, global_role)
    }

    fn get_project(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Project>> {
        self.projects_get(project_id, user_id, global_role)
    }

    fn create_project(&self, input: CreateProjectInput) -> AppResult<Project> {
        self.projects_create(input)
    }

    fn update_project(&self, project_id: Uuid, input: UpdateProjectInput) -> AppResult<Project> {
        self.projects_update(project_id, input)
    }

    fn delete_project(&self, project_id: Uuid) -> AppResult<()> {
        self.projects_delete(project_id)
    }

    fn clone_project_from_template(&self, input: CloneTemplateInput) -> AppResult<Project> {
        self.projects_clone_from_template(input)
    }

    fn list_project_members(&self, project_id: Uuid) -> AppResult<Vec<ProjectMember>> {
        self.projects_list_members(project_id)
    }

    fn upsert_project_member(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        role: ScopeRole,
    ) -> AppResult<()> {
        self.projects_upsert_member(project_id, user_id, role)
    }

    fn remove_project_member(&self, project_id: Uuid, user_id: Uuid) -> AppResult<()> {
        self.projects_remove_member(project_id, user_id)
    }

    fn list_project_statuses(&self, project_id: Uuid) -> AppResult<Vec<ProjectStatus>> {
        self.statuses_list(project_id)
    }

    fn get_project_status(&self, status_id: Uuid) -> AppResult<Option<ProjectStatus>> {
        self.statuses_get(status_id)
    }

    fn create_project_status(&self, input: CreateStatusInput) -> AppResult<ProjectStatus> {
        self.statuses_create(input)
    }

    fn update_project_status(
        &self,
        status_id: Uuid,
        input: UpdateStatusInput,
    ) -> AppResult<ProjectStatus> {
        self.statuses_update(status_id, input)
    }

    fn reorder_project_statuses(
        &self,
        project_id: Uuid,
        ordered_ids: &[Uuid],
    ) -> AppResult<Vec<ProjectStatus>> {
        self.statuses_reorder(project_id, ordered_ids)
    }

    fn delete_project_status(
        &self,
        status_id: Uuid,
        fallback_status_id: Option<Uuid>,
    ) -> AppResult<()> {
        self.statuses_delete(status_id, fallback_status_id)
    }

    fn list_custom_fields(&self, project_id: Uuid) -> AppResult<Vec<CustomField>> {
        self.custom_fields_list(project_id)
    }

    fn get_custom_field(&self, field_id: Uuid) -> AppResult<Option<CustomField>> {
        self.custom_fields_get(field_id)
    }

    fn create_custom_field(&self, input: CreateCustomFieldInput) -> AppResult<CustomField> {
        self.custom_fields_create(input)
    }

    fn update_custom_field(
        &self,
        field_id: Uuid,
        input: UpdateCustomFieldInput,
    ) -> AppResult<CustomField> {
        self.custom_fields_update(field_id, input)
    }

    fn delete_custom_field(&self, field_id: Uuid) -> AppResult<()> {
        self.custom_fields_delete(field_id)
    }

    fn get_task_project_id(&self, task_id: Uuid) -> AppResult<Option<Uuid>> {
        self.tasks_get_project_id(task_id)
    }

    fn list_project_tasks(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>> {
        self.tasks_list_by_project(project_id)
    }

    fn list_project_all_tasks(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>> {
        self.tasks_list_all_by_project(project_id)
    }

    fn get_task_detail(&self, task_id: Uuid) -> AppResult<Option<TaskDetail>> {
        self.tasks_get_detail(task_id)
    }

    fn create_task(&self, input: CreateTaskInput) -> AppResult<TaskSummary> {
        self.tasks_create(input)
    }

    fn update_task(&self, task_id: Uuid, input: UpdateTaskInput) -> AppResult<TaskSummary> {
        self.tasks_update(task_id, input)
    }

    fn move_task(&self, task_id: Uuid, status_id: Uuid, position: i64) -> AppResult<TaskSummary> {
        self.tasks_move(task_id, status_id, position)
    }

    fn reparent_task(&self, task_id: Uuid, new_parent_id: Option<Uuid>) -> AppResult<TaskSummary> {
        self.tasks_reparent(task_id, new_parent_id)
    }

    fn delete_task(&self, task_id: Uuid) -> AppResult<()> {
        self.tasks_delete(task_id)
    }

    fn add_checklist_item(&self, task_id: Uuid, title: &str) -> AppResult<ChecklistItem> {
        self.checklist_add(task_id, title)
    }

    fn toggle_checklist_item(&self, item_id: Uuid, is_done: bool) -> AppResult<ChecklistItem> {
        self.checklist_toggle(item_id, is_done)
    }

    fn delete_checklist_item(&self, item_id: Uuid) -> AppResult<()> {
        self.checklist_delete(item_id)
    }

    fn get_checklist_task_id(&self, item_id: Uuid) -> AppResult<Option<Uuid>> {
        self.checklist_task_id(item_id)
    }

    fn list_space_tags(&self, space_id: Uuid) -> AppResult<Vec<Tag>> {
        self.tags_list_space(space_id)
    }

    fn create_tag(&self, space_id: Uuid, name: &str, color: &str) -> AppResult<Tag> {
        self.tags_create(space_id, name, color)
    }

    fn attach_tag(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        self.tags_attach(task_id, tag_id)
    }

    fn detach_tag(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()> {
        self.tags_detach(task_id, tag_id)
    }

    fn set_custom_field_value(
        &self,
        task_id: Uuid,
        custom_field_id: Uuid,
        value: Option<serde_json::Value>,
    ) -> AppResult<()> {
        self.custom_field_value_set(task_id, custom_field_id, value)
    }

    fn add_comment(
        &self,
        task_id: Uuid,
        author_id: Uuid,
        body_md: &str,
        mentions: &[String],
    ) -> AppResult<Comment> {
        self.comments_add(task_id, author_id, body_md, mentions)
    }

    fn delete_comment(&self, comment_id: Uuid) -> AppResult<()> {
        self.comments_delete(comment_id)
    }

    fn get_comment_meta(&self, comment_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.comments_meta(comment_id)
    }

    fn add_attachment(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<Attachment> {
        self.attachments_add(task_id, uploader_id, file_name, mime_type, raw_bytes)
    }

    fn read_attachment(&self, attachment_id: Uuid) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        self.attachments_read(attachment_id)
    }

    fn delete_attachment(&self, attachment_id: Uuid) -> AppResult<()> {
        self.attachments_delete(attachment_id)
    }

    fn get_attachment_task_id(&self, attachment_id: Uuid) -> AppResult<Option<Uuid>> {
        self.attachments_task_id(attachment_id)
    }

    fn start_timer(&self, task_id: Uuid, user_id: Uuid, note: &str) -> AppResult<TimeEntry> {
        self.time_start(task_id, user_id, note)
    }

    fn stop_timer(&self, task_id: Uuid, user_id: Uuid) -> AppResult<Option<TimeEntry>> {
        self.time_stop(task_id, user_id)
    }

    fn add_manual_time(
        &self,
        task_id: Uuid,
        user_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        self.time_add_manual(task_id, user_id, duration_seconds, note)
    }

    fn update_time_entry(
        &self,
        entry_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry> {
        self.time_update(entry_id, duration_seconds, note)
    }

    fn delete_time_entry(&self, entry_id: Uuid) -> AppResult<()> {
        self.time_delete(entry_id)
    }

    fn get_time_entry_meta(&self, entry_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.time_meta(entry_id)
    }

    fn list_project_time_entries(&self, project_id: Uuid) -> AppResult<Vec<ProjectTimeEntry>> {
        self.time_list_project(project_id)
    }

    fn list_saved_views(&self, project_id: Uuid, user_id: Uuid) -> AppResult<Vec<SavedView>> {
        self.saved_views_list(project_id, user_id)
    }

    fn create_saved_view(&self, input: CreateSavedViewInput) -> AppResult<SavedView> {
        self.saved_views_create(input)
    }

    fn delete_saved_view(&self, view_id: Uuid) -> AppResult<()> {
        self.saved_views_delete(view_id)
    }

    fn get_saved_view_meta(&self, view_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.saved_views_meta(view_id)
    }

    fn global_search(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
        query: &str,
        limit: usize,
    ) -> AppResult<Vec<GlobalSearchHit>> {
        self.search_global(user_id, global_role, query, limit)
    }

    fn list_project_dependencies(&self, project_id: Uuid) -> AppResult<Vec<TaskDependency>> {
        self.dependencies_list_project(project_id)
    }

    fn add_task_dependency(
        &self,
        task_id: Uuid,
        depends_on_task_id: Uuid,
        dependency_type: &str,
    ) -> AppResult<TaskDependency> {
        self.dependencies_add(task_id, depends_on_task_id, dependency_type)
    }

    fn delete_task_dependency(&self, dependency_id: Uuid) -> AppResult<()> {
        self.dependencies_delete(dependency_id)
    }

    fn get_dependency_project_id(&self, dependency_id: Uuid) -> AppResult<Option<Uuid>> {
        self.dependencies_project_id(dependency_id)
    }

    fn list_channels(
        &self,
        space_id: Uuid,
        project_id: Option<Uuid>,
    ) -> AppResult<Vec<ChatChannel>> {
        self.collab_list_channels(space_id, project_id)
    }

    fn get_channel(&self, channel_id: Uuid) -> AppResult<Option<ChatChannel>> {
        self.collab_get_channel(channel_id)
    }

    fn create_channel(&self, input: CreateChannelInput) -> AppResult<ChatChannel> {
        self.collab_create_channel(input)
    }

    fn delete_channel(&self, channel_id: Uuid) -> AppResult<()> {
        self.collab_delete_channel(channel_id)
    }

    fn list_chat_messages(
        &self,
        channel_id: Uuid,
        search: Option<&str>,
    ) -> AppResult<Vec<ChatMessage>> {
        self.collab_list_messages(channel_id, search)
    }

    fn add_chat_message(&self, input: CreateChatMessageInput) -> AppResult<ChatMessage> {
        self.collab_add_message(input)
    }

    fn read_chat_attachment(
        &self,
        message_id: Uuid,
    ) -> AppResult<Option<(Uuid, AttachmentPayload)>> {
        self.collab_read_attachment(message_id)
    }

    fn delete_chat_message(&self, message_id: Uuid) -> AppResult<()> {
        self.collab_delete_message(message_id)
    }

    fn get_chat_message_meta(&self, message_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>> {
        self.collab_message_meta(message_id)
    }

    fn list_notifications(&self, user_id: Uuid, limit: usize) -> AppResult<Vec<NotificationItem>> {
        self.notif_list(user_id, limit)
    }

    fn create_notification(
        &self,
        input: CreateNotificationInput,
    ) -> AppResult<Option<NotificationItem>> {
        self.notif_create(input)
    }

    fn mark_notification_read(&self, user_id: Uuid, notification_id: Uuid) -> AppResult<()> {
        self.notif_mark_read(user_id, notification_id)
    }

    fn mark_all_notifications_read(&self, user_id: Uuid) -> AppResult<()> {
        self.notif_mark_all_read(user_id)
    }

    fn get_notification_preferences(&self, user_id: Uuid) -> AppResult<NotificationPreferences> {
        self.notif_get_prefs(user_id)
    }

    fn save_notification_preferences(
        &self,
        prefs: NotificationPreferences,
    ) -> AppResult<NotificationPreferences> {
        self.notif_save_prefs(prefs)
    }

    fn list_user_due_tasks(&self, user_id: Uuid) -> AppResult<Vec<(Uuid, Uuid, String, String)>> {
        self.notif_list_user_due_tasks(user_id)
    }

    fn list_audit_logs(&self, filter: &AuditLogFilter) -> AppResult<Vec<AuditLogEntry>> {
        self.audit_list(filter)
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
        self.audit_record(actor_id, action, entity_type, entity_id, before_json, after_json)
    }

    fn execute_ai_action_plan(
        &self,
        space_id: Uuid,
        actor_id: Uuid,
        plan: &AiActionPlan,
    ) -> AppResult<AiExecutionReport> {
        self.execute_ai_plan_tx(space_id, actor_id, plan)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::project::{CustomFieldType, StatusCategory};
    use crate::security::password::hash_password;
    use chrono::NaiveDate;
    use tempfile::tempdir;

    #[test]
    fn persists_encrypted_vault_and_reopens_cleanly() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("nexuspm.nxdb");
        let key = MasterKey::generate();

        {
            let store = SqliteEncryptedStore::open(path.clone(), key.clone()).expect("open 1");
            assert_eq!(store.count_users().expect("count 0"), 0);

            let hash = hash_password("AdminSecret123!").expect("hash");
            let user = store
                .create_user(CreateUserInput {
                    email: "admin@nexuspm.local".into(),
                    display_name: "Chef de Projet".into(),
                    first_name: "Chef".into(),
                    last_name: "de Projet".into(),
                    phone: String::new(),
                    organization: String::new(),
                    job_title: String::new(),
                    department: String::new(),
                    notes: String::new(),
                    password_hash: hash,
                    global_role: GlobalRole::Admin,
                    avatar_color: "#4F46E5".into(),
                    locale: "fr".into(),
                })
                .expect("create user");
            assert_eq!(user.global_role, GlobalRole::Admin);
        }

        let raw_on_disk = fs::read(&path).expect("read vault file");
        assert!(raw_on_disk.starts_with(b"NXPM"));
        assert!(!raw_on_disk.windows(15).any(|w| w == b"SQLite format 3"));
        assert!(!raw_on_disk.windows(19).any(|w| w == b"admin@nexuspm.local"));

        let reopened = SqliteEncryptedStore::open(path.clone(), key).expect("reopen");
        assert_eq!(reopened.count_users().expect("count 1"), 1);
        let found = reopened
            .find_user_by_email("ADMIN@NEXUSPM.LOCAL")
            .expect("find")
            .expect("some user");
        assert_eq!(found.profile.display_name, "Chef de Projet");

        let wrong_key = MasterKey::generate();
        assert!(SqliteEncryptedStore::open(path, wrong_key).is_err());
    }

    #[test]
    fn deep_clones_template_with_statuses_fields_and_date_shift() {
        let dir = tempdir().expect("tempdir");
        let store = SqliteEncryptedStore::open(dir.path().join("tpl.nxdb"), MasterKey::generate())
            .expect("open");

        let admin = store
            .create_user(CreateUserInput {
                email: "admin@nexus.fr".into(),
                display_name: "Admin".into(),
                first_name: String::new(),
                last_name: String::new(),
                phone: String::new(),
                organization: String::new(),
                job_title: String::new(),
                department: String::new(),
                notes: String::new(),
                password_hash: hash_password("AdminPass123!").expect("hash"),
                global_role: GlobalRole::Admin,
                avatar_color: "#4F46E5".into(),
                locale: "fr".into(),
            })
            .expect("admin");

        let space_a = store
            .create_space(CreateSpaceInput {
                name: "Templates".into(),
                description: "".into(),
                color: "#6366F1".into(),
                icon: "layers".into(),
                created_by: admin.id,
            })
            .expect("space a");

        let space_b = store
            .create_space(CreateSpaceInput {
                name: "Clients".into(),
                description: "".into(),
                color: "#10B981".into(),
                icon: "briefcase".into(),
                created_by: admin.id,
            })
            .expect("space b");

        let template = store
            .create_project(CreateProjectInput {
                space_id: space_a.id,
                folder_id: None,
                name: "Modèle Déploiement".into(),
                description: "Processus standard".into(),
                color: "#6366F1".into(),
                icon: "rocket".into(),
                is_template: true,
                start_date: Some("2026-01-01".into()),
                due_date: Some("2026-01-15".into()),
                end_date: None,
                created_by: admin.id,
            })
            .expect("template");

        store
            .create_project_status(CreateStatusInput {
                project_id: template.id,
                name: "Recette".into(),
                color: "#F59E0B".into(),
                category: StatusCategory::InProgress,
            })
            .expect("custom status");

        store
            .create_custom_field(CreateCustomFieldInput {
                project_id: template.id,
                name: "Budget".into(),
                field_type: CustomFieldType::Currency,
                options: vec![],
                is_required: true,
            })
            .expect("custom field");

        let cloned = store
            .clone_project_from_template(CloneTemplateInput {
                template_id: template.id,
                target_space_id: space_b.id,
                target_folder_id: None,
                new_name: "Déploiement Client Acme".into(),
                new_start_date: Some(NaiveDate::from_ymd_opt(2026, 2, 1).unwrap()),
                created_by: admin.id,
            })
            .expect("clone");

        assert!(!cloned.is_template);
        assert_eq!(cloned.space_id, space_b.id);
        assert_eq!(cloned.start_date.as_deref(), Some("2026-02-01"));
        assert_eq!(cloned.due_date.as_deref(), Some("2026-02-15"));

        let statuses = store.list_project_statuses(cloned.id).expect("statuses");
        assert_eq!(statuses.len(), 4);
        assert!(statuses.iter().any(|s| s.name == "Recette"));

        let fields = store.list_custom_fields(cloned.id).expect("fields");
        assert_eq!(fields.len(), 1);
        assert_eq!(fields[0].name, "Budget");
        assert_eq!(fields[0].field_type, CustomFieldType::Currency);
    }
}
