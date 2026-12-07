use crate::domain::error::{AppError, AppResult};
use crate::security::crypto::MasterKey;
use keyring::{Entry, Error as KeyringError};

const SERVICE_NAME: &str = "com.miplo.nexuspm";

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
