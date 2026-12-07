use crate::domain::project::{CustomField, Project, ProjectStatus};
use crate::domain::task::{TaskDependency, TaskPriority, TaskSummary};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogEntry {
    pub id: Uuid,
    pub actor_id: Option<Uuid>,
    pub actor_name: Option<String>,
    pub actor_email: Option<String>,
    pub action: String,
    pub entity_type: String,
    pub entity_id: String,
    pub before_json: Option<String>,
    pub after_json: Option<String>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLogFilter {
    pub entity_type: Option<String>,
    pub action_prefix: Option<String>,
    pub search: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectExportBundle {
    pub schema_version: u32,
    pub exported_at: DateTime<Utc>,
    pub project: Project,
    pub statuses: Vec<ProjectStatus>,
    pub custom_fields: Vec<CustomField>,
    pub tasks: Vec<TaskSummary>,
    pub dependencies: Vec<TaskDependency>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedTaskRow {
    pub title: String,
    pub description: Option<String>,
    pub status_name: Option<String>,
    pub priority: Option<TaskPriority>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub estimated_minutes: Option<i64>,
    pub is_milestone: Option<bool>,
}
