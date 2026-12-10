use crate::domain::ai::{
    AiActionPlan, AiConfigPublic, AiConnectionTestResult, AiExecutionReport, GenerateAiPlanRequest,
    SaveAiConfigRequest,
};
use crate::domain::error::AppResult;
use crate::services::ai_service;
use crate::AppState;
use tauri::State;
use uuid::Uuid;

#[tauri::command]
pub fn get_ai_config(state: State<'_, AppState>) -> AppResult<AiConfigPublic> {
    let _ = state.require_user()?;
    ai_service::get_ai_config()
}

#[tauri::command]
pub fn save_ai_config(
    state: State<'_, AppState>,
    request: SaveAiConfigRequest,
) -> AppResult<AiConfigPublic> {
    let _ = state.require_user()?;
    ai_service::save_ai_config(request)
}

#[tauri::command]
pub fn delete_ai_api_key(state: State<'_, AppState>) -> AppResult<AiConfigPublic> {
    let _ = state.require_user()?;
    ai_service::delete_ai_api_key()
}

#[tauri::command]
pub async fn test_ai_connection(state: State<'_, AppState>) -> AppResult<AiConnectionTestResult> {
    let _ = state.require_user()?;
    ai_service::test_ai_connection().await
}

#[tauri::command]
pub async fn generate_ai_action_plan(
    state: State<'_, AppState>,
    request: GenerateAiPlanRequest,
) -> AppResult<AiActionPlan> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    ai_service::generate_ai_action_plan(store.as_ref(), &actor, request).await
}

#[tauri::command]
pub fn execute_ai_action_plan(
    state: State<'_, AppState>,
    space_id: Uuid,
    plan: AiActionPlan,
) -> AppResult<AiExecutionReport> {
    let store = state.require_store()?;
    let actor = state.require_user()?;
    ai_service::execute_ai_action_plan(store.as_ref(), &actor, space_id, plan)
}
