use crate::domain::error::{AppError, AppResult};
use chrono::{DateTime, Utc};
use directories::ProjectDirs;
use keyring::{Entry, Error as KeyringError};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

const SERVICE_NAME: &str = "com.miplo.nexuspm";
const PROFILES_FILENAME: &str = "pg_profiles.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PgSslMode {
    Require,
    Prefer,
    Disable,
}

/// Profil de connexion PostgreSQL (métadonnées non sensibles uniquement — mot de passe dans Windows Keyring).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PgConnectionProfile {
    pub id: Uuid,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    pub ssl_mode: PgSslMode,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavePgProfileRequest {
    pub id: Option<Uuid>,
    pub name: String,
    pub host: String,
    pub port: u16,
    pub database: String,
    pub username: String,
    pub password: Option<String>,
    pub ssl_mode: PgSslMode,
}

fn pg_password_account(profile_id: Uuid) -> String {
    format!("pg-profile-password:{profile_id}")
}

fn default_profiles_path() -> AppResult<PathBuf> {
    let dirs = ProjectDirs::from("com", "miplo", "NexusPM").ok_or_else(|| {
        AppError::Storage("Impossible de résoudre le répertoire de profils Windows.".into())
    })?;
    Ok(dirs.data_local_dir().join(PROFILES_FILENAME))
}

fn read_profiles_from(path: &Path) -> AppResult<Vec<PgConnectionProfile>> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| AppError::Storage(format!("Lecture pg_profiles.json échouée : {e}")))?;
    serde_json::from_str(&raw)
        .map_err(|e| AppError::Storage(format!("Décodage pg_profiles.json échoué : {e}")))
}

fn write_profiles_to(path: &Path, profiles: &[PgConnectionProfile]) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| AppError::Storage(format!("Création dossier profils échouée : {e}")))?;
    }
    let json = serde_json::to_string_pretty(profiles)
        .map_err(|e| AppError::Internal(format!("Sérialisation profils échouée : {e}")))?;
    fs::write(path, json)
        .map_err(|e| AppError::Storage(format!("Écriture pg_profiles.json échouée : {e}")))
}

pub fn list_profiles() -> AppResult<Vec<PgConnectionProfile>> {
    let path = default_profiles_path()?;
    read_profiles_from(&path)
}

pub fn get_profile(profile_id: Uuid) -> AppResult<PgConnectionProfile> {
    list_profiles()?
        .into_iter()
        .find(|p| p.id == profile_id)
        .ok_or_else(|| AppError::NotFound("Profil PostgreSQL introuvable.".into()))
}

pub fn save_profile_password(profile_id: Uuid, password: &str) -> AppResult<()> {
    let entry = Entry::new(SERVICE_NAME, &pg_password_account(profile_id)).map_err(|e| {
        AppError::Storage(format!("Accès Windows Credential Manager refusé : {e}"))
    })?;
    entry.set_password(password).map_err(|e| {
        AppError::Storage(format!(
            "Enregistrement mot de passe PostgreSQL dans Keyring échoué : {e}"
        ))
    })
}

pub fn load_profile_password(profile_id: Uuid) -> AppResult<String> {
    let entry = Entry::new(SERVICE_NAME, &pg_password_account(profile_id)).map_err(|e| {
        AppError::Storage(format!("Accès Windows Credential Manager refusé : {e}"))
    })?;
    match entry.get_password() {
        Ok(pwd) => Ok(pwd),
        Err(KeyringError::NoEntry) => Err(AppError::Validation(
            "Aucun mot de passe enregistré dans Windows Credential Manager pour ce profil.".into(),
        )),
        Err(e) => Err(AppError::Storage(format!(
            "Lecture mot de passe PostgreSQL depuis Keyring échouée : {e}"
        ))),
    }
}

pub fn delete_profile_password(profile_id: Uuid) -> AppResult<()> {
    let entry = Entry::new(SERVICE_NAME, &pg_password_account(profile_id)).map_err(|e| {
        AppError::Storage(format!("Accès Windows Credential Manager refusé : {e}"))
    })?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Storage(format!(
            "Suppression mot de passe Keyring échouée : {e}"
        ))),
    }
}

pub fn save_profile(req: SavePgProfileRequest) -> AppResult<PgConnectionProfile> {
    if req.name.trim().is_empty()
        || req.host.trim().is_empty()
        || req.database.trim().is_empty()
        || req.username.trim().is_empty()
    {
        return Err(AppError::Validation(
            "Nom, hôte, base de données et utilisateur sont requis.".into(),
        ));
    }

    let path = default_profiles_path()?;
    let mut profiles = read_profiles_from(&path)?;
    let id = req.id.unwrap_or_else(Uuid::new_v4);

    if let Some(pwd) = req.password.as_deref() {
        if !pwd.is_empty() {
            save_profile_password(id, pwd)?;
        }
    } else if req.id.is_none() {
        return Err(AppError::Validation(
            "Le mot de passe PostgreSQL est requis pour un nouveau profil.".into(),
        ));
    }

    let existing_created = profiles
        .iter()
        .find(|p| p.id == id)
        .map(|p| p.created_at)
        .unwrap_or_else(Utc::now);

    let profile = PgConnectionProfile {
        id,
        name: req.name.trim().to_string(),
        host: req.host.trim().to_string(),
        port: if req.port == 0 { 5432 } else { req.port },
        database: req.database.trim().to_string(),
        username: req.username.trim().to_string(),
        ssl_mode: req.ssl_mode,
        created_at: existing_created,
    };

    profiles.retain(|p| p.id != id);
    profiles.push(profile.clone());
    profiles.sort_by_key(|a| a.name.to_lowercase());
    write_profiles_to(&path, &profiles)?;

    Ok(profile)
}

pub fn delete_profile(profile_id: Uuid) -> AppResult<()> {
    let path = default_profiles_path()?;
    let mut profiles = read_profiles_from(&path)?;
    profiles.retain(|p| p.id != profile_id);
    write_profiles_to(&path, &profiles)?;
    let _ = delete_profile_password(profile_id);
    Ok(())
}

/// En mode « Préférer TLS », le repli sans chiffrement n'est toléré que vers la machine locale.
/// Vers tout autre hôte, un échec TLS interrompt la connexion : sans cela, un intermédiaire réseau
/// pourrait provoquer cet échec pour obtenir une session en clair.
pub fn plaintext_fallback_allowed(host: &str) -> bool {
    let host = host.trim().trim_start_matches('[').trim_end_matches(']');
    host.eq_ignore_ascii_case("localhost")
        || host
            .parse::<std::net::IpAddr>()
            .is_ok_and(|ip| ip.is_loopback())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn serializes_profiles_without_any_password_field() {
        let dir = tempdir().expect("tempdir");
        let file = dir.path().join("pg_profiles.json");
        let p = PgConnectionProfile {
            id: Uuid::new_v4(),
            name: "Production".into(),
            host: "db.example.com".into(),
            port: 5432,
            database: "nexuspm".into(),
            username: "nexus_app".into(),
            ssl_mode: PgSslMode::Require,
            created_at: Utc::now(),
        };
        write_profiles_to(&file, &[p]).expect("write");
        let raw = fs::read_to_string(&file).expect("read");
        assert!(!raw.contains("password"));
        let loaded = read_profiles_from(&file).expect("reload");
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].ssl_mode, PgSslMode::Require);
    }

    #[test]
    fn plaintext_fallback_is_limited_to_loopback() {
        for host in ["localhost", "LOCALHOST", "127.0.0.1", "127.1.2.3", "::1", "[::1]"] {
            assert!(plaintext_fallback_allowed(host), "{host}");
        }
        for host in ["db.exemple.fr", "192.168.1.10", "10.0.0.5", "localhost.exemple.fr", "127.0.0.1.exemple.fr", ""] {
            assert!(!plaintext_fallback_allowed(host), "{host}");
        }
    }
}
