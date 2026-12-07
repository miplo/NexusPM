use super::{global_role_str, parse_dt, parse_global_role, parse_uuid, PostgresStore};
use crate::domain::audit::{AuditLogEntry, AuditLogFilter};
use crate::domain::error::{AppError, AppResult};
use crate::domain::user::{CreateUserInput, UpdateUserInput, UserProfile, UserRecord};
use chrono::Utc;
use postgres::Row;
use uuid::Uuid;

fn map_user(row: &Row) -> AppResult<(UserProfile, String)> {
    let id = parse_uuid(row.get::<_, &str>(0))?;
    let email: String = row.get(1);
    let display_name: String = row.get(2);
    let password_hash: String = row.get(3);
    let global_role = parse_global_role(row.get::<_, &str>(4))?;
    let is_active: bool = row.get(5);
    let avatar_color: String = row.get(6);
    let locale: String = row.get(7);
    let created_at = parse_dt(row.get::<_, &str>(8))?;
    let last_login_str: Option<String> = row.get(9);
    let last_login_at = match last_login_str {
        Some(s) => Some(parse_dt(&s)?),
        None => None,
    };

    Ok((
        UserProfile {
            id,
            email,
            display_name,
            global_role,
            is_active,
            avatar_color,
            locale,
            created_at,
            last_login_at,
        },
        password_hash,
    ))
}

impl PostgresStore {
    pub(super) fn pg_users_count(&self) -> AppResult<i64> {
        let mut client = self.lock_client()?;
        let row = client
            .query_one("SELECT COUNT(*) FROM users", &[])
            .map_err(|e| AppError::Storage(format!("Comptage utilisateurs PG échoué : {e}")))?;
        Ok(row.get(0))
    }

    pub(super) fn pg_users_count_active_admins(&self) -> AppResult<i64> {
        let mut client = self.lock_client()?;
        let row = client
            .query_one(
                "SELECT COUNT(*) FROM users WHERE global_role = 'ADMIN' AND is_active = TRUE",
                &[],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(row.get(0))
    }

    pub(super) fn pg_users_list(&self) -> AppResult<Vec<UserProfile>> {
        let mut client = self.lock_client()?;
        let rows = client
            .query(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at
                 FROM users ORDER BY LOWER(display_name) ASC",
                &[],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        rows.iter().map(|r| Ok(map_user(r)?.0)).collect()
    }

    pub(super) fn pg_users_create(&self, input: CreateUserInput) -> AppResult<UserProfile> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4();
        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let email = input.email.trim().to_lowercase();
        let name = input.display_name.trim().to_string();

        client
            .execute(
                "INSERT INTO users (id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, $8, $9)",
                &[
                    &id.to_string(),
                    &email,
                    &name,
                    &input.password_hash,
                    &global_role_str(input.global_role),
                    &input.avatar_color,
                    &input.locale,
                    &now_str,
                    &now_str,
                ],
            )
            .map_err(|e| {
                if e.to_string().contains("unique") || e.to_string().contains("23505") {
                    AppError::Validation("Un compte existe déjà avec cette adresse email.".into())
                } else {
                    AppError::Storage(format!("Création utilisateur PG échouée : {e}"))
                }
            })?;

        Ok(UserProfile {
            id,
            email,
            display_name: name,
            global_role: input.global_role,
            is_active: true,
            avatar_color: input.avatar_color,
            locale: input.locale,
            created_at: now,
            last_login_at: None,
        })
    }

    pub(super) fn pg_users_update(
        &self,
        user_id: Uuid,
        input: UpdateUserInput,
    ) -> AppResult<UserProfile> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        let name = input.display_name.trim().to_string();
        let updated = client
            .execute(
                "UPDATE users SET display_name = $1, global_role = $2, is_active = $3, avatar_color = $4, locale = $5, updated_at = $6 WHERE id = $7",
                &[
                    &name,
                    &global_role_str(input.global_role),
                    &input.is_active,
                    &input.avatar_color,
                    &input.locale,
                    &now_str,
                    &user_id.to_string(),
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Utilisateur introuvable.".into()));
        }
        let row = client
            .query_one(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at FROM users WHERE id = $1",
                &[&user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(map_user(&row)?.0)
    }

    pub(super) fn pg_users_update_password(
        &self,
        user_id: Uuid,
        password_hash: String,
    ) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        let updated = client
            .execute(
                "UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3",
                &[&password_hash, &now_str, &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        if updated == 0 {
            return Err(AppError::NotFound("Utilisateur introuvable.".into()));
        }
        Ok(())
    }

    pub(super) fn pg_users_find_by_email(&self, email: &str) -> AppResult<Option<UserRecord>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at
                 FROM users WHERE LOWER(email) = $1",
                &[&email.trim().to_lowercase()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => {
                let (profile, password_hash) = map_user(&r)?;
                Ok(Some(UserRecord {
                    profile,
                    password_hash,
                }))
            }
            None => Ok(None),
        }
    }

    pub(super) fn pg_users_find_by_id(&self, id: Uuid) -> AppResult<Option<UserProfile>> {
        let mut client = self.lock_client()?;
        let row = client
            .query_opt(
                "SELECT id, email, display_name, password_hash, global_role, is_active, avatar_color, locale, created_at, last_login_at
                 FROM users WHERE id = $1",
                &[&id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        match row {
            Some(r) => Ok(Some(map_user(&r)?.0)),
            None => Ok(None),
        }
    }

    pub(super) fn pg_users_update_last_login(&self, user_id: Uuid) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let now_str = Utc::now().to_rfc3339();
        client
            .execute(
                "UPDATE users SET last_login_at = $1, updated_at = $1 WHERE id = $2",
                &[&now_str, &user_id.to_string()],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_audit_record(
        &self,
        actor_id: Option<Uuid>,
        action: &str,
        entity_type: &str,
        entity_id: &str,
        before_json: Option<&str>,
        after_json: Option<&str>,
    ) -> AppResult<()> {
        let mut client = self.lock_client()?;
        let id = Uuid::new_v4().to_string();
        let actor_str = actor_id.map(|u| u.to_string());
        let now_str = Utc::now().to_rfc3339();
        client
            .execute(
                "INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, before_json, after_json, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
                &[
                    &id,
                    &actor_str,
                    &action,
                    &entity_type,
                    &entity_id,
                    &before_json,
                    &after_json,
                    &now_str,
                ],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;
        Ok(())
    }

    pub(super) fn pg_audit_list(&self, filter: &AuditLogFilter) -> AppResult<Vec<AuditLogEntry>> {
        let mut client = self.lock_client()?;
        let limit = filter.limit.unwrap_or(150).min(500) as i64;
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

        let rows = client
            .query(
                "SELECT a.id, a.actor_id, u.display_name, u.email, a.action, a.entity_type, a.entity_id, a.before_json, a.after_json, a.created_at
                 FROM audit_logs a
                 LEFT JOIN users u ON u.id = a.actor_id
                 WHERE ($1 = '' OR a.entity_type = $1)
                   AND ($2 = '' OR a.action LIKE $2)
                   AND ($3 = '' OR LOWER(a.action) LIKE $3 OR LOWER(a.entity_id) LIKE $3 OR LOWER(COALESCE(a.after_json, '')) LIKE $3 OR LOWER(COALESCE(u.display_name, '')) LIKE $3)
                 ORDER BY a.created_at DESC
                 LIMIT $4",
                &[&entity_type, &action_prefix, &search_pattern, &limit],
            )
            .map_err(|e| AppError::Storage(e.to_string()))?;

        let mut list = Vec::with_capacity(rows.len());
        for r in rows {
            let actor_str: Option<String> = r.get(1);
            list.push(AuditLogEntry {
                id: parse_uuid(r.get::<_, &str>(0))?,
                actor_id: match actor_str {
                    Some(s) => Some(parse_uuid(&s)?),
                    None => None,
                },
                actor_name: r.get(2),
                actor_email: r.get(3),
                action: r.get(4),
                entity_type: r.get(5),
                entity_id: r.get(6),
                before_json: r.get(7),
                after_json: r.get(8),
                created_at: parse_dt(r.get::<_, &str>(9))?,
            });
        }
        Ok(list)
    }
}
