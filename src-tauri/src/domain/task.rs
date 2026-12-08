use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskPriority {
    Urgent,
    High,
    Normal,
    Low,
}

impl TaskPriority {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Urgent => "urgent",
            Self::High => "high",
            Self::Normal => "normal",
            Self::Low => "low",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "urgent" => Some(Self::Urgent),
            "high" => Some(Self::High),
            "normal" => Some(Self::Normal),
            "low" => Some(Self::Low),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub id: Uuid,
    pub space_id: Uuid,
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChecklistItem {
    pub id: Uuid,
    pub task_id: Uuid,
    pub title: String,
    pub is_done: bool,
    pub position: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Comment {
    pub id: Uuid,
    pub task_id: Uuid,
    pub author_id: Uuid,
    pub author_name: String,
    pub author_color: String,
    pub body_md: String,
    pub mentions: Vec<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: Uuid,
    pub task_id: Uuid,
    pub uploader_id: Uuid,
    pub file_name: String,
    pub mime_type: String,
    pub size_bytes: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentPayload {
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeEntry {
    pub id: Uuid,
    pub task_id: Uuid,
    pub user_id: Uuid,
    pub user_name: String,
    pub started_at: DateTime<Utc>,
    pub ended_at: Option<DateTime<Utc>>,
    pub duration_seconds: i64,
    pub note: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTimeEntry {
    pub id: Uuid,
    pub task_id: Uuid,
    pub task_title: String,
    pub user_id: Uuid,
    pub user_name: String,
    pub started_at: DateTime<Utc>,
    pub ended_at: Option<DateTime<Utc>>,
    pub duration_seconds: i64,
    pub note: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskSummary {
    pub id: Uuid,
    pub project_id: Uuid,
    pub parent_task_id: Option<Uuid>,
    pub status_id: Uuid,
    pub title: String,
    pub description: String,
    pub priority: TaskPriority,
    pub assignee_id: Option<Uuid>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub estimated_minutes: Option<i64>,
    pub position: i64,
    pub is_milestone: bool,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub subtask_count: i64,
    pub checklist_total: i64,
    pub checklist_done: i64,
    pub comment_count: i64,
    pub attachment_count: i64,
    pub tracked_seconds: i64,
    pub active_timer_started_at: Option<DateTime<Utc>>,
    pub tags: Vec<Tag>,
    pub custom_field_values: HashMap<Uuid, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskDetail {
    pub task: TaskSummary,
    pub subtasks: Vec<TaskSummary>,
    pub checklist: Vec<ChecklistItem>,
    pub comments: Vec<Comment>,
    pub attachments: Vec<Attachment>,
    pub time_entries: Vec<TimeEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedView {
    pub id: Uuid,
    pub project_id: Uuid,
    pub user_id: Uuid,
    pub name: String,
    pub view_type: String,
    pub filters_json: String,
    pub is_shared: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskDependency {
    pub id: Uuid,
    pub task_id: Uuid,
    pub depends_on_task_id: Uuid,
    pub dependency_type: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchHit {
    pub entity_type: String,
    pub id: Uuid,
    pub title: String,
    pub subtitle: String,
    pub space_id: Uuid,
    pub project_id: Option<Uuid>,
    pub color: Option<String>,
}

#[derive(Debug, Clone)]
pub struct CreateTaskInput {
    pub project_id: Uuid,
    pub parent_task_id: Option<Uuid>,
    pub status_id: Uuid,
    pub title: String,
    pub description: String,
    pub priority: TaskPriority,
    pub assignee_id: Option<Uuid>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub estimated_minutes: Option<i64>,
    pub is_milestone: bool,
    pub created_by: Uuid,
}

#[derive(Debug, Clone)]
pub struct UpdateTaskInput {
    pub status_id: Uuid,
    pub title: String,
    pub description: String,
    pub priority: TaskPriority,
    pub assignee_id: Option<Uuid>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub estimated_minutes: Option<i64>,
    pub position: i64,
    pub is_milestone: bool,
}

#[derive(Debug, Clone)]
pub struct CreateSavedViewInput {
    pub project_id: Uuid,
    pub user_id: Uuid,
    pub name: String,
    pub view_type: String,
    pub filters_json: String,
    pub is_shared: bool,
}
