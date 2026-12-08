use crate::domain::rbac::{GlobalRole, ScopeRole};
use crate::domain::space::{Folder, Space};
use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StatusCategory {
    Todo,
    InProgress,
    Done,
}

impl StatusCategory {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Todo => "todo",
            Self::InProgress => "in_progress",
            Self::Done => "done",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "todo" => Some(Self::Todo),
            "in_progress" => Some(Self::InProgress),
            "done" => Some(Self::Done),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CustomFieldType {
    Text,
    Number,
    Date,
    Select,
    Checkbox,
    User,
    Url,
    Currency,
}

impl CustomFieldType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Number => "number",
            Self::Date => "date",
            Self::Select => "select",
            Self::Checkbox => "checkbox",
            Self::User => "user",
            Self::Url => "url",
            Self::Currency => "currency",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "text" => Some(Self::Text),
            "number" => Some(Self::Number),
            "date" => Some(Self::Date),
            "select" => Some(Self::Select),
            "checkbox" => Some(Self::Checkbox),
            "user" => Some(Self::User),
            "url" => Some(Self::Url),
            "currency" => Some(Self::Currency),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: Uuid,
    pub space_id: Uuid,
    pub folder_id: Option<Uuid>,
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
    pub is_template: bool,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub end_date: Option<String>,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub effective_role: ScopeRole,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectMember {
    pub project_id: Uuid,
    pub user_id: Uuid,
    pub email: String,
    pub display_name: String,
    pub avatar_color: String,
    pub global_role: GlobalRole,
    pub role: ScopeRole,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectStatus {
    pub id: Uuid,
    pub project_id: Uuid,
    pub name: String,
    pub color: String,
    pub category: StatusCategory,
    pub position: i64,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomField {
    pub id: Uuid,
    pub project_id: Uuid,
    pub name: String,
    pub field_type: CustomFieldType,
    pub options: Vec<String>,
    pub position: i64,
    pub is_required: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceTreeNode {
    pub space: Space,
    pub folders: Vec<Folder>,
    pub projects: Vec<Project>,
}

#[derive(Debug, Clone)]
pub struct CreateProjectInput {
    pub space_id: Uuid,
    pub folder_id: Option<Uuid>,
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
    pub is_template: bool,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub end_date: Option<String>,
    pub created_by: Uuid,
}

#[derive(Debug, Clone)]
pub struct UpdateProjectInput {
    pub folder_id: Option<Uuid>,
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
    pub is_template: bool,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub end_date: Option<String>,
}

#[derive(Debug, Clone)]
pub struct CloneTemplateInput {
    pub template_id: Uuid,
    pub target_space_id: Uuid,
    pub target_folder_id: Option<Uuid>,
    pub new_name: String,
    pub new_start_date: Option<NaiveDate>,
    pub created_by: Uuid,
}

#[derive(Debug, Clone)]
pub struct CreateStatusInput {
    pub project_id: Uuid,
    pub name: String,
    pub color: String,
    pub category: StatusCategory,
}

#[derive(Debug, Clone)]
pub struct UpdateStatusInput {
    pub name: String,
    pub color: String,
    pub category: StatusCategory,
    pub position: i64,
}

#[derive(Debug, Clone)]
pub struct CreateCustomFieldInput {
    pub project_id: Uuid,
    pub name: String,
    pub field_type: CustomFieldType,
    pub options: Vec<String>,
    pub is_required: bool,
}

#[derive(Debug, Clone)]
pub struct UpdateCustomFieldInput {
    pub name: String,
    pub options: Vec<String>,
    pub is_required: bool,
    pub position: i64,
}
