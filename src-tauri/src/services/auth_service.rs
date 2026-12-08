use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::GlobalRole;
use crate::domain::user::{CreateUserInput, UserProfile};
use crate::repositories::datastore::DataStore;
use crate::security::password::{hash_password, verify_password};
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupFirstAdminRequest {
    pub email: String,
    pub display_name: String,
    pub password: String,
    pub confirm_password: String,
    pub locale: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

fn validate_email(email: &str) -> AppResult<String> {
    let normalized = email.trim().to_lowercase();
    let mut parts = normalized.split('@');
    let local = parts.next().unwrap_or_default();
    let domain = parts.next().unwrap_or_default();
    let extra = parts.next();

    if local.is_empty() || domain.is_empty() || !domain.contains('.') || extra.is_some() {
        return Err(AppError::Validation("Adresse email invalide.".into()));
    }
    Ok(normalized)
}

/// Crée le tout premier compte Administrateur global lorsque la base ne contient aucun utilisateur.
pub fn setup_first_admin(
    store: &dyn DataStore,
    req: SetupFirstAdminRequest,
) -> AppResult<UserProfile> {
    if store.count_users()? > 0 {
        return Err(AppError::Forbidden(
            "Un compte administrateur existe déjà dans cette base.".into(),
        ));
    }

    let email = validate_email(&req.email)?;
    let display_name = req.display_name.trim().to_string();
    if display_name.chars().count() < 2 {
        return Err(AppError::Validation(
            "Le nom complet doit contenir au moins 2 caractères.".into(),
        ));
    }

    if req.password != req.confirm_password {
        return Err(AppError::Validation(
            "Les mots de passe ne correspondent pas.".into(),
        ));
    }

    let password_hash = hash_password(&req.password)?;
    let locale = req
        .locale
        .filter(|l| l == "fr" || l == "en")
        .unwrap_or_else(|| "fr".to_string());

    let mut name_parts = display_name.splitn(2, ' ');
    let first_name = name_parts.next().unwrap_or_default().to_string();
    let last_name = name_parts.next().unwrap_or_default().to_string();

    let user = store.create_user(CreateUserInput {
        email,
        display_name,
        first_name,
        last_name,
        phone: String::new(),
        organization: String::new(),
        job_title: String::new(),
        department: String::new(),
        notes: String::new(),
        password_hash,
        global_role: GlobalRole::Admin,
        avatar_color: "#4F46E5".into(),
        locale,
    })?;

    store.update_last_login(user.id)?;
    let _ = store.record_audit_log(
        Some(user.id),
        "auth.first_admin_created",
        "user",
        &user.id.to_string(),
        None,
        Some(&format!(r#"{{"email":"{}","role":"ADMIN"}}"#, user.email)),
    );

    store
        .find_user_by_id(user.id)?
        .ok_or_else(|| AppError::Internal("Utilisateur nouvellement créé introuvable.".into()))
}

/// Authentifie un utilisateur existant par email + mot de passe Argon2id.
pub fn login(store: &dyn DataStore, req: LoginRequest) -> AppResult<UserProfile> {
    let email = req.email.trim().to_lowercase();
    if email.is_empty() || req.password.is_empty() {
        return Err(AppError::Validation(
            "Veuillez renseigner votre email et votre mot de passe.".into(),
        ));
    }

    let Some(record) = store.find_user_by_email(&email)? else {
        return Err(AppError::Unauthorized("Email ou mot de passe incorrect.".into()));
    };

    let valid = verify_password(&req.password, &record.password_hash)?;
    if !valid {
        return Err(AppError::Unauthorized("Email ou mot de passe incorrect.".into()));
    }

    if !record.profile.is_active {
        return Err(AppError::Forbidden(
            "Ce compte a été désactivé par un administrateur.".into(),
        ));
    }

    store.update_last_login(record.profile.id)?;
    let _ = store.record_audit_log(
        Some(record.profile.id),
        "auth.login",
        "user",
        &record.profile.id.to_string(),
        None,
        None,
    );

    store
        .find_user_by_id(record.profile.id)?
        .ok_or_else(|| AppError::Internal("Utilisateur introuvable après connexion.".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
    use crate::security::crypto::MasterKey;
    use tempfile::tempdir;

    #[test]
    fn first_admin_setup_and_login_flow() {
        let dir = tempdir().expect("tempdir");
        let store =
            SqliteEncryptedStore::open(dir.path().join("test.nxdb"), MasterKey::generate())
                .expect("open");

        let admin = setup_first_admin(
            &store,
            SetupFirstAdminRequest {
                email: "chef@nexuspm.fr".into(),
                display_name: "Chef de Projet".into(),
                password: "SuperPassword123!".into(),
                confirm_password: "SuperPassword123!".into(),
                locale: Some("fr".into()),
            },
        )
        .expect("setup admin");

        assert_eq!(admin.global_role, GlobalRole::Admin);
        assert!(admin.last_login_at.is_some());

        // Impossible de relancer l'assistant 1er Admin une deuxième fois
        let duplicate = setup_first_admin(
            &store,
            SetupFirstAdminRequest {
                email: "other@nexuspm.fr".into(),
                display_name: "Intruder".into(),
                password: "SuperPassword123!".into(),
                confirm_password: "SuperPassword123!".into(),
                locale: None,
            },
        );
        assert!(matches!(duplicate, Err(AppError::Forbidden(_))));

        // Connexion valide
        let logged = login(
            &store,
            LoginRequest {
                email: "CHEF@NEXUSPM.FR".into(),
                password: "SuperPassword123!".into(),
            },
        )
        .expect("login ok");
        assert_eq!(logged.id, admin.id);

        // Mauvais mot de passe refusé
        let bad = login(
            &store,
            LoginRequest {
                email: "chef@nexuspm.fr".into(),
                password: "WrongPassword!".into(),
            },
        );
        assert!(matches!(bad, Err(AppError::Unauthorized(_))));
    }
}
