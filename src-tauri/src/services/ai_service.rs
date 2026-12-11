use crate::domain::ai::{
    parse_ai_action_plan, AiActionPlan, AiConfigMetadata, AiConfigPublic, AiConnectionTestResult,
    AiExecutionReport, AiProposedAction, AiProvider, GenerateAiPlanRequest, SaveAiConfigRequest,
};
use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::{has_permission, Permission};
use crate::domain::task::TaskPriority;
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use crate::security::keyring_store;
use chrono::Utc;
use directories::ProjectDirs;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use uuid::Uuid;

const AI_CONFIG_FILENAME: &str = "ai_config.json";
const AI_MAX_OUTPUT_TOKENS: u32 = 4096;

fn default_ai_config_path() -> AppResult<PathBuf> {
    let dirs = ProjectDirs::from("com", "miplo", "NexusPM").ok_or_else(|| {
        AppError::Storage("Impossible de résoudre le répertoire de configuration IA.".into())
    })?;
    Ok(dirs.data_local_dir().join(AI_CONFIG_FILENAME))
}

fn read_ai_metadata_from(path: &Path) -> AppResult<AiConfigMetadata> {
    if !path.exists() {
        return Ok(AiConfigMetadata::default());
    }
    let raw = fs::read_to_string(path)
        .map_err(|e| AppError::Storage(format!("Lecture ai_config.json échouée : {e}")))?;
    serde_json::from_str(&raw)
        .map_err(|e| AppError::Storage(format!("Décodage ai_config.json échoué : {e}")))
}

fn write_ai_metadata_to(path: &Path, meta: &AiConfigMetadata) -> AppResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| AppError::Storage(format!("Création dossier config IA échouée : {e}")))?;
    }
    let json = serde_json::to_string_pretty(meta)
        .map_err(|e| AppError::Internal(format!("Sérialisation config IA échouée : {e}")))?;
    fs::write(path, json)
        .map_err(|e| AppError::Storage(format!("Écriture ai_config.json échouée : {e}")))
}

/// Retourne la configuration IA publique (fournisseur, modèle, URL locale et booléen `hasAiApiKey`).
pub fn get_ai_config() -> AppResult<AiConfigPublic> {
    let path = default_ai_config_path()?;
    let meta = read_ai_metadata_from(&path)?;
    Ok(AiConfigPublic {
        provider: meta.provider,
        model: meta.model,
        local_base_url: meta.local_base_url,
        has_ai_api_key: keyring_store::has_ai_api_key(),
    })
}

/// Enregistre la configuration IA : les métadonnées dans `ai_config.json` et la clé API (si fournie)
/// exclusivement dans Windows Credential Manager (`keyring`).
pub fn save_ai_config(req: SaveAiConfigRequest) -> AppResult<AiConfigPublic> {
    let model = req.model.trim();
    let final_model = if model.is_empty() {
        req.provider.default_model().to_string()
    } else {
        model.to_string()
    };

    let local_url = req
        .local_base_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("http://localhost:11434/v1")
        .to_string();

    if req.provider == AiProvider::LocalOpenAiCompatible
        && !local_url.starts_with("http://")
        && !local_url.starts_with("https://")
    {
        return Err(AppError::Validation(
            "L'URL du serveur local doit commencer par http:// ou https://.".into(),
        ));
    }

    if let Some(key) = req.api_key.as_deref() {
        if !key.trim().is_empty() {
            keyring_store::save_ai_api_key(key)?;
        }
    }

    let meta = AiConfigMetadata {
        provider: req.provider,
        model: final_model,
        local_base_url: local_url,
    };
    let path = default_ai_config_path()?;
    write_ai_metadata_to(&path, &meta)?;

    Ok(AiConfigPublic {
        provider: meta.provider,
        model: meta.model,
        local_base_url: meta.local_base_url,
        has_ai_api_key: keyring_store::has_ai_api_key(),
    })
}

pub fn delete_ai_api_key() -> AppResult<AiConfigPublic> {
    keyring_store::delete_ai_api_key()?;
    get_ai_config()
}

fn build_http_client(timeout_secs: u64) -> AppResult<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| AppError::Internal(format!("Initialisation client HTTP IA échouée : {e}")))
}

fn require_space_ai_access(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
) -> AppResult<()> {
    let role = store.get_space_role(space_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, Permission::WriteTask) {
        return Err(AppError::Forbidden(
            "L'assistant IA nécessite au minimum le rôle Contributeur ou Administrateur sur cet espace.".into(),
        ));
    }
    Ok(())
}

fn map_priority_label(priority: TaskPriority) -> &'static str {
    match priority {
        TaskPriority::Urgent => "Critical",
        TaskPriority::High => "High",
        TaskPriority::Normal => "Medium",
        TaskPriority::Low => "Low",
    }
}

/// Construit un contexte strictement filtré et léger pour le LLM :
/// - Uniquement le projet ciblé/actif (les autres projets de l'espace sont exclus)
/// - Champs essentiels des tâches (`id`, `title`, `status`, `priority`, `assigneeIds`, `estimatedHours`, `dueDate`)
///   et des jalons (`id`, `title`, `dueDate`), sans descriptions longues ni commentaires
/// - Liste légère des membres de l'espace (`id`, `displayName`) et date du jour.
fn build_workspace_context_json(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    target_project_id: Option<Uuid>,
) -> AppResult<String> {
    let _space = store
        .get_space(space_id, actor.id, actor.global_role)?
        .ok_or_else(|| AppError::Forbidden("Espace introuvable ou accès refusé.".into()))?;

    let target_project_ctx: Option<Value> = if let Some(project_id) = target_project_id {
        match store.get_project(project_id, actor.id, actor.global_role)? {
            Some(project) if project.space_id == space_id => {
                let statuses = store.list_project_statuses(project.id)?;
                let status_name_by_id: HashMap<Uuid, &str> = statuses
                    .iter()
                    .map(|s| (s.id, s.name.as_str()))
                    .collect();
                let status_names: Vec<&str> = statuses.iter().map(|s| s.name.as_str()).collect();

                let all_tasks = store.list_project_all_tasks(project.id)?;
                let mut tasks_ctx = Vec::new();
                let mut milestones_ctx = Vec::new();

                for tk in all_tasks {
                    if tk.is_milestone {
                        milestones_ctx.push(json!({
                            "id": tk.id,
                            "title": tk.title,
                            "dueDate": tk.due_date,
                        }));
                    } else {
                        let status_name = status_name_by_id
                            .get(&tk.status_id)
                            .copied()
                            .unwrap_or("À faire");
                        let assignee_ids: Vec<Uuid> = tk.assignee_id.into_iter().collect();
                        let estimated_hours = tk
                            .estimated_minutes
                            .map(|m| ((m as f64 / 60.0) * 100.0).round() / 100.0);

                        tasks_ctx.push(json!({
                            "id": tk.id,
                            "title": tk.title,
                            "status": status_name,
                            "priority": map_priority_label(tk.priority),
                            "assigneeIds": assignee_ids,
                            "estimatedHours": estimated_hours,
                            "dueDate": tk.due_date,
                        }));
                    }
                }

                Some(json!({
                    "id": project.id,
                    "name": project.name,
                    "statuses": status_names,
                    "milestones": milestones_ctx,
                    "tasks": tasks_ctx,
                }))
            }
            _ => None,
        }
    } else {
        None
    };

    let space_members = store.list_space_members(space_id)?;
    let mut members_ctx: Vec<Value> = space_members
        .iter()
        .map(|m| {
            json!({
                "id": m.user_id,
                "displayName": m.display_name,
            })
        })
        .collect();

    // Ajoute aussi l'utilisateur actif s'il est Admin global sans entrée explicite dans space_members
    if !space_members.iter().any(|m| m.user_id == actor.id) {
        members_ctx.push(json!({
            "id": actor.id,
            "displayName": actor.display_name,
        }));
    }

    let ctx = json!({
        "today": Utc::now().format("%Y-%m-%d").to_string(),
        "targetProjectId": target_project_id,
        "project": target_project_ctx,
        "members": members_ctx,
    });

    serde_json::to_string(&ctx)
        .map_err(|e| AppError::Internal(format!("Sérialisation du contexte espace échouée : {e}")))
}

fn build_system_prompt(locale: &str) -> String {
    let lang = if locale.to_lowercase().starts_with("en") {
        "English"
    } else {
        "French"
    };
    format!(
        r##"You are NexusPM AI Project Architect. You MUST respond ONLY with a valid raw JSON object matching the exact AiActionPlan schema below (no markdown, no explanation outside JSON).
Write all human-readable fields (`summary`, names, titles, descriptions) in {lang}.

Required JSON Schema (`AiActionPlan`):
{{
  "summary": "Short summary of the proposed plan",
  "actions": [
    {{
      "type": "CreateProject",
      "tempId": "proj_1",
      "order": 0,
      "name": "Project Name",
      "description": "Short project scope",
      "color": "#6366F1",
      "startDate": "YYYY-MM-DD",
      "endDate": "YYYY-MM-DD"
    }},
    {{
      "type": "CreateMilestone",
      "tempId": "ms_1",
      "order": 1,
      "projectRef": "proj_1 or existing project UUID",
      "title": "Milestone Title",
      "dueDate": "YYYY-MM-DD",
      "description": "Optional milestone deliverables"
    }},
    {{
      "type": "CreateTask",
      "tempId": "task_1",
      "order": 2,
      "projectRef": "proj_1 or existing project UUID",
      "title": "Task Title",
      "description": "Actionable details",
      "status": "À faire",
      "priority": "Low | Medium | High | Critical",
      "assigneeIds": ["member UUID from context, or empty array"],
      "startDate": "YYYY-MM-DD",
      "dueDate": "YYYY-MM-DD",
      "estimatedHours": 4,
      "dependencies": ["previous task tempId (strictly 1-to-1 chain, max 1 dependency per task)"],
      "milestoneRef": "optional ms_1 tempId"
    }},
    {{
      "type": "CreateSubtask",
      "tempId": "sub_1",
      "order": 3,
      "parentTaskRef": "task_1 or existing task UUID",
      "title": "Subtask Title",
      "assigneeId": "optional member UUID",
      "estimatedHours": 1.5,
      "dueDate": "YYYY-MM-DD"
    }},
    {{
      "type": "UpdateTask",
      "tempId": "upd_1",
      "order": 4,
      "taskId": "existing task UUID from context",
      "changes": {{
        "title": "optional",
        "status": "optional",
        "priority": "Low | Medium | High | Critical",
        "assigneeId": "optional member UUID",
        "startDate": "YYYY-MM-DD",
        "dueDate": "YYYY-MM-DD",
        "estimatedHours": 2
      }}
    }}
  ]
}}

Rules:
1. Use ONLY real member UUIDs from the provided workspace context for `assigneeIds` / `assigneeId`. If unsure, leave empty `[]` / `null`.
2. If `targetProjectId` is provided in context and the user asks to add tasks/milestones/updates to it, reference `targetProjectId` as `projectRef` instead of creating a duplicate project.
3. All dates must be ISO `YYYY-MM-DD` calculated logically from `today`.
4. Keep `order` strictly increasing (0, 1, 2, ...).
5. Dependencies (`dependencies`) MUST form a valid acyclic 1-to-1 sequence (at most 1 predecessor per task and at most 1 successor per task).
6. Return ONLY valid JSON."##
    )
}

fn build_user_prompt(context_json: &str, req: &GenerateAiPlanRequest) -> String {
    if let (Some(prev), Some(refinement)) = (&req.previous_plan, &req.refinement_instruction) {
        let prev_json = serde_json::to_string(prev).unwrap_or_else(|_| "{}".into());
        format!(
            "Workspace context (JSON):\n{context_json}\n\nOriginal request:\n{}\n\nCurrent editable AiActionPlan (JSON):\n{prev_json}\n\nUser refinement instruction:\n{}\n\nReturn the updated complete AiActionPlan JSON.",
            req.prompt.trim(),
            refinement.trim()
        )
    } else {
        format!(
            "Workspace context (JSON):\n{context_json}\n\nUser request:\n{}\n\nGenerate the structured AiActionPlan JSON.",
            req.prompt.trim()
        )
    }
}

/// Construit le payload JSON envoyé au fournisseur IA avec plafond explicite de sortie (`4096` tokens).
fn build_provider_request_body(
    meta: &AiConfigMetadata,
    system_prompt: &str,
    user_prompt: &str,
    json_mode: bool,
) -> Value {
    match meta.provider {
        AiProvider::GoogleGemini => json!({
            "systemInstruction": {
                "parts": [{ "text": system_prompt }]
            },
            "contents": [{
                "role": "user",
                "parts": [{ "text": user_prompt }]
            }],
            "generationConfig": {
                "responseMimeType": "application/json",
                "temperature": 0.2,
                "maxOutputTokens": AI_MAX_OUTPUT_TOKENS
            }
        }),
        AiProvider::OpenAi => {
            let model = meta.model.trim();
            let is_reasoning = model.starts_with("o1") || model.starts_with("o3");
            let mut body = json!({
                "model": model,
                "response_format": { "type": "json_object" },
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": user_prompt }
                ]
            });
            if is_reasoning {
                body["max_completion_tokens"] = json!(AI_MAX_OUTPUT_TOKENS);
            } else {
                body["max_tokens"] = json!(AI_MAX_OUTPUT_TOKENS);
                body["temperature"] = json!(0.2);
            }
            body
        }
        AiProvider::AnthropicClaude => json!({
            "model": meta.model.trim(),
            "max_tokens": AI_MAX_OUTPUT_TOKENS,
            "temperature": 0.2,
            "system": system_prompt,
            "messages": [
                { "role": "user", "content": user_prompt }
            ]
        }),
        AiProvider::LocalOpenAiCompatible => {
            let mut body = json!({
                "model": meta.model.trim(),
                "max_tokens": AI_MAX_OUTPUT_TOKENS,
                "temperature": 0.2,
                "messages": [
                    { "role": "system", "content": system_prompt },
                    { "role": "user", "content": user_prompt }
                ]
            });
            if json_mode {
                body["response_format"] = json!({ "type": "json_object" });
            }
            body
        }
    }
}

async fn call_provider_for_json(
    meta: &AiConfigMetadata,
    api_key: Option<&str>,
    system_prompt: &str,
    user_prompt: &str,
) -> AppResult<String> {
    let client = build_http_client(90)?;

    match meta.provider {
        AiProvider::GoogleGemini => {
            let key = api_key.ok_or_else(|| {
                AppError::Validation(
                    "Aucune clé API Google Gemini enregistrée dans Windows Credential Manager.".into(),
                )
            })?;
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
                meta.model.trim()
            );
            let body = build_provider_request_body(meta, system_prompt, user_prompt, true);

            let resp = client
                .post(&url)
                .header("x-goog-api-key", key)
                .json(&body)
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Appel Google Gemini échoué : {e}")))?;

            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Erreur Google Gemini ({status}) : {}",
                    truncate_error_body(&text)
                )));
            }

            let parsed: Value = serde_json::from_str(&text)
                .map_err(|e| AppError::Storage(format!("Réponse Gemini illisible : {e}")))?;
            parsed["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .map(str::to_string)
                .ok_or_else(|| {
                    AppError::Storage("Google Gemini a renvoyé une réponse vide.".into())
                })
        }

        AiProvider::OpenAi => {
            let key = api_key.ok_or_else(|| {
                AppError::Validation(
                    "Aucune clé API OpenAI enregistrée dans Windows Credential Manager.".into(),
                )
            })?;
            let url = "https://api.openai.com/v1/chat/completions";
            let body = build_provider_request_body(meta, system_prompt, user_prompt, true);

            let resp = client
                .post(url)
                .bearer_auth(key)
                .json(&body)
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Appel OpenAI échoué : {e}")))?;

            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Erreur OpenAI ({status}) : {}",
                    truncate_error_body(&text)
                )));
            }

            let parsed: Value = serde_json::from_str(&text)
                .map_err(|e| AppError::Storage(format!("Réponse OpenAI illisible : {e}")))?;
            parsed["choices"][0]["message"]["content"]
                .as_str()
                .map(str::to_string)
                .ok_or_else(|| AppError::Storage("OpenAI a renvoyé une réponse vide.".into()))
        }

        AiProvider::AnthropicClaude => {
            let key = api_key.ok_or_else(|| {
                AppError::Validation(
                    "Aucune clé API Anthropic Claude enregistrée dans Windows Credential Manager.".into(),
                )
            })?;
            let url = "https://api.anthropic.com/v1/messages";
            let body = build_provider_request_body(meta, system_prompt, user_prompt, true);

            let resp = client
                .post(url)
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01")
                .json(&body)
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Appel Anthropic Claude échoué : {e}")))?;

            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Erreur Anthropic Claude ({status}) : {}",
                    truncate_error_body(&text)
                )));
            }

            let parsed: Value = serde_json::from_str(&text)
                .map_err(|e| AppError::Storage(format!("Réponse Anthropic illisible : {e}")))?;
            parsed["content"]
                .as_array()
                .and_then(|arr| {
                    arr.iter()
                        .find(|b| b["type"].as_str() == Some("text"))
                        .and_then(|b| b["text"].as_str())
                })
                .map(str::to_string)
                .ok_or_else(|| {
                    AppError::Storage("Anthropic Claude a renvoyé une réponse vide.".into())
                })
        }

        AiProvider::LocalOpenAiCompatible => {
            let base = meta.local_base_url.trim().trim_end_matches('/');
            let url = format!("{base}/chat/completions");
            let body_json_mode =
                build_provider_request_body(meta, system_prompt, user_prompt, true);

            let mut req_builder = client.post(&url).json(&body_json_mode);
            if let Some(k) = api_key {
                if !k.trim().is_empty() {
                    req_builder = req_builder.bearer_auth(k);
                }
            }

            let mut resp = req_builder
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Appel serveur local IA ({url}) échoué : {e}")))?;

            // Certains serveurs locaux (ex. anciennes versions LM Studio) rejettent response_format: json_object
            if resp.status().as_u16() == 400 {
                let fallback_body =
                    build_provider_request_body(meta, system_prompt, user_prompt, false);
                let mut fb_builder = client.post(&url).json(&fallback_body);
                if let Some(k) = api_key {
                    if !k.trim().is_empty() {
                        fb_builder = fb_builder.bearer_auth(k);
                    }
                }
                resp = fb_builder.send().await.map_err(|e| {
                    AppError::Storage(format!("Appel serveur local IA ({url}) échoué : {e}"))
                })?;
            }

            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Erreur serveur local IA ({status}) : {}",
                    truncate_error_body(&text)
                )));
            }

            let parsed: Value = serde_json::from_str(&text)
                .map_err(|e| AppError::Storage(format!("Réponse serveur local illisible : {e}")))?;
            parsed["choices"][0]["message"]["content"]
                .as_str()
                .map(str::to_string)
                .ok_or_else(|| {
                    AppError::Storage("Le serveur local IA a renvoyé une réponse vide.".into())
                })
        }
    }
}

fn truncate_error_body(raw: &str) -> String {
    let clean = raw.replace(['\r', '\n'], " ");
    if clean.len() > 260 {
        format!("{}...", &clean[..260])
    } else {
        clean
    }
}

/// Teste la connexion avec le fournisseur IA configuré via un appel minimal `reqwest`.
pub async fn test_ai_connection() -> AppResult<AiConnectionTestResult> {
    let path = default_ai_config_path()?;
    let meta = read_ai_metadata_from(&path)?;
    let api_key = keyring_store::load_ai_api_key()?;
    if meta.provider.requires_api_key() && api_key.is_none() {
        return Err(AppError::Validation(format!(
            "Aucune clé API enregistrée dans Windows Credential Manager pour {}.",
            meta.provider.display_label()
        )));
    }

    let client = build_http_client(20)?;
    let started = Instant::now();

    match meta.provider {
        AiProvider::GoogleGemini => {
            let key = api_key.as_deref().unwrap_or("");
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{}",
                meta.model.trim()
            );
            let resp = client
                .get(&url)
                .header("x-goog-api-key", key)
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Connexion Google Gemini échouée : {e}")))?;
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Échec authentification Google Gemini ({status}) : {}",
                    truncate_error_body(&body)
                )));
            }
        }
        AiProvider::OpenAi => {
            let key = api_key.as_deref().unwrap_or("");
            let resp = client
                .get("https://api.openai.com/v1/models")
                .bearer_auth(key)
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Connexion OpenAI échouée : {e}")))?;
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Échec authentification OpenAI ({status}) : {}",
                    truncate_error_body(&body)
                )));
            }
        }
        AiProvider::AnthropicClaude => {
            let key = api_key.as_deref().unwrap_or("");
            let resp = client
                .post("https://api.anthropic.com/v1/messages")
                .header("x-api-key", key)
                .header("anthropic-version", "2023-06-01")
                .json(&json!({
                    "model": meta.model.trim(),
                    "max_tokens": 16,
                    "messages": [{ "role": "user", "content": "ping" }]
                }))
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Connexion Anthropic Claude échouée : {e}")))?;
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Échec authentification Anthropic Claude ({status}) : {}",
                    truncate_error_body(&body)
                )));
            }
        }
        AiProvider::LocalOpenAiCompatible => {
            let base = meta.local_base_url.trim().trim_end_matches('/');
            let url = format!("{base}/models");
            let mut req_builder = client.get(&url);
            if let Some(k) = api_key.as_deref() {
                if !k.trim().is_empty() {
                    req_builder = req_builder.bearer_auth(k);
                }
            }
            let resp = req_builder
                .send()
                .await
                .map_err(|e| AppError::Storage(format!("Connexion au serveur local ({url}) échouée : {e}")))?;
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(AppError::Storage(format!(
                    "Serveur local inaccessible ({status}) : {}",
                    truncate_error_body(&body)
                )));
            }
        }
    }

    let latency_ms = started.elapsed().as_millis() as u64;
    Ok(AiConnectionTestResult {
        ok: true,
        provider: meta.provider,
        model: meta.model,
        latency_ms,
        message: format!(
            "Connexion réussie avec {} ({latency_ms} ms).",
            meta.provider.display_label()
        ),
    })
}

/// Génère un `AiActionPlan` structuré (sans rien écrire en base) pour passage dans le SAS de validation.
pub async fn generate_ai_action_plan(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: GenerateAiPlanRequest,
) -> AppResult<AiActionPlan> {
    require_space_ai_access(store, actor, req.space_id)?;

    if req.prompt.trim().is_empty() && req.refinement_instruction.as_deref().unwrap_or("").trim().is_empty() {
        return Err(AppError::Validation("Veuillez saisir une instruction pour l'assistant IA.".into()));
    }

    let path = default_ai_config_path()?;
    let meta = read_ai_metadata_from(&path)?;
    let api_key = keyring_store::load_ai_api_key()?;
    if meta.provider.requires_api_key() && api_key.is_none() {
        return Err(AppError::Validation(format!(
            "Clé API manquante pour {}. Configurez-la dans Paramètres → Assistant IA.",
            meta.provider.display_label()
        )));
    }

    let context_json =
        build_workspace_context_json(store, actor, req.space_id, req.target_project_id)?;
    let system_prompt = build_system_prompt(req.locale.as_deref().unwrap_or(&actor.locale));
    let user_prompt = build_user_prompt(&context_json, &req);

    let raw_response =
        call_provider_for_json(&meta, api_key.as_deref(), &system_prompt, &user_prompt).await?;
    parse_ai_action_plan(&raw_response)
}

/// Exécute atomiquement le plan validé par l'utilisateur dans le SAS (SQLite chiffré ou PostgreSQL).
pub fn execute_ai_action_plan(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    plan: AiActionPlan,
) -> AppResult<AiExecutionReport> {
    require_space_ai_access(store, actor, space_id)?;

    if plan.actions.is_empty() {
        return Err(AppError::Validation(
            "Aucune action sélectionnée à exécuter dans le plan IA.".into(),
        ));
    }

    // Si le plan contient des créations de projet, vérifier que l'utilisateur dispose au minimum
    // de WriteTask (Contributeur/Admin) — autorisé par le cahier des charges v2.1 pour l'Assistant IA.
    for action in &plan.actions {
        match action {
            AiProposedAction::CreateProject { name, .. } if name.trim().is_empty() => {
                return Err(AppError::Validation("Le nom d'un projet proposé ne peut pas être vide.".into()));
            }
            AiProposedAction::CreateMilestone { title, .. }
            | AiProposedAction::CreateTask { title, .. }
            | AiProposedAction::CreateSubtask { title, .. }
                if title.trim().is_empty() =>
            {
                return Err(AppError::Validation("Le titre d'un élément proposé ne peut pas être vide.".into()));
            }
            _ => {}
        }
    }

    store.execute_ai_action_plan(space_id, actor.id, &plan)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::ai::AiPriority;
    use crate::domain::rbac::{GlobalRole, ScopeRole};
    use crate::domain::task::TaskPriority;
    use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
    use crate::security::crypto::MasterKey;
    use crate::services::admin_service::{self, AdminCreateUserRequest};
    use crate::services::auth_service::{self, SetupFirstAdminRequest};
    use crate::services::space_service::{self, CreateSpaceRequest, SetSpaceMemberRequest};
    use tempfile::tempdir;

    #[test]
    fn parses_structured_and_fenced_ai_action_plan_json() {
        let raw = r##"```json
        {
          "summary": "Plan de lancement produit Q3",
          "actions": [
            {
              "type": "CreateProject",
              "tempId": "proj_1",
              "order": 0,
              "name": "Lancement NexusPM Cloud",
              "description": "Déploiement complet",
              "color": "#10B981",
              "startDate": "2026-12-15",
              "endDate": "2027-01-31"
            },
            {
              "type": "CreateMilestone",
              "tempId": "ms_1",
              "order": 1,
              "projectRef": "proj_1",
              "title": "Validation Architecture",
              "dueDate": "2026-12-22"
            },
            {
              "type": "CreateTask",
              "tempId": "task_1",
              "order": 2,
              "projectRef": "proj_1",
              "title": "Rédiger les specs",
              "status": "En cours",
              "priority": "Critical",
              "assigneeIds": [],
              "startDate": "2026-12-15",
              "dueDate": "2026-12-18",
              "estimatedHours": 6.5,
              "dependencies": []
            },
            {
              "type": "CreateTask",
              "tempId": "task_2",
              "order": 3,
              "projectRef": "proj_1",
              "title": "Développer le module",
              "status": "À faire",
              "priority": "High",
              "dependencies": ["task_1"]
            },
            {
              "type": "CreateSubtask",
              "tempId": "sub_1",
              "order": 4,
              "parentTaskRef": "task_1",
              "title": "Relecture sécurité",
              "estimatedHours": 2
            }
          ]
        }
        ```"##;

        let plan = parse_ai_action_plan(raw).expect("valid plan");
        assert_eq!(plan.summary, "Plan de lancement produit Q3");
        assert_eq!(plan.actions.len(), 5);
        match &plan.actions[2] {
            AiProposedAction::CreateTask {
                priority,
                estimated_hours,
                ..
            } => {
                assert_eq!(*priority, AiPriority::Critical);
                assert_eq!(priority.to_task_priority(), TaskPriority::Urgent);
                assert_eq!(*estimated_hours, Some(6.5));
            }
            other => panic!("attendu CreateTask, obtenu {other:?}"),
        }
    }

    #[test]
    fn executes_ai_plan_atomically_resolves_temp_ids_enforces_rbac_and_rolls_back_on_error() {
        let dir = tempdir().expect("tempdir");
        let store = SqliteEncryptedStore::open(
            dir.path().join("ai_test.nxdb"),
            MasterKey::generate(),
        )
        .expect("open store");

        let admin = auth_service::setup_first_admin(
            &store,
            SetupFirstAdminRequest {
                email: "admin@nexuspm.fr".into(),
                display_name: "Admin IA".into(),
                password: "Password123!".into(),
                confirm_password: "Password123!".into(),
                locale: Some("fr".into()),
            },
        )
        .expect("admin");

        let reader = admin_service::create_user(
            &store,
            &admin,
            AdminCreateUserRequest {
                email: "reader@nexuspm.fr".into(),
                display_name: "Lecteur".into(),
                first_name: None,
                last_name: None,
                phone: None,
                organization: None,
                job_title: None,
                department: None,
                notes: None,
                password: "Password123!".into(),
                global_role: GlobalRole::Member,
                avatar_color: None,
                locale: Some("fr".into()),
            },
        )
        .expect("reader");

        let space = space_service::create_space(
            &store,
            &admin,
            CreateSpaceRequest {
                name: "Direction Produit".into(),
                description: None,
                color: Some("#6366F1".into()),
                icon: None,
            },
        )
        .expect("space");

        space_service::upsert_space_member(
            &store,
            &admin,
            SetSpaceMemberRequest {
                space_id: space.id,
                user_id: reader.id,
                role: ScopeRole::Reader,
            },
        )
        .expect("set reader");

        let plan_json = serde_json::json!({
            "summary": "Création projet IA avec jalon, 2 tâches liées et 1 sous-tâche",
            "actions": [
                {
                    "type": "CreateProject",
                    "tempId": "p_new",
                    "order": 0,
                    "name": "Refonte Portail Client",
                    "description": "Projet généré par IA",
                    "color": "#10B981",
                    "startDate": "2026-12-12",
                    "endDate": "2027-01-20"
                },
                {
                    "type": "CreateMilestone",
                    "tempId": "m_1",
                    "order": 1,
                    "projectRef": "p_new",
                    "title": "Jalon Go-Live",
                    "dueDate": "2027-01-20"
                },
                {
                    "type": "CreateTask",
                    "tempId": "t_1",
                    "order": 2,
                    "projectRef": "p_new",
                    "title": "Maquettes UX",
                    "status": "En cours",
                    "priority": "High",
                    "assigneeIds": [admin.id.to_string()],
                    "startDate": "2026-12-12",
                    "dueDate": "2026-12-20",
                    "estimatedHours": 8.0,
                    "dependencies": []
                },
                {
                    "type": "CreateTask",
                    "tempId": "t_2",
                    "order": 3,
                    "projectRef": "p_new",
                    "title": "Intégration Frontend",
                    "status": "À faire",
                    "priority": "Medium",
                    "assigneeIds": [],
                    "startDate": "2026-12-21",
                    "dueDate": "2027-01-10",
                    "estimatedHours": 12.0,
                    "dependencies": ["t_1"]
                },
                {
                    "type": "CreateSubtask",
                    "tempId": "s_1",
                    "order": 4,
                    "parentTaskRef": "t_1",
                    "title": "Audit accessibilité",
                    "estimatedHours": 2.5
                }
            ]
        })
        .to_string();

        let plan = parse_ai_action_plan(&plan_json).expect("parse plan");

        // 1. RBAC : un Lecteur ne peut pas exécuter un plan IA
        let forbidden = execute_ai_action_plan(&store, &reader, space.id, plan.clone());
        assert!(matches!(forbidden, Err(AppError::Forbidden(_))));

        // 2. Exécution atomique réussie par l'Admin
        let report = execute_ai_action_plan(&store, &admin, space.id, plan).expect("execute");
        assert_eq!(report.projects_created, 1);
        assert_eq!(report.milestones_created, 1);
        assert_eq!(report.tasks_created, 2);
        assert_eq!(report.subtasks_created, 1);
        assert_eq!(report.dependencies_created, 1);

        let created_proj_id = report.created_project_ids[0];
        let all_tasks = store
            .list_project_all_tasks(created_proj_id)
            .expect("list tasks");
        assert_eq!(all_tasks.len(), 4); // 1 jalon + 2 tâches + 1 sous-tâche
        let ux_task = all_tasks
            .iter()
            .find(|t| t.title == "Maquettes UX")
            .expect("ux task");
        assert_eq!(ux_task.assignee_id, Some(admin.id));
        assert_eq!(ux_task.estimated_minutes, Some(480));
        let sub_task = all_tasks
            .iter()
            .find(|t| t.title == "Audit accessibilité")
            .expect("subtask");
        assert_eq!(sub_task.parent_task_id, Some(ux_task.id));
        // La sous-tâche hérite de l'assigné de sa tâche parente
        assert_eq!(sub_task.assignee_id, Some(admin.id));
        assert_eq!(sub_task.estimated_minutes, Some(150));

        let deps = store
            .list_project_dependencies(created_proj_id)
            .expect("deps");
        assert_eq!(deps.len(), 1);
        assert_eq!(deps[0].depends_on_task_id, ux_task.id);

        // 3. Rollback atomique : un plan contenant une référence invalide ne doit RIEN créer
        let broken_plan_json = serde_json::json!({
            "summary": "Plan volontairement invalide pour tester le rollback",
            "actions": [
                {
                    "type": "CreateProject",
                    "tempId": "p_rollback",
                    "order": 0,
                    "name": "Projet qui doit être annulé"
                },
                {
                    "type": "CreateTask",
                    "tempId": "t_bad",
                    "order": 1,
                    "projectRef": "projet_inexistant_ref",
                    "title": "Tâche invalide"
                }
            ]
        })
        .to_string();
        let broken_plan = parse_ai_action_plan(&broken_plan_json).expect("parse broken");
        let err = execute_ai_action_plan(&store, &admin, space.id, broken_plan);
        assert!(err.is_err());

        let projects_after = store
            .list_projects_for_user(space.id, admin.id, admin.global_role, false)
            .expect("projects");
        assert_eq!(projects_after.len(), 1);
        assert_eq!(projects_after[0].name, "Refonte Portail Client");
    }

    #[test]
    fn ai_config_metadata_never_contains_api_key_field() {
        let dir = tempdir().expect("tempdir");
        let path = dir.path().join("ai_config.json");
        let meta = AiConfigMetadata {
            provider: AiProvider::OpenAi,
            model: "gpt-4o".into(),
            local_base_url: "http://localhost:11434/v1".into(),
        };
        write_ai_metadata_to(&path, &meta).expect("write");
        let raw = fs::read_to_string(&path).expect("read");
        assert!(!raw.to_lowercase().contains("apikey"));
        assert!(!raw.to_lowercase().contains("api_key"));
        assert!(!raw.to_lowercase().contains("secret"));
    }

    #[test]
    fn workspace_context_strictly_filters_to_target_project_and_lightweight_fields() {
        use crate::domain::project::CreateProjectInput;
        use crate::domain::task::CreateTaskInput;

        let dir = tempdir().expect("tempdir");
        let store = SqliteEncryptedStore::open(
            dir.path().join("ai_ctx_test.nxdb"),
            MasterKey::generate(),
        )
        .expect("open store");

        let admin = auth_service::setup_first_admin(
            &store,
            SetupFirstAdminRequest {
                email: "ctx-admin@nexuspm.fr".into(),
                display_name: "Admin Context".into(),
                password: "Password123!".into(),
                confirm_password: "Password123!".into(),
                locale: Some("fr".into()),
            },
        )
        .expect("admin");

        let space = space_service::create_space(
            &store,
            &admin,
            CreateSpaceRequest {
                name: "DSI".into(),
                description: Some("Description longue espace à exclure".into()),
                color: Some("#6366F1".into()),
                icon: None,
            },
        )
        .expect("space");

        let target_project = store
            .create_project(CreateProjectInput {
                space_id: space.id,
                folder_id: None,
                name: "Projet Cible".into(),
                description: "DESCRIPTION_PROJET_CIBLE_A_EXCLURE".into(),
                color: "#10B981".into(),
                icon: "folder".into(),
                is_template: false,
                start_date: Some("2026-12-01".into()),
                due_date: Some("2026-12-31".into()),
                end_date: None,
                created_by: admin.id,
            })
            .expect("target project");

        let other_project = store
            .create_project(CreateProjectInput {
                space_id: space.id,
                folder_id: None,
                name: "AUTRE_PROJET_SECRET".into(),
                description: "CONTENU_AUTRE_PROJET".into(),
                color: "#EF4444".into(),
                icon: "folder".into(),
                is_template: false,
                start_date: None,
                due_date: None,
                end_date: None,
                created_by: admin.id,
            })
            .expect("other project");

        let target_statuses = store
            .list_project_statuses(target_project.id)
            .expect("statuses");
        let other_statuses = store
            .list_project_statuses(other_project.id)
            .expect("other statuses");

        let task = store
            .create_task(CreateTaskInput {
                project_id: target_project.id,
                parent_task_id: None,
                status_id: target_statuses[0].id,
                title: "Configurer PostgreSQL".into(),
                description: "DESCRIPTION_TRES_LONGUE_TACHE_A_NE_PAS_ENVOYER".into(),
                priority: TaskPriority::High,
                assignee_id: Some(admin.id),
                start_date: Some("2026-12-10".into()),
                due_date: Some("2026-12-20".into()),
                estimated_minutes: Some(150),
                is_milestone: false,
                created_by: admin.id,
            })
            .expect("task");

        store
            .add_comment(
                task.id,
                admin.id,
                "COMMENTAIRE_HISTORIQUE_A_EXCLURE_DU_CONTEXTE",
                &[],
            )
            .expect("comment");

        let milestone = store
            .create_task(CreateTaskInput {
                project_id: target_project.id,
                parent_task_id: None,
                status_id: target_statuses[0].id,
                title: "Mise en production".into(),
                description: "DESCRIPTION_JALON_A_EXCLURE".into(),
                priority: TaskPriority::Urgent,
                assignee_id: None,
                start_date: None,
                due_date: Some("2026-12-30".into()),
                estimated_minutes: None,
                is_milestone: true,
                created_by: admin.id,
            })
            .expect("milestone");

        store
            .create_task(CreateTaskInput {
                project_id: other_project.id,
                parent_task_id: None,
                status_id: other_statuses[0].id,
                title: "TACHE_AUTRE_PROJET_INTERDITE".into(),
                description: String::new(),
                priority: TaskPriority::Normal,
                assignee_id: None,
                start_date: None,
                due_date: None,
                estimated_minutes: None,
                is_milestone: false,
                created_by: admin.id,
            })
            .expect("other task");

        let raw = build_workspace_context_json(&store, &admin, space.id, Some(target_project.id))
            .expect("context json");

        // Aucune fuite des autres projets, descriptions longues ni commentaires
        assert!(!raw.contains("AUTRE_PROJET_SECRET"));
        assert!(!raw.contains("TACHE_AUTRE_PROJET_INTERDITE"));
        assert!(!raw.contains("DESCRIPTION_PROJET_CIBLE_A_EXCLURE"));
        assert!(!raw.contains("DESCRIPTION_TRES_LONGUE_TACHE_A_NE_PAS_ENVOYER"));
        assert!(!raw.contains("DESCRIPTION_JALON_A_EXCLURE"));
        assert!(!raw.contains("COMMENTAIRE_HISTORIQUE_A_EXCLURE_DU_CONTEXTE"));

        let parsed: Value = serde_json::from_str(&raw).expect("valid json");
        assert!(parsed["today"].as_str().is_some());
        assert_eq!(parsed["project"]["id"], json!(target_project.id));

        let tasks = parsed["project"]["tasks"].as_array().expect("tasks array");
        assert_eq!(tasks.len(), 1);
        let t_obj = tasks[0].as_object().expect("task object");
        assert_eq!(t_obj.len(), 7);
        assert_eq!(t_obj["id"], json!(task.id));
        assert_eq!(t_obj["title"], json!("Configurer PostgreSQL"));
        assert_eq!(t_obj["status"], json!(target_statuses[0].name));
        assert_eq!(t_obj["priority"], json!("High"));
        assert_eq!(t_obj["assigneeIds"], json!([admin.id]));
        assert_eq!(t_obj["estimatedHours"], json!(2.5));
        assert_eq!(t_obj["dueDate"], json!("2026-12-20"));

        let milestones = parsed["project"]["milestones"]
            .as_array()
            .expect("milestones array");
        assert_eq!(milestones.len(), 1);
        let m_obj = milestones[0].as_object().expect("milestone object");
        assert_eq!(m_obj.len(), 3);
        assert_eq!(m_obj["id"], json!(milestone.id));
        assert_eq!(m_obj["title"], json!("Mise en production"));
        assert_eq!(m_obj["dueDate"], json!("2026-12-30"));

        let members = parsed["members"].as_array().expect("members array");
        assert_eq!(members.len(), 1);
        let mem_obj = members[0].as_object().expect("member object");
        assert_eq!(mem_obj.len(), 2);
        assert_eq!(mem_obj["id"], json!(admin.id));
        assert_eq!(mem_obj["displayName"], json!("Admin Context"));
    }

    #[test]
    fn provider_request_bodies_always_enforce_4096_output_token_cap() {
        let gemini = build_provider_request_body(
            &AiConfigMetadata {
                provider: AiProvider::GoogleGemini,
                model: "gemini-3.8-flash".into(),
                local_base_url: String::new(),
            },
            "sys",
            "usr",
            true,
        );
        assert_eq!(gemini["generationConfig"]["maxOutputTokens"], json!(4096));

        let openai_gpt = build_provider_request_body(
            &AiConfigMetadata {
                provider: AiProvider::OpenAi,
                model: "gpt-4o".into(),
                local_base_url: String::new(),
            },
            "sys",
            "usr",
            true,
        );
        assert_eq!(openai_gpt["max_tokens"], json!(4096));

        let openai_o3 = build_provider_request_body(
            &AiConfigMetadata {
                provider: AiProvider::OpenAi,
                model: "o3-mini".into(),
                local_base_url: String::new(),
            },
            "sys",
            "usr",
            true,
        );
        assert_eq!(openai_o3["max_completion_tokens"], json!(4096));

        let claude = build_provider_request_body(
            &AiConfigMetadata {
                provider: AiProvider::AnthropicClaude,
                model: "claude-sonnet-4-5".into(),
                local_base_url: String::new(),
            },
            "sys",
            "usr",
            true,
        );
        assert_eq!(claude["max_tokens"], json!(4096));

        let local_json = build_provider_request_body(
            &AiConfigMetadata {
                provider: AiProvider::LocalOpenAiCompatible,
                model: "llama3".into(),
                local_base_url: "http://localhost:11434/v1".into(),
            },
            "sys",
            "usr",
            true,
        );
        assert_eq!(local_json["max_tokens"], json!(4096));

        let local_fallback = build_provider_request_body(
            &AiConfigMetadata {
                provider: AiProvider::LocalOpenAiCompatible,
                model: "llama3".into(),
                local_base_url: "http://localhost:11434/v1".into(),
            },
            "sys",
            "usr",
            false,
        );
        assert_eq!(local_fallback["max_tokens"], json!(4096));
    }
}
