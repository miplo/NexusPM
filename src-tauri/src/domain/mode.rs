use serde::{Deserialize, Serialize};

/// Mode de fonctionnement sélectionné au lancement de NexusPM.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageMode {
    /// Mode local hors ligne : base SQLite chiffrée AES-256 sur disque.
    LocalOffline,
    /// Mode connecté : connexion directe PostgreSQL + TLS + LISTEN/NOTIFY.
    OnlinePostgres,
}
