use crate::domain::error::{AppError, AppResult};
use crate::domain::mode::StorageMode;
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use crate::repositories::postgres::{self, PgConnectionTestResult, PostgresStore};
use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
use crate::security::keyring_store;
use crate::security::pg_profiles::{self, PgConnectionProfile, PgSslMode};
use chrono::Utc;
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Arc;
use uuid::Uuid;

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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestPgConnectionRequest {
    pub profile_id: Option<Uuid>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub database: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub ssl_mode: Option<PgSslMode>,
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

/// Teste une connexion PostgreSQL (profil existant ou paramètres saisis à la volée).
pub fn test_online_connection(req: TestPgConnectionRequest) -> AppResult<PgConnectionTestResult> {
    let (profile, password) = if let Some(pid) = req.profile_id {
        let mut p = pg_profiles::get_profile(pid)?;
        if let Some(h) = req.host.filter(|s| !s.trim().is_empty()) {
            p.host = h.trim().to_string();
        }
        if let Some(port) = req.port.filter(|&v| v > 0) {
            p.port = port;
        }
        if let Some(db) = req.database.filter(|s| !s.trim().is_empty()) {
            p.database = db.trim().to_string();
        }
        if let Some(u) = req.username.filter(|s| !s.trim().is_empty()) {
            p.username = u.trim().to_string();
        }
        if let Some(ssl) = req.ssl_mode {
            p.ssl_mode = ssl;
        }
        let pwd = match req.password.filter(|s| !s.is_empty()) {
            Some(pwd) => pwd,
            None => pg_profiles::load_profile_password(pid)?,
        };
        (p, pwd)
    } else {
        let host = req
            .host
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::Validation("L'adresse de l'hôte PostgreSQL est requise.".into()))?;
        let database = req
            .database
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::Validation("Le nom de la base de données est requis.".into()))?;
        let username = req
            .username
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::Validation("Le nom d'utilisateur PostgreSQL est requis.".into()))?;
        let password = req.password.unwrap_or_default();
        let profile = PgConnectionProfile {
            id: Uuid::nil(),
            name: "Test".into(),
            host,
            port: req.port.filter(|&v| v > 0).unwrap_or(5432),
            database,
            username,
            ssl_mode: req.ssl_mode.unwrap_or(PgSslMode::Prefer),
            created_at: Utc::now(),
        };
        (profile, password)
    };

    postgres::test_connection(&profile, &password)
}

/// Ouvre la connexion PostgreSQL Online, exécute les migrations automatiques et retourne les paramètres du listener temps réel.
pub fn open_online_store(
    profile_id: Uuid,
) -> AppResult<(Arc<dyn DataStore>, PgConnectionProfile, String)> {
    let profile = pg_profiles::get_profile(profile_id)?;
    let password = pg_profiles::load_profile_password(profile_id)?;
    let store = PostgresStore::connect(&profile, &password)?;
    store.ping()?;
    Ok((Arc::new(store), profile, password))
}
