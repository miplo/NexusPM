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

    // Journal d'audit
    fn record_audit_log(
        &self,
        actor_id: Option<Uuid>,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        before_json: Option<&str>,
        after_json: Option<&str>,
    ) -> AppResult<()>;
}
