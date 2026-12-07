use super::{
    global_role_str, parse_dt_col, parse_global_role, parse_uuid_col, SqliteEncryptedStore,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::user::{CreateUserInput, UpdateUserInput, UserProfile, UserRecord};
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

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

    let id = parse_uuid_col(0, &id_str)?;
    let global_role = parse_global_role(&role_str).map_err(|e| {
        rusqlite::Error::FromSqlConversionFailure(4, rusqlite::types::Type::Text, Box::new(e))
    })?;
    let created_at = parse_dt_col(8, &created_str)?;
    let last_login_at = match last_login_str {
        Some(s) => Some(parse_dt_col(9, &s)?),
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

impl SqliteEncryptedStore {
    pub(super) fn users_count(&self) -> AppResult<i64> {
        let conn = self.lock_conn()?;
        conn.query_row("SELECT COUNT(*) FROM users", [], |r| r.get(0))
            .map_err(|e| AppError::Storage(format!("Comptage utilisateurs échoué : {e}")))
    }

    pub(super) fn users_count_active_admins(&self) -> AppResult<i64> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT COUNT(*) FROM users WHERE global_role = 'ADMIN' AND is_active = 1",
            [],
            |r| r.get(0),
        )
        .map_err(|e| AppError::Storage(format!("Comptage administrateurs actifs échoué : {e}")))
    }

    pub(super) fn users_list(&self) -> AppResult<Vec<UserProfile>> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at
                 FROM users ORDER BY display_name COLLATE NOCASE ASC",
            )
            .map_err(|e| AppError::Storage(format!("Liste utilisateurs échouée : {e}")))?;

        let rows = stmt
            .query_map([], map_user_row)
            .map_err(|e| AppError::Storage(format!("Lecture liste utilisateurs échouée : {e}")))?;

        let mut list = Vec::new();
        for row in rows {
            let (profile, _) =
                row.map_err(|e| AppError::Storage(format!("Décodage utilisateur échoué : {e}")))?;
            list.push(profile);
        }
        Ok(list)
    }

    pub(super) fn users_create(&self, input: CreateUserInput) -> AppResult<UserProfile> {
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

    pub(super) fn users_update(
        &self,
        user_id: Uuid,
        input: UpdateUserInput,
    ) -> AppResult<UserProfile> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE users
                 SET display_name = ?1, global_role = ?2, is_active = ?3, avatar_color = ?4, locale = ?5, updated_at = ?6
                 WHERE id = ?7",
                params![
                    input.display_name.trim(),
                    global_role_str(input.global_role),
                    if input.is_active { 1 } else { 0 },
                    input.avatar_color,
                    input.locale,
                    now_str,
                    user_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour utilisateur échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Utilisateur introuvable.".into()));
        }

        let (profile, _) = conn
            .query_row(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at
                 FROM users WHERE id = ?1",
                [user_id.to_string()],
                map_user_row,
            )
            .map_err(|e| AppError::Storage(format!("Relecture utilisateur échouée : {e}")))?;

        self.persist_locked(&conn)?;
        Ok(profile)
    }

    pub(super) fn users_update_password(
        &self,
        user_id: Uuid,
        password_hash: String,
    ) -> AppResult<()> {
        let conn = self.lock_conn()?;
        let now_str = Utc::now().to_rfc3339();
        let updated = conn
            .execute(
                "UPDATE users SET password_hash = ?1, updated_at = ?2 WHERE id = ?3",
                params![password_hash, now_str, user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(format!("Mise à jour mot de passe échouée : {e}")))?;

        if updated == 0 {
            return Err(AppError::NotFound("Utilisateur introuvable.".into()));
        }

        self.persist_locked(&conn)?;
        Ok(())
    }

    pub(super) fn users_find_by_email(&self, email: &str) -> AppResult<Option<UserRecord>> {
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

    pub(super) fn users_find_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>> {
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

    pub(super) fn users_update_last_login(&self, user_id: Uuid) -> AppResult<()> {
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

    pub(super) fn audit_record(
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
