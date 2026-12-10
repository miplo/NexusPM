use crate::domain::ai::{AiActionPlan, AiExecutionReport};
use crate::domain::audit::{AuditLogEntry, AuditLogFilter};
use crate::domain::collaboration::{
    ChatChannel, ChatMessage, CreateChannelInput, CreateChatMessageInput, CreateNotificationInput,
    NotificationItem, NotificationPreferences,
};
use crate::domain::error::AppResult;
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
use uuid::Uuid;

/// Abstraction unifiée de persistance implémentée par :
/// - `SqliteEncryptedStore` (Jalon 1 — Mode Local Offline chiffré AES-256-GCM)
/// - `PostgresStore` (Jalon 4 — Mode Online PostgreSQL + TLS)
pub trait DataStore: Send + Sync {
    fn mode(&self) -> StorageMode;
    fn storage_label(&self) -> String;
    fn ping(&self) -> AppResult<()>;

    // Utilisateurs & Authentification
    fn count_users(&self) -> AppResult<i64>;
    fn count_active_admins(&self) -> AppResult<i64>;
    fn list_users(&self) -> AppResult<Vec<UserProfile>>;
    fn create_user(&self, input: CreateUserInput) -> AppResult<UserProfile>;
    fn update_user(&self, user_id: Uuid, input: UpdateUserInput) -> AppResult<UserProfile>;
    fn update_user_password(&self, user_id: Uuid, password_hash: String) -> AppResult<()>;
    fn find_user_by_email(&self, email: &str) -> AppResult<Option<UserRecord>>;
    fn find_user_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>>;
    fn update_last_login(&self, user_id: Uuid) -> AppResult<()>;

    // Espaces, Dossiers & Droits Espace (RBAC)
    fn get_space_role(&self, space_id: Uuid, user_id: Uuid, global_role: GlobalRole) -> AppResult<Option<ScopeRole>>;
    fn list_spaces_for_user(&self, user_id: Uuid, global_role: GlobalRole) -> AppResult<Vec<Space>>;
    fn get_space(&self, space_id: Uuid, user_id: Uuid, global_role: GlobalRole) -> AppResult<Option<Space>>;
    fn create_space(&self, input: CreateSpaceInput) -> AppResult<Space>;
    fn update_space(&self, space_id: Uuid, input: UpdateSpaceInput) -> AppResult<Space>;
    fn delete_space(&self, space_id: Uuid) -> AppResult<()>;
    fn list_space_members(&self, space_id: Uuid) -> AppResult<Vec<SpaceMember>>;
    fn upsert_space_member(&self, space_id: Uuid, user_id: Uuid, role: ScopeRole) -> AppResult<()>;
    fn remove_space_member(&self, space_id: Uuid, user_id: Uuid) -> AppResult<()>;

    fn list_folders(&self, space_id: Uuid) -> AppResult<Vec<Folder>>;
    fn get_folder(&self, folder_id: Uuid) -> AppResult<Option<Folder>>;
    fn create_folder(&self, input: CreateFolderInput) -> AppResult<Folder>;
    fn update_folder(&self, folder_id: Uuid, input: UpdateFolderInput) -> AppResult<Folder>;
    fn delete_folder(&self, folder_id: Uuid) -> AppResult<()>;

    // Projets, Templates & Droits Projet (RBAC)
    fn get_effective_project_role(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<ScopeRole>>;
    fn list_projects_for_user(
        &self,
        space_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
        include_templates: bool,
    ) -> AppResult<Vec<Project>>;
    fn list_templates_for_user(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Vec<Project>>;
    fn get_project(
        &self,
        project_id: Uuid,
        user_id: Uuid,
        global_role: GlobalRole,
    ) -> AppResult<Option<Project>>;
    fn create_project(&self, input: CreateProjectInput) -> AppResult<Project>;
    fn update_project(&self, project_id: Uuid, input: UpdateProjectInput) -> AppResult<Project>;
    fn delete_project(&self, project_id: Uuid) -> AppResult<()>;
    fn clone_project_from_template(&self, input: CloneTemplateInput) -> AppResult<Project>;
    fn list_project_members(&self, project_id: Uuid) -> AppResult<Vec<ProjectMember>>;
    fn upsert_project_member(&self, project_id: Uuid, user_id: Uuid, role: ScopeRole) -> AppResult<()>;
    fn remove_project_member(&self, project_id: Uuid, user_id: Uuid) -> AppResult<()>;

    // Statuts & Champs personnalisés à la volée
    fn list_project_statuses(&self, project_id: Uuid) -> AppResult<Vec<ProjectStatus>>;
    fn get_project_status(&self, status_id: Uuid) -> AppResult<Option<ProjectStatus>>;
    fn create_project_status(&self, input: CreateStatusInput) -> AppResult<ProjectStatus>;
    fn update_project_status(&self, status_id: Uuid, input: UpdateStatusInput) -> AppResult<ProjectStatus>;
    fn reorder_project_statuses(&self, project_id: Uuid, ordered_ids: &[Uuid]) -> AppResult<Vec<ProjectStatus>>;
    fn delete_project_status(&self, status_id: Uuid, fallback_status_id: Option<Uuid>) -> AppResult<()>;

    fn list_custom_fields(&self, project_id: Uuid) -> AppResult<Vec<CustomField>>;
    fn get_custom_field(&self, field_id: Uuid) -> AppResult<Option<CustomField>>;
    fn create_custom_field(&self, input: CreateCustomFieldInput) -> AppResult<CustomField>;
    fn update_custom_field(&self, field_id: Uuid, input: UpdateCustomFieldInput) -> AppResult<CustomField>;
    fn delete_custom_field(&self, field_id: Uuid) -> AppResult<()>;

    // Tâches, Sous-tâches, Checklists, Tags, Champs custom, Commentaires, Pièces jointes, Temps
    fn get_task_project_id(&self, task_id: Uuid) -> AppResult<Option<Uuid>>;
    fn list_project_tasks(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>>;
    fn list_project_all_tasks(&self, project_id: Uuid) -> AppResult<Vec<TaskSummary>>;
    fn get_task_detail(&self, task_id: Uuid) -> AppResult<Option<TaskDetail>>;
    fn create_task(&self, input: CreateTaskInput) -> AppResult<TaskSummary>;
    fn update_task(&self, task_id: Uuid, input: UpdateTaskInput) -> AppResult<TaskSummary>;
    fn move_task(&self, task_id: Uuid, status_id: Uuid, position: i64) -> AppResult<TaskSummary>;
    fn reparent_task(&self, task_id: Uuid, new_parent_id: Option<Uuid>) -> AppResult<TaskSummary>;
    fn delete_task(&self, task_id: Uuid) -> AppResult<()>;

    fn add_checklist_item(&self, task_id: Uuid, title: &str) -> AppResult<ChecklistItem>;
    fn toggle_checklist_item(&self, item_id: Uuid, is_done: bool) -> AppResult<ChecklistItem>;
    fn delete_checklist_item(&self, item_id: Uuid) -> AppResult<()>;
    fn get_checklist_task_id(&self, item_id: Uuid) -> AppResult<Option<Uuid>>;

    fn list_space_tags(&self, space_id: Uuid) -> AppResult<Vec<Tag>>;
    fn create_tag(&self, space_id: Uuid, name: &str, color: &str) -> AppResult<Tag>;
    fn attach_tag(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()>;
    fn detach_tag(&self, task_id: Uuid, tag_id: Uuid) -> AppResult<()>;

    fn set_custom_field_value(
        &self,
        task_id: Uuid,
        custom_field_id: Uuid,
        value: Option<serde_json::Value>,
    ) -> AppResult<()>;

    fn add_comment(
        &self,
        task_id: Uuid,
        author_id: Uuid,
        body_md: &str,
        mentions: &[String],
    ) -> AppResult<Comment>;
    fn delete_comment(&self, comment_id: Uuid) -> AppResult<()>;
    fn get_comment_meta(&self, comment_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>>;

    fn add_attachment(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<Attachment>;
    /// Insère une pièce jointe dans une transaction atomique et vérifie la taille stockée (`OCTET_LENGTH` sous PostgreSQL).
    fn add_attachment_verified(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        file_name: &str,
        mime_type: &str,
        raw_bytes: &[u8],
    ) -> AppResult<(Attachment, i64)> {
        let att = self.add_attachment(task_id, uploader_id, file_name, mime_type, raw_bytes)?;
        Ok((att, raw_bytes.len() as i64))
    }
    fn read_attachment(&self, attachment_id: Uuid) -> AppResult<Option<(Uuid, AttachmentPayload)>>;
    fn delete_attachment(&self, attachment_id: Uuid) -> AppResult<()>;
    fn get_attachment_task_id(&self, attachment_id: Uuid) -> AppResult<Option<Uuid>>;

    fn start_timer(&self, task_id: Uuid, user_id: Uuid, note: &str) -> AppResult<TimeEntry>;
    fn stop_timer(&self, task_id: Uuid, user_id: Uuid) -> AppResult<Option<TimeEntry>>;
    fn add_manual_time(
        &self,
        task_id: Uuid,
        user_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry>;
    fn update_time_entry(
        &self,
        entry_id: Uuid,
        duration_seconds: i64,
        note: &str,
    ) -> AppResult<TimeEntry>;
    fn delete_time_entry(&self, entry_id: Uuid) -> AppResult<()>;
    fn get_time_entry_meta(&self, entry_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>>;
    fn list_project_time_entries(&self, project_id: Uuid) -> AppResult<Vec<ProjectTimeEntry>>;

    // Vues / Filtres sauvegardés & Recherche globale Ctrl+K
    fn list_saved_views(&self, project_id: Uuid, user_id: Uuid) -> AppResult<Vec<SavedView>>;
    fn create_saved_view(&self, input: CreateSavedViewInput) -> AppResult<SavedView>;
    fn delete_saved_view(&self, view_id: Uuid) -> AppResult<()>;
    fn get_saved_view_meta(&self, view_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>>;

    fn global_search(
        &self,
        user_id: Uuid,
        global_role: GlobalRole,
        query: &str,
        limit: usize,
    ) -> AppResult<Vec<GlobalSearchHit>>;

    // Dépendances entre tâches (Gantt)
    fn list_project_dependencies(&self, project_id: Uuid) -> AppResult<Vec<TaskDependency>>;
    fn add_task_dependency(
        &self,
        task_id: Uuid,
        depends_on_task_id: Uuid,
        dependency_type: &str,
    ) -> AppResult<TaskDependency>;
    fn delete_task_dependency(&self, dependency_id: Uuid) -> AppResult<()>;
    fn get_dependency_project_id(&self, dependency_id: Uuid) -> AppResult<Option<Uuid>>;

    // Espace d'échange (Chat) & Notifications (Jalon 3)
    fn list_channels(
        &self,
        space_id: Uuid,
        project_id: Option<Uuid>,
    ) -> AppResult<Vec<ChatChannel>>;
    fn get_channel(&self, channel_id: Uuid) -> AppResult<Option<ChatChannel>>;
    fn create_channel(&self, input: CreateChannelInput) -> AppResult<ChatChannel>;
    fn delete_channel(&self, channel_id: Uuid) -> AppResult<()>;
    fn list_chat_messages(
        &self,
        channel_id: Uuid,
        search: Option<&str>,
    ) -> AppResult<Vec<ChatMessage>>;
    fn add_chat_message(&self, input: CreateChatMessageInput) -> AppResult<ChatMessage>;
    /// Insère un message de chat (avec pièce jointe éventuelle) dans une transaction atomique et vérifie `OCTET_LENGTH`.
    fn add_chat_message_verified(
        &self,
        input: CreateChatMessageInput,
    ) -> AppResult<(ChatMessage, i64)> {
        let expected_len = input
            .attachment_bytes
            .as_ref()
            .map(|b| b.len() as i64)
            .unwrap_or(0);
        let msg = self.add_chat_message(input)?;
        Ok((msg, expected_len))
    }
    fn read_chat_attachment(
        &self,
        message_id: Uuid,
    ) -> AppResult<Option<(Uuid, AttachmentPayload)>>;
    fn delete_chat_message(&self, message_id: Uuid) -> AppResult<()>;
    fn get_chat_message_meta(&self, message_id: Uuid) -> AppResult<Option<(Uuid, Uuid)>>;

    fn list_notifications(&self, user_id: Uuid, limit: usize) -> AppResult<Vec<NotificationItem>>;
    fn create_notification(
        &self,
        input: CreateNotificationInput,
    ) -> AppResult<Option<NotificationItem>>;
    fn mark_notification_read(&self, user_id: Uuid, notification_id: Uuid) -> AppResult<()>;
    fn mark_all_notifications_read(&self, user_id: Uuid) -> AppResult<()>;
    fn get_notification_preferences(&self, user_id: Uuid) -> AppResult<NotificationPreferences>;
    fn save_notification_preferences(
        &self,
        prefs: NotificationPreferences,
    ) -> AppResult<NotificationPreferences>;
    fn list_user_due_tasks(&self, user_id: Uuid) -> AppResult<Vec<(Uuid, Uuid, String, String)>>;

    // Journal d'audit
    fn list_audit_logs(&self, filter: &AuditLogFilter) -> AppResult<Vec<AuditLogEntry>>;
    fn record_audit_log(
        &self,
        actor_id: Option<Uuid>,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        before_json: Option<&str>,
        after_json: Option<&str>,
    ) -> AppResult<()>;

    // Assistant IA (v2.1 — exécution atomique transactionnelle)
    fn execute_ai_action_plan(
        &self,
        space_id: Uuid,
        actor_id: Uuid,
        plan: &AiActionPlan,
    ) -> AppResult<AiExecutionReport>;
}
