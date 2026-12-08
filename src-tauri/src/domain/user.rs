use crate::domain::rbac::GlobalRole;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Représentation sécurisée d'un compte utilisateur exposée au frontend (sans hash de mot de passe).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserProfile {
    pub id: Uuid,
    pub email: String,
    pub display_name: String,
    pub first_name: String,
    pub last_name: String,
    pub phone: String,
    pub organization: String,
    pub job_title: String,
    pub department: String,
    pub notes: String,
    pub global_role: GlobalRole,
    pub is_active: bool,
    pub avatar_color: String,
    pub locale: String,
    pub created_at: DateTime<Utc>,
    pub last_login_at: Option<DateTime<Utc>>,
}

/// Enregistrement complet côté backend incluant l'empreinte Argon2id.
#[derive(Debug, Clone)]
pub struct UserRecord {
    pub profile: UserProfile,
    pub password_hash: String,
}

#[derive(Debug, Clone)]
pub struct CreateUserInput {
    pub email: String,
    pub display_name: String,
    pub first_name: String,
    pub last_name: String,
    pub phone: String,
    pub organization: String,
    pub job_title: String,
    pub department: String,
    pub notes: String,
    pub password_hash: String,
    pub global_role: GlobalRole,
    pub avatar_color: String,
    pub locale: String,
}

#[derive(Debug, Clone)]
pub struct UpdateUserInput {
    pub display_name: String,
    pub first_name: String,
    pub last_name: String,
    pub phone: String,
    pub organization: String,
    pub job_title: String,
    pub department: String,
    pub notes: String,
    pub global_role: GlobalRole,
    pub is_active: bool,
    pub avatar_color: String,
    pub locale: String,
}
