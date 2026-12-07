use crate::domain::error::{AppError, AppResult};
use crate::domain::mode::StorageMode;
use crate::domain::rbac::GlobalRole;
use crate::domain::user::{CreateUserInput, UserProfile, UserRecord};
use crate::migrations::run_sqlite_migrations;
use crate::repositories::datastore::DataStore;
use crate::security::crypto::{decrypt_bytes, encrypt_bytes, MasterKey};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, DatabaseName, OptionalExtension};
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
    /// Ouvre un coffre existant (déchiffrement AES-256-GCM) ou initialise un nouveau coffre,
    /// puis applique automatiquement les migrations SQL versionnées.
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
            let guard = store
                .conn
                .lock()
                .map_err(|_| AppError::Internal("Verrou SQLite corrompu.".into()))?;
            store.persist_locked(&guard)?;
        }

        Ok(store)
    }

    pub fn vault_path(&self) -> &Path {
        &self.vault_path
    }

    /// Sérialise SQLite en mémoire, chiffre en AES-256-GCM et remplace le fichier atomiquement.
    fn persist_locked(&self, conn: &Connection) -> AppResult<()> {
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

    fn lock_conn(&self) -> AppResult<std::sync::MutexGuard<'_, Connection>> {
        self.conn
            .lock()
            .map_err(|_| AppError::Internal("Verrou interne de la base locale indisponible.".into()))
    }
}

fn parse_global_role(raw: &str) -> AppResult<GlobalRole> {
    match raw {
        "ADMIN" => Ok(GlobalRole::Admin),
        "MEMBER" => Ok(GlobalRole::Member),
        other => Err(AppError::Storage(format!("Rôle global inconnu en BDD : {other}"))),
    }
}

fn global_role_str(role: GlobalRole) -> &'static str {
    match role {
        GlobalRole::Admin => "ADMIN",
        GlobalRole::Member => "MEMBER",
    }
}

fn parse_dt(raw: &str) -> AppResult<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|e| AppError::Storage(format!("Horodatage ISO invalide en BDD ({raw}) : {e}")))
}

fn map_user_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<(UserProfile, String)> {
    let id_str: String = row.get(0)?;
    let email: String = row.get(1)?;
    let display_name: String = row.get(2)?;
    let password_hash: String = row.get(3)?;
    let role_str: String = row.get(4)?;
    let is_active: i64 = row.get(5)?;
    let avatar_color: String = row.get(6)?;
    let locale: String = row.get(7)?;
    let created_str: String = row.get(8)?;
    let last_login_str: Option<String> = row.get(9)?;

    let id = Uuid::parse_str(&id_str)
        .map_err(|e| rusqlite::Error::FromSqlConversionFailure(0, rusqlite::types::Type::Text, Box::new(e)))?;
    let global_role = parse_global_role(&role_str).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let created_at = parse_dt(&created_str).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(8, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let last_login_at = match last_login_str {
        Some(s) => Some(parse_dt(&s).map_err(|e| {
            rusqlite::Error::FromSqlConversionFailure(9, rusqlite::types::Type::Text, Box::new(e))
        })?),
        None => None,
    };

    Ok((
        UserProfile {
            id,
            email,
            display_name,
            global_role,
            is_active: is_active != 0,
            avatar_color,
            locale,
            created_at,
            last_login_at,
        },
        password_hash,
    ))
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
        let conn = self.lock_conn()?;
        conn.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
            .map_err(|e| AppError::Storage(format!("Comptage utilisateurs échoué : {e}")))
    }

    fn create_user(&self, input: CreateUserInput) -> AppResult<UserProfile> {
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let email = input.email.trim().to_lowercase();

        conn.execute(
            "INSERT INTO users (id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6, ?7, ?8, ?9)",
            params![
                id.to_string(),
                email,
                input.display_name.trim(),
                input.password_hash,
                global_role_str(input.global_role),
                input.avatar_color,
                input.locale,
                now_str,
                now_str,
            ],
        )
        .map_err(|e| {
            let msg = e.to_string();
            if msg.contains("UNIQUE") {
                AppError::Validation("Un compte existe déjà avec cette adresse email.".into())
            } else {
                AppError::Storage(format!("Création du compte utilisateur échouée : {e}"))
            }
        })?;

        self.persist_locked(&conn)?;

        Ok(UserProfile {
            id,
            email,
            display_name: input.display_name.trim().to_string(),
            global_role: input.global_role,
            is_active: true,
            avatar_color: input.avatar_color,
            locale: input.locale,
            created_at: now,
            last_login_at: None,
        })
    }

    fn find_user_by_email(&self, email: &str) -> AppResult<Option<UserRecord>> {
        let conn = self.lock_conn()?;
        let row = conn
            .query_row(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at
                 FROM users WHERE email = ?1",
                [email.trim().to_lowercase()],
                map_user_row,
            )
            .optional()
            .map_err(|e| AppError::Storage(format!("Recherche utilisateur par email échouée : {e}")))?;

        Ok(row.map(|(profile, password_hash)| UserRecord {
            profile,
            password_hash,
        }))
    }

    fn find_user_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>> {
        let conn = self.lock_conn()?;
        let row = conn
            .query_row(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at
                 FROM users WHERE id = ?1",
                [id.to_string()],
                map_user_row,
            )
            .optional()
            .map_err(|e| AppError::Storage(format!("Recherche utilisateur par ID échouée : {e}")))?;

        Ok(row.map(|(profile, _)| profile))
    }

    fn update_last_login(&self, user_id: Uuid) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE users SET last_login_at = ?1, updated_at = ?1 WHERE id = ?2",
            params![now_str, user_id.to_string()],
        )
        .map_err(|e| AppError::Storage(format!("Mise à jour last_login échouée : {e}")))?;
        self.persist_locked(&conn)?;
        Ok(())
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
        let conn = self.lock_conn()?;
        let id = Uuid::new_v4().to_string();
        let now_str = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, before_json, after_json, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![
                id,
                actor_id.map(|u| u.to_string()),
                action,
                entity_type,
                entity_id,
                before_json,
                after_json,
                now_str,
            ],
        )
        .map_err(|e| AppError::Storage(format!("Écriture du journal d'audit échouée : {e}")))?;
        self.persist_locked(&conn)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::security::password::hash_password;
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
                    password_hash: hash,
                    global_role: GlobalRole::Admin,
                    avatar_color: "#4F46E5".into(),
                    locale: "fr".into(),
                })
                .expect("create user");
            assert_eq!(user.global_role, GlobalRole::Admin);
        }

        // Vérifie qu'aucune donnée en clair ni en-tête SQLite n'apparaît sur disque
        let raw_on_disk = fs::read(&path).expect("read vault file");
        assert!(raw_on_disk.starts_with(b"NXPM"));
        assert!(!raw_on_disk.windows(15).any(|w| w == b"SQLite format 3"));
        assert!(!raw_on_disk.windows(19).any(|w| w == b"admin@nexuspm.local"));

        // Réouverture avec la bonne clé
        let reopened = SqliteEncryptedStore::open(path.clone(), key).expect("reopen");
        assert_eq!(reopened.count_users().expect("count 1"), 1);
        let found = reopened
            .find_user_by_email("ADMIN@NEXUSPM.LOCAL")
            .expect("find")
            .expect("some user");
        assert_eq!(found.profile.display_name, "Chef de Projet");

        // Réouverture avec une mauvaise clé -> échec garanti
        let wrong_key = MasterKey::generate();
        assert!(SqliteEncryptedStore::open(path, wrong_key).is_err());
    }
}
