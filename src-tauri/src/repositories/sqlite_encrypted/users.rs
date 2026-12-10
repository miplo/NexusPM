use super::{
    global_role_str, parse_dt_col, parse_global_role, parse_uuid_col, SqliteEncryptedStore,
};
use crate::domain::audit::{AuditLogEntry, AuditLogFilter};
use crate::domain::error::{AppError, AppResult};
use crate::domain::user::{CreateUserInput, UpdateUserInput, UserProfile, UserRecord};
use chrono::Utc;
use rusqlite::{params, OptionalExtension};
use uuid::Uuid;

const USER_SELECT_COLS: &str = "id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at, first_name, last_name, phone, organization, job_title, department, notes";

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
    let first_name: String = row.get(10)?;
    let last_name: String = row.get(11)?;
    let phone: String = row.get(12)?;
    let organization: String = row.get(13)?;
    let job_title: String = row.get(14)?;
    let department: String = row.get(15)?;
    let notes: String = row.get(16)?;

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
            first_name,
            last_name,
            phone,
            organization,
            job_title,
            department,
            notes,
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
        let sql = format!(
            "SELECT {USER_SELECT_COLS} FROM users ORDER BY display_name COLLATE NOCASE ASC"
        );
        let mut stmt = conn
            .prepare(&sql)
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
            "INSERT INTO users (id, email, display_name, first_name, last_name, phone, organization, job_title, department, notes, password_hash, global_role, is_active, avatar_color, locale, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 1, ?13, ?14, ?15, ?16)",
            params![
                id.to_string(),
                email,
                input.display_name.trim(),
                input.first_name.trim(),
                input.last_name.trim(),
                input.phone.trim(),
                input.organization.trim(),
                input.job_title.trim(),
                input.department.trim(),
                input.notes.trim(),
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
            first_name: input.first_name.trim().to_string(),
            last_name: input.last_name.trim().to_string(),
            phone: input.phone.trim().to_string(),
            organization: input.organization.trim().to_string(),
            job_title: input.job_title.trim().to_string(),
            department: input.department.trim().to_string(),
            notes: input.notes.trim().to_string(),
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
                 SET display_name = ?1, first_name = ?2, last_name = ?3, phone = ?4, organization = ?5, job_title = ?6, department = ?7, notes = ?8, global_role = ?9, is_active = ?10, avatar_color = ?11, locale = ?12, updated_at = ?13
                 WHERE id = ?14",
                params![
                    input.display_name.trim(),
                    input.first_name.trim(),
                    input.last_name.trim(),
                    input.phone.trim(),
                    input.organization.trim(),
                    input.job_title.trim(),
                    input.department.trim(),
                    input.notes.trim(),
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

        let sql = format!("SELECT {USER_SELECT_COLS} FROM users WHERE id = ?1");
        let (profile, _) = conn
            .query_row(&sql, [user_id.to_string()], map_user_row)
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
        let sql = format!("SELECT {USER_SELECT_COLS} FROM users WHERE email = ?1");
        let row = conn
            .query_row(&sql, [email.trim().to_lowercase()], map_user_row)
            .optional()
            .map_err(|e| AppError::Storage(format!("Recherche utilisateur par email échouée : {e}")))?;

        Ok(row.map(|(profile, password_hash)| UserRecord {
            profile,
            password_hash,
        }))
    }

    pub(super) fn users_find_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>> {
        let conn = self.lock_conn()?;
        let sql = format!("SELECT {USER_SELECT_COLS} FROM users WHERE id = ?1");
        let row = conn
            .query_row(&sql, [id.to_string()], map_user_row)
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

    pub(super) fn audit_list(&self, filter: &AuditLogFilter) -> AppResult<Vec<AuditLogEntry>> {
        let conn = self.lock_conn()?;
        let limit = filter.limit.unwrap_or(200).min(2000) as i64;
        let entity_type = filter
            .entity_type
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("");
        let action_prefix = filter
            .action_prefix
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("{s}%"))
            .unwrap_or_default();
        let search_pattern = filter
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("%{}%", s.to_lowercase()))
            .unwrap_or_default();

        let mut stmt = conn
            .prepare(
                "SELECT a.id, a.actor_id, u.display_name, u.email, a.action, a.entity_type, a.entity_id, a.before_json, a.after_json, a.created_at
                 FROM audit_logs a
                 LEFT JOIN users u ON u.id = a.actor_id
                 WHERE (?1 = '' OR a.entity_type = ?1)
                   AND (?2 = '' OR a.action LIKE ?2)
                   AND (?3 = '' OR LOWER(a.action) LIKE ?3 OR LOWER(a.entity_id) LIKE ?3 OR LOWER(COALESCE(a.after_json, '')) LIKE ?3 OR LOWER(COALESCE(u.display_name, '')) LIKE ?3)
                 ORDER BY a.created_at DESC
                 LIMIT ?4",
            )
            .map_err(|e| AppError::Storage(format!("Lecture journal d'audit échouée : {e}")))?;

        let rows = stmt
            .query_map(
                params![entity_type, action_prefix, search_pattern, limit],
                |r| {
                    let actor_str: Option<String> = r.get(1)?;
                    let actor_id = match actor_str {
                        Some(s) => Some(parse_uuid_col(1, &s)?),
                        None => None,
                    };
                    Ok(AuditLogEntry {
                        id: parse_uuid_col(0, &r.get::<_, String>(0)?)?,
                        actor_id,
                        actor_name: r.get(2)?,
                        actor_email: r.get(3)?,
                        action: r.get(4)?,
                        entity_type: r.get(5)?,
                        entity_id: r.get(6)?,
                        before_json: r.get(7)?,
                        after_json: r.get(8)?,
                        created_at: parse_dt_col(9, &r.get::<_, String>(9)?)?,
                    })
                },
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| AppError::Storage(e.to_string()))?);
        }
        Ok(list)
    }
}
