use crate::domain::rbac::{GlobalRole, ScopeRole};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Space {
    pub id: Uuid,
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
    pub created_by: Uuid,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub effective_role: ScopeRole,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceMember {
    pub space_id: Uuid,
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
pub struct Folder {
    pub id: Uuid,
    pub space_id: Uuid,
    pub name: String,
    pub color: String,
    pub position: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct CreateSpaceInput {
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
    pub created_by: Uuid,
}

#[derive(Debug, Clone)]
pub struct UpdateSpaceInput {
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
}

#[derive(Debug, Clone)]
pub struct CreateFolderInput {
    pub space_id: Uuid,
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone)]
pub struct UpdateFolderInput {
    pub name: String,
    pub color: String,
    pub position: i64,
}
