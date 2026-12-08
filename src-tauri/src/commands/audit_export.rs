use crate::domain::audit::{AuditLogEntry, AuditLogFilter, ImportedTaskRow, ProjectExportBundle};
use crate::domain::error::{AppError, AppResult};
use crate::domain::project::Project;
use crate::domain::task::TaskSummary;
use crate::services::audit_export_service;
use crate::AppState;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use directories::UserDirs;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;
use uuid::Uuid;

const MAX_EXPORT_BYTES: usize = 50 * 1024 * 1024;

fn resolve_downloads_dir() -> AppResult<PathBuf> {
    let user_dirs = UserDirs::new().ok_or_else(|| {
        AppError::Storage("Impossible de localiser le dossier utilisateur Windows.".into())
    })?;
    let dir = user_dirs
        .download_dir()
        .or_else(|| user_dirs.document_dir())
        .map(Path::to_path_buf)
        .unwrap_or_else(|| user_dirs.home_dir().to_path_buf());
    fs::create_dir_all(&dir)
        .map_err(|e| AppError::Storage(format!("Impossible de préparer le dossier Téléchargements : {e}")))?;
    Ok(dir)
}

fn sanitize_export_filename(raw: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("nexuspm_export");
    let cleaned: String = base
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' | '\0' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "nexuspm_export".to_string()
    } else {
        trimmed.to_string()
    }
}

fn unique_target_path(dir: &Path, filename: &str) -> PathBuf {
    let initial = dir.join(filename);
    if !initial.exists() {
        return initial;
    }
    let path_obj = Path::new(filename);
    let stem = path_obj
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("nexuspm_export");
    let ext = path_obj.extension().and_then(|e| e.to_str());
    for n in 2..=999 {
        let candidate_name = match ext {
            Some(e) => format!("{stem} ({n}).{e}"),
            None => format!("{stem} ({n})"),
        };
        let candidate = dir.join(candidate_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    initial
}

#[tauri::command]
pub fn list_audit_logs(
    state: State<'_, AppState>,
    filter: Option<AuditLogFilter>,
) -> AppResult<Vec<AuditLogEntry>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    audit_export_service::list_audit_logs(store.as_ref(), &actor, filter.unwrap_or_default())
}

#[tauri::command]
pub fn export_project_json(
    state: State<'_, AppState>,
    project_id: Uuid,
) -> AppResult<ProjectExportBundle> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    audit_export_service::export_project_json(store.as_ref(), &actor, project_id)
}

#[tauri::command]
pub fn import_project_json(
    state: State<'_, AppState>,
    target_space_id: Uuid,
    bundle: ProjectExportBundle,
) -> AppResult<Project> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    audit_export_service::import_project_json(store.as_ref(), &actor, target_space_id, bundle)
}

#[tauri::command]
pub fn import_tasks_batch(
    state: State<'_, AppState>,
    project_id: Uuid,
    rows: Vec<ImportedTaskRow>,
) -> AppResult<Vec<TaskSummary>> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    audit_export_service::import_tasks_batch(store.as_ref(), &actor, project_id, rows)
}

#[tauri::command]
pub fn save_export_file(
    state: State<'_, AppState>,
    file_name: String,
    data_base64: String,
) -> AppResult<String> {
    let _actor = state.require_user()?;
    let bytes = BASE64
        .decode(data_base64.trim())
        .map_err(|_| AppError::Validation("Données d'export Base64 invalides.".into()))?;
    if bytes.len() > MAX_EXPORT_BYTES {
        return Err(AppError::Validation(
            "Le fichier exporté dépasse la limite maximale autorisée (50 Mo).".into(),
        ));
    }
    let dir = resolve_downloads_dir()?;
    let safe_name = sanitize_export_filename(&file_name);
    let target = unique_target_path(&dir, &safe_name);
    fs::write(&target, &bytes)
        .map_err(|e| AppError::Storage(format!("Impossible d'enregistrer le fichier exporté : {e}")))?;
    Ok(target.display().to_string())
}

#[tauri::command]
pub fn reveal_exported_file(state: State<'_, AppState>, path: String) -> AppResult<()> {
    let _actor = state.require_user()?;
    let downloads = resolve_downloads_dir()?
        .canonicalize()
        .map_err(|e| AppError::Storage(format!("Dossier Téléchargements introuvable : {e}")))?;
    let target = PathBuf::from(&path)
        .canonicalize()
        .map_err(|_| AppError::NotFound("Fichier exporté introuvable.".into()))?;
    if !target.starts_with(&downloads) {
        return Err(AppError::Forbidden(
            "Accès refusé hors du dossier Téléchargements.".into(),
        ));
    }

    #[cfg(target_os = "windows")]
    {
        let display_path = target
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_string();
        std::process::Command::new("explorer.exe")
            .arg(format!("/select,{display_path}"))
            .spawn()
            .map_err(|e| AppError::Storage(format!("Impossible d'ouvrir l'Explorateur Windows : {e}")))?;
    }

    Ok(())
}
