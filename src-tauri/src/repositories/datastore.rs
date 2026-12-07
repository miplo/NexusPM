use crate::domain::error::AppResult;
use crate::domain::mode::StorageMode;

/// Abstraction unifiée de persistance implémentée par :
/// - `sqlite_encrypted` (Jalon 1 — Mode Local Offline chiffré AES-256)
/// - `postgres` (Jalon 4 — Mode Online PostgreSQL + TLS)
pub trait DataStore: Send + Sync {
    fn mode(&self) -> StorageMode;
    fn ping(&self) -> AppResult<()>;
}
