use crate::domain::error::AppResult;
use crate::domain::mode::StorageMode;
use crate::domain::user::{CreateUserInput, UserProfile, UserRecord};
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
    fn create_user(&self, input: CreateUserInput) -> AppResult<UserProfile>;
    fn find_user_by_email(&self, email: &str) -> AppResult<Option<UserRecord>>;
    fn find_user_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>>;
    fn update_last_login(&self, user_id: Uuid) -> AppResult<()>;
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
