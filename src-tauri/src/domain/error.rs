use serde::Serialize;
use thiserror::Error;

/// Erreur métier unifiée sérialisable vers le frontend via le pont IPC Tauri.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("Accès refusé : {0}")]
    Forbidden(String),

    #[error("Authentification requise : {0}")]
    Unauthorized(String),

    #[error("Ressource introuvable : {0}")]
    NotFound(String),

    #[error("Données invalides : {0}")]
    Validation(String),

    #[error("Erreur de stockage : {0}")]
    Storage(String),

    #[error("Erreur interne : {0}")]
    Internal(String),
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SerializedError {
    code: &'static str,
    message: String,
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let code = match self {
            Self::Forbidden(_) => "FORBIDDEN",
            Self::Unauthorized(_) => "UNAUTHORIZED",
            Self::NotFound(_) => "NOT_FOUND",
            Self::Validation(_) => "VALIDATION_ERROR",
            Self::Storage(_) => "STORAGE_ERROR",
            Self::Internal(_) => "INTERNAL_ERROR",
        };

        SerializedError {
            code,
            message: self.to_string(),
        }
        .serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;
