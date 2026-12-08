use crate::domain::error::{AppError, AppResult};
use crate::domain::project::{
    CloneTemplateInput, CreateCustomFieldInput, CreateProjectInput, CreateStatusInput, CustomField,
    CustomFieldType, Project, ProjectMember, ProjectStatus, StatusCategory,
    UpdateCustomFieldInput, UpdateProjectInput, UpdateStatusInput,
};
use crate::domain::rbac::{has_permission, GlobalRole, Permission, ScopeRole};
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDetails {
    pub project: Project,
    pub statuses: Vec<ProjectStatus>,
    pub custom_fields: Vec<CustomField>,
    pub members: Vec<ProjectMember>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectRequest {
    pub space_id: Uuid,
    pub folder_id: Option<Uuid>,
    pub name: String,
    pub description: Option<String>,
    pub color: Option<String>,
    pub icon: Option<String>,
    pub is_template: Option<bool>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    #[serde(default)]
    pub end_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectRequest {
    pub project_id: Uuid,
    pub folder_id: Option<Uuid>,
    pub name: String,
    pub description: String,
    pub color: String,
    pub icon: String,
    pub is_template: bool,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    #[serde(default)]
    pub end_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CloneTemplateRequest {
    pub template_id: Uuid,
    pub target_space_id: Uuid,
    pub target_folder_id: Option<Uuid>,
    pub new_name: String,
    pub new_start_date: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetProjectMemberRequest {
    pub project_id: Uuid,
    pub user_id: Uuid,
    pub role: ScopeRole,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateStatusRequest {
    pub project_id: Uuid,
    pub name: String,
    pub color: String,
    pub category: StatusCategory,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatusRequest {
    pub status_id: Uuid,
    pub name: String,
    pub color: String,
    pub category: StatusCategory,
    pub position: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCustomFieldRequest {
    pub project_id: Uuid,
    pub name: String,
    pub field_type: CustomFieldType,
    pub options: Option<Vec<String>>,
    pub is_required: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCustomFieldRequest {
    pub field_id: Uuid,
    pub name: String,
    pub options: Vec<String>,
    pub is_required: bool,
    pub position: i64,
}

fn require_space_perm(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    perm: Permission,
) -> AppResult<()> {
    let role = store.get_space_role(space_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, perm) {
        return Err(AppError::Forbidden(
            "Droits insuffisants sur cet espace.".into(),
        ));
    }
    Ok(())
}

fn require_project_perm(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
    perm: Permission,
) -> AppResult<()> {
    let role = store.get_effective_project_role(project_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, perm) {
        return Err(AppError::Forbidden(
            "Droits insuffisants sur ce projet.".into(),
        ));
    }
    Ok(())
}

pub fn get_project_details(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<ProjectDetails> {
    let project = store
        .get_project(project_id, actor.id, actor.global_role)?
        .ok_or_else(|| AppError::Forbidden("Projet introuvable ou accès refusé.".into()))?;
    let statuses = store.list_project_statuses(project_id)?;
    let custom_fields = store.list_custom_fields(project_id)?;
    let members = store.list_project_members(project_id)?;

    Ok(ProjectDetails {
        project,
        statuses,
        custom_fields,
        members,
    })
}

pub fn list_templates(store: &dyn DataStore, actor: &UserProfile) -> AppResult<Vec<Project>> {
    store.list_templates_for_user(actor.id, actor.global_role)
}

fn ensure_unique_project_name(
    store: &dyn DataStore,
    actor_id: Uuid,
    candidate_name: &str,
    exclude_project_id: Option<Uuid>,
) -> AppResult<()> {
    let target = candidate_name.trim().to_lowercase();
    let spaces = store.list_spaces_for_user(actor_id, crate::domain::rbac::GlobalRole::Admin)?;
    for space in spaces {
        let projects = store.list_projects_for_user(
            space.id,
            actor_id,
            crate::domain::rbac::GlobalRole::Admin,
            true,
        )?;
        if projects
            .iter()
            .any(|p| Some(p.id) != exclude_project_id && p.name.trim().to_lowercase() == target)
        {
            return Err(AppError::Validation(
                "Un projet portant ce nom existe déjà. Veuillez choisir un nom unique.".into(),
            ));
        }
    }
    Ok(())
}

pub fn create_project(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateProjectRequest,
) -> AppResult<Project> {
    require_space_perm(store, actor, req.space_id, Permission::ManageProjectStructure)?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du projet est requis.".into()));
    }
    ensure_unique_project_name(store, actor.id, &req.name, None)?;

    let project = store.create_project(CreateProjectInput {
        space_id: req.space_id,
        folder_id: req.folder_id,
        name: req.name,
        description: req.description.unwrap_or_default(),
        color: req
            .color
            .filter(|c| !c.trim().is_empty())
            .unwrap_or_else(|| "#6366F1".into()),
        icon: req
            .icon
            .filter(|i| !i.trim().is_empty())
            .unwrap_or_else(|| "briefcase".into()),
        is_template: req.is_template.unwrap_or(false),
        start_date: req.start_date.filter(|s| !s.trim().is_empty()),
        due_date: req.due_date.filter(|s| !s.trim().is_empty()),
        end_date: req.end_date.filter(|s| !s.trim().is_empty()),
        created_by: actor.id,
    })?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "project.created",
        "project",
        &project.id.to_string(),
        None,
        Some(&format!(
            r#"{{"name":"{}","isTemplate":{}}}"#,
            project.name, project.is_template
        )),
    );

    Ok(project)
}

pub fn update_project(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: UpdateProjectRequest,
) -> AppResult<Project> {
    require_project_perm(store, actor, req.project_id, Permission::ManageProjectStructure)?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du projet est requis.".into()));
    }
    ensure_unique_project_name(store, actor.id, &req.name, Some(req.project_id))?;

    let project = store.update_project(
        req.project_id,
        UpdateProjectInput {
            folder_id: req.folder_id,
            name: req.name,
            description: req.description,
            color: req.color,
            icon: req.icon,
            is_template: req.is_template,
            start_date: req.start_date.filter(|s| !s.trim().is_empty()),
            due_date: req.due_date.filter(|s| !s.trim().is_empty()),
            end_date: req.end_date.filter(|s| !s.trim().is_empty()),
        },
    )?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "project.updated",
        "project",
        &project.id.to_string(),
        None,
        Some(&format!(r#"{{"name":"{}"}}"#, project.name)),
    );

    Ok(project)
}

pub fn delete_project(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<()> {
    require_project_perm(store, actor, project_id, Permission::ManageProjectStructure)?;
    store.delete_project(project_id)?;
    let _ = store.record_audit_log(
        Some(actor.id),
        "project.deleted",
        "project",
        &project_id.to_string(),
        None,
        None,
    );
    Ok(())
}

pub fn clone_template(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CloneTemplateRequest,
) -> AppResult<Project> {
    require_project_perm(store, actor, req.template_id, Permission::ReadContent)?;
    require_space_perm(
        store,
        actor,
        req.target_space_id,
        Permission::ManageProjectStructure,
    )?;

    if req.new_name.trim().is_empty() {
        return Err(AppError::Validation(
            "Le nom du nouveau projet est requis.".into(),
        ));
    }
    ensure_unique_project_name(store, actor.id, &req.new_name, None)?;

    let parsed_start = match req.new_start_date.filter(|s| !s.trim().is_empty()) {
        Some(raw) => Some(NaiveDate::parse_from_str(raw.trim(), "%Y-%m-%d").map_err(|_| {
            AppError::Validation("Format de date invalide (attendu : AAAA-MM-JJ).".into())
        })?),
        None => None,
    };

    let project = store.clone_project_from_template(CloneTemplateInput {
        template_id: req.template_id,
        target_space_id: req.target_space_id,
        target_folder_id: req.target_folder_id,
        new_name: req.new_name,
        new_start_date: parsed_start,
        created_by: actor.id,
    })?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "project.cloned_from_template",
        "project",
        &project.id.to_string(),
        None,
        Some(&format!(
            r#"{{"templateId":"{}","name":"{}"}}"#,
            req.template_id, project.name
        )),
    );

    Ok(project)
}

pub fn upsert_project_member(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: SetProjectMemberRequest,
) -> AppResult<Vec<ProjectMember>> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Seul un administrateur global peut gérer les droits d'accès aux projets.".into(),
        ));
    }
    store.upsert_project_member(req.project_id, req.user_id, req.role)?;
    store.list_project_members(req.project_id)
}

pub fn remove_project_member(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
    user_id: Uuid,
) -> AppResult<Vec<ProjectMember>> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Seul un administrateur global peut retirer un droit d'accès projet.".into(),
        ));
    }
    if user_id == actor.id {
        return Err(AppError::Validation(
            "Impossible de vous retirer vous-même de ce projet.".into(),
        ));
    }
    store.remove_project_member(project_id, user_id)?;
    store.list_project_members(project_id)
}

pub fn create_status(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateStatusRequest,
) -> AppResult<ProjectStatus> {
    require_project_perm(store, actor, req.project_id, Permission::ManageProjectStructure)?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du statut est requis.".into()));
    }
    store.create_project_status(CreateStatusInput {
        project_id: req.project_id,
        name: req.name,
        color: req.color,
        category: req.category,
    })
}

pub fn update_status(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: UpdateStatusRequest,
) -> AppResult<ProjectStatus> {
    let existing = store
        .get_project_status(req.status_id)?
        .ok_or_else(|| AppError::NotFound("Statut introuvable.".into()))?;
    require_project_perm(
        store,
        actor,
        existing.project_id,
        Permission::ManageProjectStructure,
    )?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du statut est requis.".into()));
    }
    store.update_project_status(
        req.status_id,
        UpdateStatusInput {
            name: req.name,
            color: req.color,
            category: req.category,
            position: req.position,
        },
    )
}

pub fn reorder_statuses(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
    ordered_ids: Vec<Uuid>,
) -> AppResult<Vec<ProjectStatus>> {
    require_project_perm(store, actor, project_id, Permission::ManageProjectStructure)?;
    store.reorder_project_statuses(project_id, &ordered_ids)
}

pub fn delete_status(
    store: &dyn DataStore,
    actor: &UserProfile,
    status_id: Uuid,
    fallback_status_id: Option<Uuid>,
) -> AppResult<()> {
    let existing = store
        .get_project_status(status_id)?
        .ok_or_else(|| AppError::NotFound("Statut introuvable.".into()))?;
    require_project_perm(
        store,
        actor,
        existing.project_id,
        Permission::ManageProjectStructure,
    )?;
    store.delete_project_status(status_id, fallback_status_id)
}

pub fn create_custom_field(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateCustomFieldRequest,
) -> AppResult<CustomField> {
    require_project_perm(store, actor, req.project_id, Permission::ManageProjectStructure)?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation(
            "Le nom du champ personnalisé est requis.".into(),
        ));
    }
    let options: Vec<String> = req
        .options
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    store.create_custom_field(CreateCustomFieldInput {
        project_id: req.project_id,
        name: req.name,
        field_type: req.field_type,
        options,
        is_required: req.is_required.unwrap_or(false),
    })
}

pub fn update_custom_field(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: UpdateCustomFieldRequest,
) -> AppResult<CustomField> {
    let existing = store
        .get_custom_field(req.field_id)?
        .ok_or_else(|| AppError::NotFound("Champ personnalisé introuvable.".into()))?;
    require_project_perm(
        store,
        actor,
        existing.project_id,
        Permission::ManageProjectStructure,
    )?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation(
            "Le nom du champ personnalisé est requis.".into(),
        ));
    }
    let options: Vec<String> = req
        .options
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    store.update_custom_field(
        req.field_id,
        UpdateCustomFieldInput {
            name: req.name,
            options,
            is_required: req.is_required,
            position: req.position,
        },
    )
}

pub fn delete_custom_field(
    store: &dyn DataStore,
    actor: &UserProfile,
    field_id: Uuid,
) -> AppResult<()> {
    let existing = store
        .get_custom_field(field_id)?
        .ok_or_else(|| AppError::NotFound("Champ personnalisé introuvable.".into()))?;
    require_project_perm(
        store,
        actor,
        existing.project_id,
        Permission::ManageProjectStructure,
    )?;
    store.delete_custom_field(field_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::rbac::GlobalRole;
    use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
    use crate::security::crypto::MasterKey;
    use crate::services::admin_service::{self, AdminCreateUserRequest, AdminUpdateUserRequest};
    use crate::services::auth_service::{self, SetupFirstAdminRequest};
    use crate::services::space_service::{self, CreateSpaceRequest, SetSpaceMemberRequest};
    use tempfile::tempdir;

    #[test]
    fn enforces_granular_rbac_across_spaces_and_project_overrides() {
        let dir = tempdir().expect("tempdir");
        let store = SqliteEncryptedStore::open(dir.path().join("rbac.nxdb"), MasterKey::generate())
            .expect("open");

        let admin = auth_service::setup_first_admin(
            &store,
            SetupFirstAdminRequest {
                email: "admin@nexus.fr".into(),
                display_name: "Admin".into(),
                password: "Password123!".into(),
                confirm_password: "Password123!".into(),
                locale: Some("fr".into()),
            },
        )
        .expect("admin");

        // Impossible de désactiver ou rétrograder son propre compte administrateur
        let demote_err = admin_service::update_user(
            &store,
            &admin,
            AdminUpdateUserRequest {
                user_id: admin.id,
                display_name: admin.display_name.clone(),
                first_name: None,
                last_name: None,
                phone: None,
                organization: None,
                job_title: None,
                department: None,
                notes: None,
                global_role: GlobalRole::Member,
                is_active: true,
                avatar_color: admin.avatar_color.clone(),
                locale: "fr".into(),
            },
        );
        assert!(matches!(demote_err, Err(AppError::Validation(_))));

        let alice = admin_service::create_user(
            &store,
            &admin,
            AdminCreateUserRequest {
                email: "alice@nexus.fr".into(),
                display_name: "Alice".into(),
                first_name: Some("Alice".into()),
                last_name: Some("Martin".into()),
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
        .expect("alice");

        let space = space_service::create_space(
            &store,
            &admin,
            CreateSpaceRequest {
                name: "R&D".into(),
                description: None,
                color: None,
                icon: None,
            },
        )
        .expect("space");

        let proj_a = create_project(
            &store,
            &admin,
            CreateProjectRequest {
                space_id: space.id,
                folder_id: None,
                name: "Projet A".into(),
                description: None,
                color: None,
                icon: None,
                is_template: Some(false),
                start_date: None,
                due_date: None,
                end_date: None,
            },
        )
        .expect("proj a");

        let proj_b = create_project(
            &store,
            &admin,
            CreateProjectRequest {
                space_id: space.id,
                folder_id: None,
                name: "Projet B".into(),
                description: None,
                color: None,
                icon: None,
                is_template: Some(false),
                start_date: None,
                due_date: None,
                end_date: None,
            },
        )
        .expect("proj b");

        // Sans droit : Alice ne voit aucun espace
        assert!(space_service::get_workspace_tree(&store, &alice, true)
            .expect("tree")
            .is_empty());

        // Droit READER sur l'espace -> Alice voit les 2 projets mais ne peut pas modifier la structure
        space_service::upsert_space_member(
            &store,
            &admin,
            SetSpaceMemberRequest {
                space_id: space.id,
                user_id: alice.id,
                role: ScopeRole::Reader,
            },
        )
        .expect("set reader");

        let tree = space_service::get_workspace_tree(&store, &alice, true).expect("tree");
        assert_eq!(tree.len(), 1);
        assert_eq!(tree[0].projects.len(), 2);

        assert!(matches!(
            create_status(
                &store,
                &alice,
                CreateStatusRequest {
                    project_id: proj_a.id,
                    name: "Bloqué".into(),
                    color: "#EF4444".into(),
                    category: StatusCategory::InProgress,
                },
            ),
            Err(AppError::Forbidden(_))
        ));

        // Surcharge ADMIN sur Projet A -> Alice peut ajouter un statut sur Projet A, pas sur Projet B
        upsert_project_member(
            &store,
            &admin,
            SetProjectMemberRequest {
                project_id: proj_a.id,
                user_id: alice.id,
                role: ScopeRole::Admin,
            },
        )
        .expect("override admin");

        let st = create_status(
            &store,
            &alice,
            CreateStatusRequest {
                project_id: proj_a.id,
                name: "En revue".into(),
                color: "#8B5CF6".into(),
                category: StatusCategory::InProgress,
            },
        )
        .expect("status allowed on proj A");
        assert_eq!(st.name, "En revue");

        assert!(matches!(
            create_status(
                &store,
                &alice,
                CreateStatusRequest {
                    project_id: proj_b.id,
                    name: "Interdit".into(),
                    color: "#8B5CF6".into(),
                    category: StatusCategory::InProgress,
                },
            ),
            Err(AppError::Forbidden(_))
        ));
    }
}
