use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::GlobalRole;
use crate::domain::user::{CreateUserInput, UpdateUserInput, UserProfile};
use crate::repositories::datastore::DataStore;
use crate::security::password::hash_password;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminCreateUserRequest {
    pub email: String,
    pub display_name: String,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub organization: Option<String>,
    #[serde(default)]
    pub job_title: Option<String>,
    #[serde(default)]
    pub department: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    pub password: String,
    pub global_role: GlobalRole,
    pub avatar_color: Option<String>,
    pub locale: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminUpdateUserRequest {
    pub user_id: Uuid,
    pub display_name: String,
    #[serde(default)]
    pub first_name: Option<String>,
    #[serde(default)]
    pub last_name: Option<String>,
    #[serde(default)]
    pub phone: Option<String>,
    #[serde(default)]
    pub organization: Option<String>,
    #[serde(default)]
    pub job_title: Option<String>,
    #[serde(default)]
    pub department: Option<String>,
    #[serde(default)]
    pub notes: Option<String>,
    pub global_role: GlobalRole,
    pub is_active: bool,
    pub avatar_color: String,
    pub locale: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminResetPasswordRequest {
    pub user_id: Uuid,
    pub new_password: String,
}

fn require_admin(actor: &UserProfile) -> AppResult<()> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Action réservée aux administrateurs globaux.".into(),
        ));
    }
    Ok(())
}

fn validate_email(email: &str) -> AppResult<String> {
    let normalized = email.trim().to_lowercase();
    let mut parts = normalized.split('@');
    let local = parts.next().unwrap_or_default();
    let domain = parts.next().unwrap_or_default();
    if local.is_empty() || domain.is_empty() || !domain.contains('.') || parts.next().is_some() {
        return Err(AppError::Validation("Adresse email invalide.".into()));
    }
    Ok(normalized)
}

pub fn list_users(store: &dyn DataStore, actor: &UserProfile) -> AppResult<Vec<UserProfile>> {
    require_admin(actor)?;
    store.list_users()
}

/// Annuaire minimal des comptes actifs pour les sélecteurs de membres/assignation.
pub fn list_active_directory(store: &dyn DataStore) -> AppResult<Vec<UserProfile>> {
    Ok(store
        .list_users()?
        .into_iter()
        .filter(|u| u.is_active)
        .collect())
}

pub fn create_user(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: AdminCreateUserRequest,
) -> AppResult<UserProfile> {
    require_admin(actor)?;

    let email = validate_email(&req.email)?;
    let first_name = req.first_name.unwrap_or_default().trim().to_string();
    let last_name = req.last_name.unwrap_or_default().trim().to_string();
    let combined = format!("{first_name} {last_name}").trim().to_string();
    let display_name = if !req.display_name.trim().is_empty() {
        req.display_name.trim().to_string()
    } else {
        combined
    };
    if display_name.chars().count() < 2 {
        return Err(AppError::Validation(
            "Le nom complet doit contenir au moins 2 caractères.".into(),
        ));
    }

    let password_hash = hash_password(&req.password)?;
    let avatar_color = req
        .avatar_color
        .filter(|c| !c.trim().is_empty())
        .unwrap_or_else(|| "#6366F1".into());
    let locale = req
        .locale
        .filter(|l| l == "fr" || l == "en")
        .unwrap_or_else(|| "fr".into());

    let user = store.create_user(CreateUserInput {
        email,
        display_name,
        first_name,
        last_name,
        phone: req.phone.unwrap_or_default().trim().to_string(),
        organization: req.organization.unwrap_or_default().trim().to_string(),
        job_title: req.job_title.unwrap_or_default().trim().to_string(),
        department: req.department.unwrap_or_default().trim().to_string(),
        notes: req.notes.unwrap_or_default().trim().to_string(),
        password_hash,
        global_role: req.global_role,
        avatar_color,
        locale,
    })?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "admin.user_created",
        "user",
        &user.id.to_string(),
        None,
        Some(&format!(r#"{{"email":"{}"}}"#, user.email)),
    );

    Ok(user)
}

pub fn update_user(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: AdminUpdateUserRequest,
) -> AppResult<UserProfile> {
    require_admin(actor)?;

    let existing = store
        .find_user_by_id(req.user_id)?
        .ok_or_else(|| AppError::NotFound("Utilisateur introuvable.".into()))?;

    let first_name = req
        .first_name
        .map(|v| v.trim().to_string())
        .unwrap_or_else(|| existing.first_name.clone());
    let last_name = req
        .last_name
        .map(|v| v.trim().to_string())
        .unwrap_or_else(|| existing.last_name.clone());
    let combined = format!("{first_name} {last_name}").trim().to_string();
    let display_name = if !req.display_name.trim().is_empty() {
        req.display_name.trim().to_string()
    } else if !combined.is_empty() {
        combined
    } else {
        existing.display_name.clone()
    };
    if display_name.chars().count() < 2 {
        return Err(AppError::Validation(
            "Le nom complet doit contenir au moins 2 caractères.".into(),
        ));
    }

    // Protection contre l'auto-désactivation ou l'auto-rétrogradation
    if req.user_id == actor.id {
        if !req.is_active {
            return Err(AppError::Validation(
                "Impossible de désactiver votre propre compte administrateur.".into(),
            ));
        }
        if req.global_role != GlobalRole::Admin {
            return Err(AppError::Validation(
                "Impossible de rétrograder votre propre rôle administrateur.".into(),
            ));
        }
    }

    // Protection contre la perte du dernier administrateur actif
    let removing_admin = existing.global_role == GlobalRole::Admin
        && existing.is_active
        && (req.global_role != GlobalRole::Admin || !req.is_active);
    if removing_admin && store.count_active_admins()? <= 1 {
        return Err(AppError::Validation(
            "Impossible de désactiver ou rétrograder le dernier administrateur actif.".into(),
        ));
    }

    let updated = store.update_user(
        req.user_id,
        UpdateUserInput {
            display_name,
            first_name,
            last_name,
            phone: req
                .phone
                .map(|v| v.trim().to_string())
                .unwrap_or_else(|| existing.phone.clone()),
            organization: req
                .organization
                .map(|v| v.trim().to_string())
                .unwrap_or_else(|| existing.organization.clone()),
            job_title: req
                .job_title
                .map(|v| v.trim().to_string())
                .unwrap_or_else(|| existing.job_title.clone()),
            department: req
                .department
                .map(|v| v.trim().to_string())
                .unwrap_or_else(|| existing.department.clone()),
            notes: req
                .notes
                .map(|v| v.trim().to_string())
                .unwrap_or_else(|| existing.notes.clone()),
            global_role: req.global_role,
            is_active: req.is_active,
            avatar_color: req.avatar_color,
            locale: if req.locale == "en" {
                "en".into()
            } else {
                "fr".into()
            },
        },
    )?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "admin.user_updated",
        "user",
        &updated.id.to_string(),
        None,
        Some(&format!(
            r#"{{"isActive":{},"globalRole":"{:?}"}}"#,
            updated.is_active, updated.global_role
        )),
    );

    Ok(updated)
}

pub fn reset_password(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: AdminResetPasswordRequest,
) -> AppResult<()> {
    require_admin(actor)?;
    let hash = hash_password(&req.new_password)?;
    store.update_user_password(req.user_id, hash)?;
    let _ = store.record_audit_log(
        Some(actor.id),
        "admin.password_reset",
        "user",
        &req.user_id.to_string(),
        None,
        None,
    );
    Ok(())
}
