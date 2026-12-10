use crate::domain::error::{AppError, AppResult};
use crate::domain::task::TaskPriority;
use serde::{Deserialize, Deserializer, Serialize};
use uuid::Uuid;

/// Fournisseur IA supporté en architecture BYOK (Bring Your Own Key).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AiProvider {
    #[default]
    GoogleGemini,
    OpenAi,
    AnthropicClaude,
    LocalOpenAiCompatible,
}

impl AiProvider {
    pub fn default_model(self) -> &'static str {
        match self {
            AiProvider::GoogleGemini => "gemini-2.5-flash",
            AiProvider::OpenAi => "gpt-4o",
            AiProvider::AnthropicClaude => "claude-sonnet-4-5",
            AiProvider::LocalOpenAiCompatible => "llama3.1",
        }
    }

    pub fn requires_api_key(self) -> bool {
        !matches!(self, AiProvider::LocalOpenAiCompatible)
    }

    pub fn display_label(self) -> &'static str {
        match self {
            AiProvider::GoogleGemini => "Google Gemini",
            AiProvider::OpenAi => "OpenAI",
            AiProvider::AnthropicClaude => "Anthropic Claude",
            AiProvider::LocalOpenAiCompatible => "Serveur Local (Ollama / LM Studio)",
        }
    }
}

/// Métadonnées non sensibles persistées sur disque (aucune clé API n'y figure jamais).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigMetadata {
    pub provider: AiProvider,
    pub model: String,
    pub local_base_url: String,
}

impl Default for AiConfigMetadata {
    fn default() -> Self {
        Self {
            provider: AiProvider::GoogleGemini,
            model: AiProvider::GoogleGemini.default_model().to_string(),
            local_base_url: "http://localhost:11434/v1".to_string(),
        }
    }
}

/// Configuration publique exposée au frontend React (sans jamais exposer la clé API).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigPublic {
    pub provider: AiProvider,
    pub model: String,
    pub local_base_url: String,
    pub has_ai_api_key: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAiConfigRequest {
    pub provider: AiProvider,
    pub model: String,
    pub local_base_url: Option<String>,
    /// Optionnelle : si renseignée (non vide), enregistrée dans Windows Credential Manager.
    pub api_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConnectionTestResult {
    pub ok: bool,
    pub provider: AiProvider,
    pub model: String,
    pub latency_ms: u64,
    pub message: String,
}

/// Priorité structurée échangée dans le protocole JSON IA (`Low` | `Medium` | `High` | `Critical`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Default)]
pub enum AiPriority {
    Low,
    #[default]
    Medium,
    High,
    Critical,
}

impl AiPriority {
    pub fn to_task_priority(self) -> TaskPriority {
        match self {
            AiPriority::Low => TaskPriority::Low,
            AiPriority::Medium => TaskPriority::Normal,
            AiPriority::High => TaskPriority::High,
            AiPriority::Critical => TaskPriority::Urgent,
        }
    }
}

impl<'de> Deserialize<'de> for AiPriority {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        let raw = String::deserialize(deserializer)?;
        let clean = raw.trim().to_lowercase();
        match clean.as_str() {
            "low" | "basse" | "faible" => Ok(AiPriority::Low),
            "medium" | "normal" | "normale" | "moyenne" => Ok(AiPriority::Medium),
            "high" | "haute" | "elevee" | "élevée" => Ok(AiPriority::High),
            "critical" | "urgent" | "urgente" | "critique" => Ok(AiPriority::Critical),
            _ => Ok(AiPriority::Medium),
        }
    }
}

fn default_project_color() -> String {
    "#6366F1".to_string()
}

fn default_task_status() -> String {
    "À faire".to_string()
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTaskChanges {
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub priority: Option<AiPriority>,
    #[serde(default)]
    pub assignee_id: Option<String>,
    #[serde(default)]
    pub start_date: Option<String>,
    #[serde(default)]
    pub due_date: Option<String>,
    #[serde(default)]
    pub estimated_hours: Option<f64>,
}

/// Action élémentaire proposée par le LLM dans un `AiActionPlan`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum AiProposedAction {
    #[serde(rename_all = "camelCase")]
    CreateProject {
        temp_id: String,
        #[serde(default)]
        order: i64,
        name: String,
        #[serde(default)]
        description: String,
        #[serde(default = "default_project_color")]
        color: String,
        #[serde(default)]
        start_date: Option<String>,
        #[serde(default)]
        end_date: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    CreateMilestone {
        temp_id: String,
        #[serde(default)]
        order: i64,
        project_ref: String,
        title: String,
        #[serde(default)]
        due_date: Option<String>,
        #[serde(default)]
        description: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    CreateTask {
        temp_id: String,
        #[serde(default)]
        order: i64,
        project_ref: String,
        title: String,
        #[serde(default)]
        description: Option<String>,
        #[serde(default = "default_task_status")]
        status: String,
        #[serde(default)]
        priority: AiPriority,
        #[serde(default)]
        assignee_ids: Vec<String>,
        #[serde(default)]
        start_date: Option<String>,
        #[serde(default)]
        due_date: Option<String>,
        #[serde(default)]
        estimated_hours: Option<f64>,
        #[serde(default)]
        dependencies: Vec<String>,
        /// Référence optionnelle à un jalon (`tempId`) pour le regroupement dans le SAS.
        #[serde(default)]
        milestone_ref: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    CreateSubtask {
        temp_id: String,
        #[serde(default)]
        order: i64,
        parent_task_ref: String,
        title: String,
        #[serde(default)]
        assignee_id: Option<String>,
        #[serde(default)]
        estimated_hours: Option<f64>,
        #[serde(default)]
        due_date: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    UpdateTask {
        temp_id: String,
        #[serde(default)]
        order: i64,
        task_id: String,
        changes: AiTaskChanges,
    },
}

impl AiProposedAction {
    pub fn temp_id(&self) -> &str {
        match self {
            AiProposedAction::CreateProject { temp_id, .. }
            | AiProposedAction::CreateMilestone { temp_id, .. }
            | AiProposedAction::CreateTask { temp_id, .. }
            | AiProposedAction::CreateSubtask { temp_id, .. }
            | AiProposedAction::UpdateTask { temp_id, .. } => temp_id,
        }
    }

    pub fn order(&self) -> i64 {
        match self {
            AiProposedAction::CreateProject { order, .. }
            | AiProposedAction::CreateMilestone { order, .. }
            | AiProposedAction::CreateTask { order, .. }
            | AiProposedAction::CreateSubtask { order, .. }
            | AiProposedAction::UpdateTask { order, .. } => *order,
        }
    }
}

/// Plan structuré retourné par le LLM avant passage dans le SAS de validation humain.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiActionPlan {
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub actions: Vec<AiProposedAction>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateAiPlanRequest {
    pub space_id: Uuid,
    pub target_project_id: Option<Uuid>,
    pub prompt: String,
    pub locale: Option<String>,
    pub previous_plan: Option<AiActionPlan>,
    pub refinement_instruction: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiExecutionReport {
    pub projects_created: usize,
    pub milestones_created: usize,
    pub tasks_created: usize,
    pub subtasks_created: usize,
    pub tasks_updated: usize,
    pub dependencies_created: usize,
    pub created_project_ids: Vec<Uuid>,
    pub touched_project_ids: Vec<Uuid>,
}

/// Extrait et désérialise de manière robuste un `AiActionPlan` depuis la réponse texte brute d'un LLM
/// (gère les éventuels blocs Markdown ```json ... ``` produits par certains modèles locaux).
pub fn parse_ai_action_plan(raw: &str) -> AppResult<AiActionPlan> {
    let trimmed = raw.trim();
    let without_fences = if trimmed.starts_with("```") {
        let stripped = trimmed
            .trim_start_matches("```json")
            .trim_start_matches("```JSON")
            .trim_start_matches("```")
            .trim();
        stripped.strip_suffix("```").unwrap_or(stripped).trim()
    } else {
        trimmed
    };

    let json_slice = match (without_fences.find('{'), without_fences.rfind('}')) {
        (Some(start), Some(end)) if end >= start => &without_fences[start..=end],
        _ => {
            return Err(AppError::Validation(
                "La réponse du modèle IA ne contient aucun objet JSON valide.".into(),
            ));
        }
    };

    let mut plan: AiActionPlan = serde_json::from_str(json_slice).map_err(|e| {
        AppError::Validation(format!(
            "Réponse JSON IA invalide ou non conforme au schéma AiActionPlan : {e}"
        ))
    })?;

    // Normalisation : garantir des tempId uniques et un ordre cohérent si le modèle les a omis
    for (idx, action) in plan.actions.iter_mut().enumerate() {
        let fallback_id = format!("ai_item_{}", idx + 1);
        match action {
            AiProposedAction::CreateProject {
                temp_id,
                order,
                name,
                color,
                ..
            } => {
                if temp_id.trim().is_empty() {
                    *temp_id = fallback_id;
                }
                if *order == 0 && idx > 0 {
                    *order = idx as i64;
                }
                *name = name.trim().to_string();
                if color.trim().is_empty() {
                    *color = default_project_color();
                }
            }
            AiProposedAction::CreateMilestone {
                temp_id,
                order,
                title,
                ..
            } => {
                if temp_id.trim().is_empty() {
                    *temp_id = fallback_id;
                }
                if *order == 0 && idx > 0 {
                    *order = idx as i64;
                }
                *title = title.trim().to_string();
            }
            AiProposedAction::CreateTask {
                temp_id,
                order,
                title,
                status,
                ..
            } => {
                if temp_id.trim().is_empty() {
                    *temp_id = fallback_id;
                }
                if *order == 0 && idx > 0 {
                    *order = idx as i64;
                }
                *title = title.trim().to_string();
                if status.trim().is_empty() {
                    *status = default_task_status();
                }
            }
            AiProposedAction::CreateSubtask {
                temp_id,
                order,
                title,
                ..
            } => {
                if temp_id.trim().is_empty() {
                    *temp_id = fallback_id;
                }
                if *order == 0 && idx > 0 {
                    *order = idx as i64;
                }
                *title = title.trim().to_string();
            }
            AiProposedAction::UpdateTask { temp_id, order, .. } => {
                if temp_id.trim().is_empty() {
                    *temp_id = fallback_id;
                }
                if *order == 0 && idx > 0 {
                    *order = idx as i64;
                }
            }
        }
    }

    if plan.summary.trim().is_empty() {
        plan.summary = format!("{} action(s) proposée(s) par l'assistant IA.", plan.actions.len());
    }

    Ok(plan)
}
