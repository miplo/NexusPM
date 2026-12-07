use crate::domain::error::{AppError, AppResult};
use crate::domain::mode::StorageMode;
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
use crate::security::keyring_store;
use directories::ProjectDirs;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Arc;

const DEFAULT_VAULT_FILENAME: &str = "nexuspm.nxdb";
const DEFAULT_VAULT_KEY_ID: &str = "default";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatus {
    pub connected: bool,
    pub mode: Option<StorageMode>,
    pub storage_label: Option<String>,
    pub needs_initial_setup: bool,
    pub current_user: Option<UserProfile>,
    pub default_vault_path: String,
    pub local_vault_exists: bool,
}

pub fn default_local_vault_path() -> AppResult<PathBuf> {
    let dirs = ProjectDirs::from("com", "miplo", "NexusPM").ok_or_else(|| {
        AppError::Storage("Impossible de résoudre le répertoire de données Windows.".into())
    })?;
    Ok(dirs.data_local_dir().join(DEFAULT_VAULT_FILENAME))
}

/// Ouvre (ou crée) la base SQLite locale chiffrée AES-256-GCM avec clé stockée dans Windows Credential Manager.
pub fn open_local_store(custom_path: Option<String>) -> AppResult<Arc<dyn DataStore>> {
    let vault_path = match custom_path {
        Some(raw) if !raw.trim().is_empty() => PathBuf::from(raw.trim()),
        _ => default_local_vault_path()?,
    };

    let master_key = keyring_store::get_or_create_local_vault_key(DEFAULT_VAULT_KEY_ID)?;
    let store = SqliteEncryptedStore::open(vault_path, master_key)?;
    store.ping()?;
    Ok(Arc::new(store))
}
