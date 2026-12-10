use crate::domain::error::{AppError, AppResult};
use crate::domain::project::SpaceTreeNode;
use crate::domain::rbac::{has_permission, GlobalRole, Permission, ScopeRole};
use crate::domain::space::{
    CreateFolderInput, CreateSpaceInput, Folder, Space, SpaceMember, UpdateFolderInput,
    UpdateSpaceInput,
};
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSpaceRequest {
    pub name: String,
    pub description: Option<String>,
    pub color: Option<String>,
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSpaceRequest {
    pub space_id: Uuid,
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetSpaceMemberRequest {
    pub space_id: Uuid,
    pub user_id: Uuid,
    pub role: ScopeRole,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateFolderRequest {
    pub space_id: Uuid,
    pub name: String,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFolderRequest {
    pub folder_id: Uuid,
    pub name: String,
    pub color: String,
    pub position: i64,
}

fn require_space_permission(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    permission: Permission,
) -> AppResult<()> {
    let role = store.get_space_role(space_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, permission) {
        return Err(AppError::Forbidden(
            "Droits insuffisants sur cet espace.".into(),
        ));
    }
    Ok(())
}

pub fn get_workspace_tree(
    store: &dyn DataStore,
    actor: &UserProfile,
    include_templates: bool,
) -> AppResult<Vec<SpaceTreeNode>> {
    let spaces = store.list_spaces_for_user(actor.id, actor.global_role)?;
    let mut tree = Vec::with_capacity(spaces.len());

    for space in spaces {
        let folders = store.list_folders(space.id)?;
        let projects = store.list_projects_for_user(
            space.id,
            actor.id,
            actor.global_role,
            include_templates,
        )?;
        tree.push(SpaceTreeNode {
            space,
            folders,
            projects,
        });
    }

    Ok(tree)
}

fn ensure_unique_space_name(
    store: &dyn DataStore,
    raw_name: &str,
    exclude_space_id: Option<Uuid>,
) -> AppResult<String> {
    let trimmed = raw_name.trim();
    if trimmed.is_empty() {
        return Err(AppError::Validation("Le nom de l'espace est requis.".into()));
    }
    let normalized = trimmed.to_lowercase();
    for existing in store.list_spaces_for_user(Uuid::nil(), GlobalRole::Admin)? {
        if Some(existing.id) == exclude_space_id {
            continue;
        }
        if existing.name.trim().to_lowercase() == normalized {
            return Err(AppError::Validation(format!(
                "Un espace nommé « {} » existe déjà. Choisissez un nom unique.",
                existing.name.trim()
            )));
        }
    }
    Ok(trimmed.to_string())
}

pub fn create_space(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateSpaceRequest,
) -> AppResult<Space> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Seul un administrateur global peut créer un espace.".into(),
        ));
    }
    let name = ensure_unique_space_name(store, &req.name, None)?;

    let space = store.create_space(CreateSpaceInput {
        name,
        description: req.description.unwrap_or_default(),
        color: req
            .color
            .filter(|c| !c.trim().is_empty())
            .unwrap_or_else(|| "#6366F1".into()),
        icon: req
            .icon
            .filter(|i| !i.trim().is_empty())
            .unwrap_or_else(|| "folder-kanban".into()),
        created_by: actor.id,
    })?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "space.created",
        "space",
        &space.id.to_string(),
        None,
        Some(&format!(r#"{{"name":"{}"}}"#, space.name)),
    );

    Ok(space)
}

pub fn update_space(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: UpdateSpaceRequest,
) -> AppResult<Space> {
    require_space_permission(store, actor, req.space_id, Permission::ManageProjectStructure)?;
    let name = ensure_unique_space_name(store, &req.name, Some(req.space_id))?;

    let space = store.update_space(
        req.space_id,
        UpdateSpaceInput {
            name,
            description: req.description,
            color: req.color,
            icon: req.icon,
        },
    )?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "space.updated",
        "space",
        &space.id.to_string(),
        None,
        Some(&format!(r#"{{"name":"{}"}}"#, space.name)),
    );

    Ok(space)
}

pub fn delete_space(store: &dyn DataStore, actor: &UserProfile, space_id: Uuid) -> AppResult<()> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Seul un administrateur global peut supprimer un espace.".into(),
        ));
    }
    store.delete_space(space_id)?;
    let _ = store.record_audit_log(
        Some(actor.id),
        "space.deleted",
        "space",
        &space_id.to_string(),
        None,
        None,
    );
    Ok(())
}

pub fn list_space_members(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
) -> AppResult<Vec<SpaceMember>> {
    require_space_permission(store, actor, space_id, Permission::ReadContent)?;
    store.list_space_members(space_id)
}

pub fn upsert_space_member(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: SetSpaceMemberRequest,
) -> AppResult<Vec<SpaceMember>> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Seul un administrateur global peut gérer les droits d'accès aux espaces.".into(),
        ));
    }
    store.upsert_space_member(req.space_id, req.user_id, req.role)?;
    let _ = store.record_audit_log(
        Some(actor.id),
        "space.member_upserted",
        "space",
        &req.space_id.to_string(),
        None,
        Some(&format!(r#"{{"userId":"{}","role":"{:?}"}}"#, req.user_id, req.role)),
    );
    store.list_space_members(req.space_id)
}

pub fn remove_space_member(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    user_id: Uuid,
) -> AppResult<Vec<SpaceMember>> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Seul un administrateur global peut retirer un membre d'un espace.".into(),
        ));
    }
    if user_id == actor.id {
        return Err(AppError::Validation(
            "Impossible de vous retirer vous-même de cet espace.".into(),
        ));
    }
    if let Some(target) = store.find_user_by_id(user_id)? {
        if target.global_role == GlobalRole::Admin {
            return Err(AppError::Validation(
                "Impossible de retirer un administrateur global d'un espace.".into(),
            ));
        }
    }
    store.remove_space_member(space_id, user_id)?;
    let _ = store.record_audit_log(
        Some(actor.id),
        "space.member_removed",
        "space",
        &space_id.to_string(),
        None,
        Some(&format!(r#"{{"userId":"{user_id}"}}"#)),
    );
    store.list_space_members(space_id)
}

pub fn create_folder(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateFolderRequest,
) -> AppResult<Folder> {
    require_space_permission(store, actor, req.space_id, Permission::ManageProjectStructure)?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du dossier est requis.".into()));
    }
    store.create_folder(CreateFolderInput {
        space_id: req.space_id,
        name: req.name,
        color: req
            .color
            .filter(|c| !c.trim().is_empty())
            .unwrap_or_else(|| "#64748B".into()),
    })
}

pub fn update_folder(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: UpdateFolderRequest,
) -> AppResult<Folder> {
    let existing = store
        .get_folder(req.folder_id)?
        .ok_or_else(|| AppError::NotFound("Dossier introuvable.".into()))?;
    require_space_permission(store, actor, existing.space_id, Permission::ManageProjectStructure)?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du dossier est requis.".into()));
    }
    store.update_folder(
        req.folder_id,
        UpdateFolderInput {
            name: req.name,
            color: req.color,
            position: req.position,
        },
    )
}

pub fn delete_folder(store: &dyn DataStore, actor: &UserProfile, folder_id: Uuid) -> AppResult<()> {
    let existing = store
        .get_folder(folder_id)?
        .ok_or_else(|| AppError::NotFound("Dossier introuvable.".into()))?;
    require_space_permission(store, actor, existing.space_id, Permission::ManageProjectStructure)?;
    store.delete_folder(folder_id)
}
