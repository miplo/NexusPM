use crate::domain::audit::{AuditLogEntry, AuditLogFilter, ImportedTaskRow, ProjectExportBundle};
use crate::domain::error::AppResult;
use crate::domain::project::Project;
use crate::domain::task::TaskSummary;
use crate::services::audit_export_service;
use crate::AppState;
use tauri::State;
use uuid::Uuid;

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
