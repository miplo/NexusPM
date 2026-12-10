use crate::domain::error::{AppError, AppResult};
use crate::security::crypto::MasterKey;
use keyring::{Entry, Error as KeyringError};

const SERVICE_NAME: &str = "com.miplo.nexuspm";
const AI_KEYRING_SERVICE: &str = "nexuspm";
const AI_KEYRING_ACCOUNT: &str = "ai-api-key";

fn account_name(vault_id: &str) -> String {
    format!("local-vault-key:{vault_id}")
}

/// Récupère ou crée la clé maître AES-256 dans le Gestionnaire d'identifiants Windows.
pub fn get_or_create_local_vault_key(vault_id: &str) -> AppResult<MasterKey> {
    let entry = Entry::new(SERVICE_NAME, &account_name(vault_id))
        .map_err(|e| AppError::Storage(format!("Accès au Windows Credential Manager refusé : {e}")))?;

    match entry.get_password() {
        Ok(encoded) => MasterKey::from_base64(&encoded),
        Err(KeyringError::NoEntry) => {
            let key = MasterKey::generate();
            entry.set_password(&key.to_base64()).map_err(|e| {
                AppError::Storage(format!(
                    "Impossible d'enregistrer la clé dans Windows Credential Manager : {e}"
                ))
            })?;
            Ok(key)
        }
        Err(e) => Err(AppError::Storage(format!(
            "Erreur lors de la lecture de la clé dans Windows Credential Manager : {e}"
        ))),
    }
}

/// Supprime la clé d'un coffre local du Gestionnaire d'identifiants Windows.
pub fn delete_local_vault_key(vault_id: &str) -> AppResult<()> {
    let entry = Entry::new(SERVICE_NAME, &account_name(vault_id))
        .map_err(|e| AppError::Storage(format!("Accès au Windows Credential Manager refusé : {e}")))?;

    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Storage(format!(
            "Impossible de supprimer la clé du Credential Manager : {e}"
        ))),
    }
}

/// Enregistre la clé API du fournisseur IA exclusivement dans le Gestionnaire d'identifiants Windows
/// (`Entry::new("nexuspm", "ai-api-key")`). Aucune clé n'est jamais stockée en BDD ni en JSON.
pub fn save_ai_api_key(api_key: &str) -> AppResult<()> {
    let trimmed = api_key.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("La clé API IA ne peut pas être vide.".into()));
    }
    let entry = Entry::new(AI_KEYRING_SERVICE, AI_KEYRING_ACCOUNT).map_err(|e| {
        AppError::Storage(format!("Accès au Windows Credential Manager refusé : {e}"))
    })?;
    entry.set_password(trimmed).map_err(|e| {
        AppError::Storage(format!(
            "Impossible d'enregistrer la clé API IA dans Windows Credential Manager : {e}"
        ))
    })
}

/// Lit la clé API IA depuis le Gestionnaire d'identifiants Windows (côté Rust uniquement).
pub fn load_ai_api_key() -> AppResult<Option<String>> {
    let entry = Entry::new(AI_KEYRING_SERVICE, AI_KEYRING_ACCOUNT).map_err(|e| {
        AppError::Storage(format!("Accès au Windows Credential Manager refusé : {e}"))
    })?;
    match entry.get_password() {
        Ok(secret) if !secret.trim().is_empty() => Ok(Some(secret)),
        Ok(_) | Err(KeyringError::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Storage(format!(
            "Lecture de la clé API IA depuis Windows Credential Manager échouée : {e}"
        ))),
    }
}

/// Indique si une clé API IA est présente dans Windows Credential Manager sans jamais la lire en clair vers le frontend.
pub fn has_ai_api_key() -> bool {
    matches!(load_ai_api_key(), Ok(Some(_)))
}

/// Supprime la clé API IA du Gestionnaire d'identifiants Windows.
pub fn delete_ai_api_key() -> AppResult<()> {
    let entry = Entry::new(AI_KEYRING_SERVICE, AI_KEYRING_ACCOUNT).map_err(|e| {
        AppError::Storage(format!("Accès au Windows Credential Manager refusé : {e}"))
    })?;
    match entry.delete_credential() {
        Ok(()) | Err(KeyringError::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Storage(format!(
            "Suppression de la clé API IA du Credential Manager échouée : {e}"
        ))),
    }
}
