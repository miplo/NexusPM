use crate::domain::error::{AppError, AppResult};
use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;

pub const MIN_PASSWORD_LENGTH: usize = 8;

/// Valide la complexité minimale puis hache un mot de passe avec Argon2id et un sel aléatoire.
pub fn hash_password(plain: &str) -> AppResult<String> {
    if plain.chars().count() < MIN_PASSWORD_LENGTH {
        return Err(AppError::Validation(format!(
            "Le mot de passe doit contenir au moins {MIN_PASSWORD_LENGTH} caractères."
        )));
    }

    let salt = SaltString::generate(&mut OsRng);
    let argon2 = Argon2::default();
    let hash = argon2
        .hash_password(plain.as_bytes(), &salt)
        .map_err(|e| AppError::Internal(format!("Échec du hachage Argon2id : {e}")))?;

    Ok(hash.to_string())
}

/// Vérifie un mot de passe en clair contre son empreinte PHC Argon2id.
pub fn verify_password(plain: &str, phc_hash: &str) -> AppResult<bool> {
    let parsed = PasswordHash::new(phc_hash)
        .map_err(|e| AppError::Internal(format!("Empreinte Argon2id invalide : {e}")))?;
    Ok(Argon2::default()
        .verify_password(plain.as_bytes(), &parsed)
        .is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_and_verifies_password_with_random_salts() {
        let h1 = hash_password("NexusPM!2026").expect("hash 1");
        let h2 = hash_password("NexusPM!2026").expect("hash 2");
        assert_ne!(h1, h2);
        assert!(h1.starts_with("$argon2id$"));
        assert!(verify_password("NexusPM!2026", &h1).expect("verify ok"));
        assert!(!verify_password("MauvaisMotDePasse", &h1).expect("verify wrong"));
    }

    #[test]
    fn rejects_short_password() {
        let err = hash_password("1234567").unwrap_err();
        assert!(matches!(err, AppError::Validation(_)));
    }
}
