use crate::domain::error::{AppError, AppResult};
use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::password_hash::rand_core::RngCore;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use zeroize::Zeroize;

const VAULT_MAGIC: &[u8; 4] = b"NXPM";
const VAULT_VERSION: u8 = 1;
const NONCE_LEN: usize = 12;
const HEADER_LEN: usize = 4 + 1 + NONCE_LEN;
const VAULT_AAD: &[u8] = b"NXPM-AES256-GCM-V1";

/// Clé maître 256 bits effacée automatiquement de la RAM à la destruction (`Drop`).
#[derive(Clone)]
pub struct MasterKey([u8; 32]);

impl Drop for MasterKey {
    fn drop(&mut self) {
        self.0.zeroize();
    }
}

impl MasterKey {
    pub fn generate() -> Self {
        let mut bytes = [0u8; 32];
        OsRng.fill_bytes(&mut bytes);
        Self(bytes)
    }

    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }

    pub fn to_base64(&self) -> String {
        BASE64.encode(self.0)
    }

    pub fn from_base64(encoded: &str) -> AppResult<Self> {
        let decoded = BASE64
            .decode(encoded.trim())
            .map_err(|e| AppError::Storage(format!("Clé maître Base64 invalide : {e}")))?;
        let bytes: [u8; 32] = decoded
            .try_into()
            .map_err(|_| AppError::Storage("La clé maître doit faire exactement 32 octets.".into()))?;
        Ok(Self(bytes))
    }
}

/// Chiffre un buffer avec AES-256-GCM et un nonce CSPRNG unique de 96 bits.
pub fn encrypt_bytes(key: &MasterKey, plaintext: &[u8]) -> AppResult<Vec<u8>> {
    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|e| AppError::Internal(format!("Initialisation AES-256-GCM impossible : {e}")))?;

    let mut nonce_bytes = [0u8; NONCE_LEN];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(
            nonce,
            Payload {
                msg: plaintext,
                aad: VAULT_AAD,
            },
        )
        .map_err(|e| AppError::Storage(format!("Échec du chiffrement AES-256-GCM : {e}")))?;

    let mut out = Vec::with_capacity(HEADER_LEN + ciphertext.len());
    out.extend_from_slice(VAULT_MAGIC);
    out.push(VAULT_VERSION);
    out.extend_from_slice(&nonce_bytes);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

/// Déchiffre et vérifie l'authenticité GCM d'un coffre binaire NexusPM.
pub fn decrypt_bytes(key: &MasterKey, envelope: &[u8]) -> AppResult<Vec<u8>> {
    if envelope.len() < HEADER_LEN + 16 {
        return Err(AppError::Storage(
            "Fichier de base chiffrée trop court ou corrompu.".into(),
        ));
    }

    if &envelope[0..4] != VAULT_MAGIC {
        return Err(AppError::Storage(
            "Signature de coffre NexusPM invalide.".into(),
        ));
    }

    let version = envelope[4];
    if version != VAULT_VERSION {
        return Err(AppError::Storage(format!(
            "Version de coffre non supportée : {version}"
        )));
    }

    let nonce = Nonce::from_slice(&envelope[5..HEADER_LEN]);
    let ciphertext = &envelope[HEADER_LEN..];

    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|e| AppError::Internal(format!("Initialisation AES-256-GCM impossible : {e}")))?;

    cipher
        .decrypt(
            nonce,
            Payload {
                msg: ciphertext,
                aad: VAULT_AAD,
            },
        )
        .map_err(|_| {
            AppError::Storage(
                "Impossible de déchiffrer la base locale : clé invalide ou fichier altéré.".into(),
            )
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrips_aes256_gcm_with_unique_nonces() {
        let key = MasterKey::generate();
        let data = b"SQLite format 3\0donnees sensibles NexusPM";
        let c1 = encrypt_bytes(&key, data).expect("encrypt 1");
        let c2 = encrypt_bytes(&key, data).expect("encrypt 2");

        assert_ne!(c1, c2);
        assert!(!c1.windows(6).any(|w| w == b"SQLite"));

        let plain = decrypt_bytes(&key, &c1).expect("decrypt");
        assert_eq!(plain, data);
    }

    #[test]
    fn detects_wrong_key_and_tampering() {
        let key1 = MasterKey::generate();
        let key2 = MasterKey::generate();
        let mut encrypted = encrypt_bytes(&key1, b"secret").expect("encrypt");

        assert!(decrypt_bytes(&key2, &encrypted).is_err());

        let last = encrypted.len() - 1;
        encrypted[last] ^= 0xFF;
        assert!(decrypt_bytes(&key1, &encrypted).is_err());
    }
}
