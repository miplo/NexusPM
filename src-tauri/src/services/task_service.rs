use crate::domain::error::{AppError, AppResult};
use crate::domain::rbac::{has_permission, Permission};
use crate::domain::task::{
    Attachment, AttachmentPayload, ChecklistItem, Comment, CreateSavedViewInput, CreateTaskInput,
    GlobalSearchHit, ProjectTimeEntry, SavedView, Tag, TaskDependency, TaskDetail, TaskPriority,
    TaskSummary, TimeEntry, UpdateTaskInput,
};
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use serde::Deserialize;
use uuid::Uuid;

const MAX_ATTACHMENT_BYTES: usize = 15 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateTaskRequest {
    pub project_id: Uuid,
    pub parent_task_id: Option<Uuid>,
    pub status_id: Option<Uuid>,
    pub title: String,
    pub description: Option<String>,
    pub priority: Option<TaskPriority>,
    pub assignee_id: Option<Uuid>,
    pub start_date: Option<String>,
    pub due_date: Option<String>,
    pub estimated_minutes: Option<i64>,
    pub is_milestone: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTaskRequest {
    pub task_id: Uuid,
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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveTaskRequest {
    pub task_id: Uuid,
    pub status_id: Uuid,
    pub position: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddAttachmentRequest {
    pub task_id: Uuid,
    pub file_name: String,
    pub mime_type: String,
    pub data_base64: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateSavedViewRequest {
    pub project_id: Uuid,
    pub name: String,
    pub view_type: String,
    pub filters_json: String,
    pub is_shared: bool,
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

fn require_task_perm(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    perm: Permission,
) -> AppResult<Uuid> {
    let project_id = store
        .get_task_project_id(task_id)?
        .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))?;
    require_project_perm(store, actor, project_id, perm)?;
    Ok(project_id)
}

/// Extrait les identifiants mentionnés via `@nom` ou `@email` dans un commentaire Markdown.
pub fn extract_mentions(body: &str) -> Vec<String> {
    let mut mentions = Vec::new();
    for token in body.split_whitespace() {
        if let Some(rest) = token.strip_prefix('@') {
            let clean = rest
                .trim_matches(|c: char| matches!(c, ',' | '.' | ';' | ':' | '!' | '?' | ')' | ']'))
                .to_string();
            if !clean.is_empty() && !mentions.contains(&clean) {
                mentions.push(clean);
            }
        }
    }
    mentions
}

pub fn list_project_tasks(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<Vec<TaskSummary>> {
    require_project_perm(store, actor, project_id, Permission::ReadContent)?;
    store.list_project_tasks(project_id)
}

pub fn list_project_all_tasks(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<Vec<TaskSummary>> {
    require_project_perm(store, actor, project_id, Permission::ReadContent)?;
    store.list_project_all_tasks(project_id)
}

pub fn reparent_task(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    new_parent_id: Option<Uuid>,
) -> AppResult<TaskSummary> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.reparent_task(task_id, new_parent_id)
}

pub fn get_task_detail(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
) -> AppResult<TaskDetail> {
    require_task_perm(store, actor, task_id, Permission::ReadContent)?;
    store
        .get_task_detail(task_id)?
        .ok_or_else(|| AppError::NotFound("Tâche introuvable.".into()))
}

pub fn create_task(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateTaskRequest,
) -> AppResult<TaskSummary> {
    require_project_perm(store, actor, req.project_id, Permission::WriteTask)?;
    if req.title.trim().is_empty() {
        return Err(AppError::Validation("Le titre de la tâche est requis.".into()));
    }

    let status_id = match req.status_id {
        Some(id) => id,
        None => store
            .list_project_statuses(req.project_id)?
            .into_iter()
            .next()
            .map(|s| s.id)
            .ok_or_else(|| AppError::Validation("Aucun statut configuré sur ce projet.".into()))?,
    };

    let mut start_date = req.start_date.filter(|s| !s.trim().is_empty());
    let mut due_date = req.due_date.filter(|s| !s.trim().is_empty());
    let mut assignee_id = req.assignee_id;

    // Une sous-tâche hérite par défaut des dates de début / d'échéance et de l'assigné de sa tâche parente
    if let Some(parent_id) = req.parent_task_id {
        if start_date.is_none() || due_date.is_none() || assignee_id.is_none() {
            if let Some(parent_detail) = store.get_task_detail(parent_id)? {
                if start_date.is_none() {
                    start_date = parent_detail.task.start_date;
                }
                if due_date.is_none() {
                    due_date = parent_detail.task.due_date;
                }
                if assignee_id.is_none() {
                    assignee_id = parent_detail.task.assignee_id;
                }
            }
        }
    }

    let created = store.create_task(CreateTaskInput {
        project_id: req.project_id,
        parent_task_id: req.parent_task_id,
        status_id,
        title: req.title,
        description: req.description.unwrap_or_default(),
        priority: req.priority.unwrap_or(TaskPriority::Normal),
        assignee_id,
        start_date,
        due_date,
        estimated_minutes: req.estimated_minutes,
        is_milestone: req.is_milestone.unwrap_or(false),
        created_by: actor.id,
    })?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "task.created",
        "task",
        &created.id.to_string(),
        None,
        Some(&format!(r#"{{"title":"{}"}}"#, created.title)),
    );

    Ok(created)
}

pub fn update_task(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: UpdateTaskRequest,
) -> AppResult<TaskSummary> {
    require_task_perm(store, actor, req.task_id, Permission::WriteTask)?;
    if req.title.trim().is_empty() {
        return Err(AppError::Validation("Le titre de la tâche est requis.".into()));
    }

    store.update_task(
        req.task_id,
        UpdateTaskInput {
            status_id: req.status_id,
            title: req.title,
            description: req.description,
            priority: req.priority,
            assignee_id: req.assignee_id,
            start_date: req.start_date.filter(|s| !s.trim().is_empty()),
            due_date: req.due_date.filter(|s| !s.trim().is_empty()),
            estimated_minutes: req.estimated_minutes,
            position: req.position,
            is_milestone: req.is_milestone,
        },
    )
}

pub fn move_task(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: MoveTaskRequest,
) -> AppResult<TaskSummary> {
    require_task_perm(store, actor, req.task_id, Permission::WriteTask)?;
    store.move_task(req.task_id, req.status_id, req.position)
}

pub fn delete_task(store: &dyn DataStore, actor: &UserProfile, task_id: Uuid) -> AppResult<()> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.delete_task(task_id)?;
    let _ = store.record_audit_log(
        Some(actor.id),
        "task.deleted",
        "task",
        &task_id.to_string(),
        None,
        None,
    );
    Ok(())
}

pub fn add_checklist_item(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    title: String,
) -> AppResult<ChecklistItem> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    if title.trim().is_empty() {
        return Err(AppError::Validation("Le libellé de la checklist est requis.".into()));
    }
    store.add_checklist_item(task_id, &title)
}

pub fn toggle_checklist_item(
    store: &dyn DataStore,
    actor: &UserProfile,
    item_id: Uuid,
    is_done: bool,
) -> AppResult<ChecklistItem> {
    let task_id = store
        .get_checklist_task_id(item_id)?
        .ok_or_else(|| AppError::NotFound("Élément de checklist introuvable.".into()))?;
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.toggle_checklist_item(item_id, is_done)
}

pub fn delete_checklist_item(
    store: &dyn DataStore,
    actor: &UserProfile,
    item_id: Uuid,
) -> AppResult<()> {
    let task_id = store
        .get_checklist_task_id(item_id)?
        .ok_or_else(|| AppError::NotFound("Élément de checklist introuvable.".into()))?;
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.delete_checklist_item(item_id)
}

pub fn list_space_tags(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
) -> AppResult<Vec<Tag>> {
    let role = store.get_space_role(space_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, Permission::ReadContent) {
        return Err(AppError::Forbidden("Accès refusé à cet espace.".into()));
    }
    store.list_space_tags(space_id)
}

pub fn create_tag(
    store: &dyn DataStore,
    actor: &UserProfile,
    space_id: Uuid,
    name: String,
    color: String,
) -> AppResult<Tag> {
    let role = store.get_space_role(space_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, Permission::WriteTask) {
        return Err(AppError::Forbidden("Droits insuffisants pour créer un tag.".into()));
    }
    if name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du tag est requis.".into()));
    }
    store.create_tag(space_id, &name, &color)
}

pub fn attach_tag(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    tag_id: Uuid,
) -> AppResult<()> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.attach_tag(task_id, tag_id)
}

pub fn detach_tag(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    tag_id: Uuid,
) -> AppResult<()> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.detach_tag(task_id, tag_id)
}

pub fn set_custom_field_value(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    custom_field_id: Uuid,
    value: Option<serde_json::Value>,
) -> AppResult<()> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.set_custom_field_value(task_id, custom_field_id, value)
}

pub fn add_comment(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    body_md: String,
) -> AppResult<Comment> {
    require_task_perm(store, actor, task_id, Permission::PostCommentOrChat)?;
    if body_md.trim().is_empty() {
        return Err(AppError::Validation("Le commentaire ne peut pas être vide.".into()));
    }
    let mentions = extract_mentions(&body_md);
    store.add_comment(task_id, actor.id, &body_md, &mentions)
}

pub fn delete_comment(
    store: &dyn DataStore,
    actor: &UserProfile,
    comment_id: Uuid,
) -> AppResult<()> {
    let (task_id, author_id) = store
        .get_comment_meta(comment_id)?
        .ok_or_else(|| AppError::NotFound("Commentaire introuvable.".into()))?;
    if author_id != actor.id {
        require_task_perm(store, actor, task_id, Permission::ManageProjectStructure)?;
    } else {
        require_task_perm(store, actor, task_id, Permission::PostCommentOrChat)?;
    }
    store.delete_comment(comment_id)
}

pub fn add_attachment(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: AddAttachmentRequest,
) -> AppResult<Attachment> {
    require_task_perm(store, actor, req.task_id, Permission::WriteTask)?;
    if req.file_name.trim().is_empty() {
        return Err(AppError::Validation("Le nom du fichier est requis.".into()));
    }
    let raw_bytes = BASE64
        .decode(req.data_base64.trim())
        .map_err(|_| AppError::Validation("Contenu de pièce jointe Base64 invalide.".into()))?;
    if raw_bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err(AppError::Validation(
            "La pièce jointe dépasse la limite autorisée (15 Mo).".into(),
        ));
    }
    store.add_attachment(
        req.task_id,
        actor.id,
        &req.file_name,
        &req.mime_type,
        &raw_bytes,
    )
}

pub fn read_attachment(
    store: &dyn DataStore,
    actor: &UserProfile,
    attachment_id: Uuid,
) -> AppResult<AttachmentPayload> {
    let (task_id, payload) = store
        .read_attachment(attachment_id)?
        .ok_or_else(|| AppError::NotFound("Pièce jointe introuvable.".into()))?;
    require_task_perm(store, actor, task_id, Permission::ReadContent)?;
    Ok(payload)
}

pub fn delete_attachment(
    store: &dyn DataStore,
    actor: &UserProfile,
    attachment_id: Uuid,
) -> AppResult<()> {
    let task_id = store
        .get_attachment_task_id(attachment_id)?
        .ok_or_else(|| AppError::NotFound("Pièce jointe introuvable.".into()))?;
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.delete_attachment(attachment_id)
}

pub fn start_timer(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    note: Option<String>,
) -> AppResult<TimeEntry> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.start_timer(task_id, actor.id, &note.unwrap_or_default())
}

pub fn stop_timer(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
) -> AppResult<Option<TimeEntry>> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    store.stop_timer(task_id, actor.id)
}

pub fn add_manual_time(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    duration_minutes: i64,
    note: Option<String>,
) -> AppResult<TimeEntry> {
    require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    if duration_minutes <= 0 {
        return Err(AppError::Validation(
            "La durée saisie doit être strictement positive.".into(),
        ));
    }
    store.add_manual_time(
        task_id,
        actor.id,
        duration_minutes * 60,
        &note.unwrap_or_default(),
    )
}

pub fn update_time_entry(
    store: &dyn DataStore,
    actor: &UserProfile,
    entry_id: Uuid,
    duration_minutes: i64,
    note: Option<String>,
) -> AppResult<TimeEntry> {
    if duration_minutes <= 0 {
        return Err(AppError::Validation(
            "La durée saisie doit être strictement positive.".into(),
        ));
    }
    let (task_id, owner_id) = store
        .get_time_entry_meta(entry_id)?
        .ok_or_else(|| AppError::NotFound("Entrée de temps introuvable.".into()))?;
    if owner_id != actor.id {
        require_task_perm(store, actor, task_id, Permission::ManageProjectStructure)?;
    } else {
        require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    }
    store.update_time_entry(entry_id, duration_minutes * 60, &note.unwrap_or_default())
}

pub fn list_project_time_entries(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<Vec<ProjectTimeEntry>> {
    require_project_perm(store, actor, project_id, Permission::ReadContent)?;
    store.list_project_time_entries(project_id)
}

pub fn delete_time_entry(
    store: &dyn DataStore,
    actor: &UserProfile,
    entry_id: Uuid,
) -> AppResult<()> {
    let (task_id, owner_id) = store
        .get_time_entry_meta(entry_id)?
        .ok_or_else(|| AppError::NotFound("Entrée de temps introuvable.".into()))?;
    if owner_id != actor.id {
        require_task_perm(store, actor, task_id, Permission::ManageProjectStructure)?;
    } else {
        require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    }
    store.delete_time_entry(entry_id)
}

pub fn list_saved_views(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<Vec<SavedView>> {
    require_project_perm(store, actor, project_id, Permission::ReadContent)?;
    store.list_saved_views(project_id, actor.id)
}

pub fn create_saved_view(
    store: &dyn DataStore,
    actor: &UserProfile,
    req: CreateSavedViewRequest,
) -> AppResult<SavedView> {
    let perm = if req.is_shared {
        Permission::ManageProjectStructure
    } else {
        Permission::ReadContent
    };
    require_project_perm(store, actor, req.project_id, perm)?;
    if req.name.trim().is_empty() {
        return Err(AppError::Validation("Le nom de la vue sauvegardée est requis.".into()));
    }
    store.create_saved_view(CreateSavedViewInput {
        project_id: req.project_id,
        user_id: actor.id,
        name: req.name,
        view_type: req.view_type,
        filters_json: req.filters_json,
        is_shared: req.is_shared,
    })
}

pub fn delete_saved_view(
    store: &dyn DataStore,
    actor: &UserProfile,
    view_id: Uuid,
) -> AppResult<()> {
    let (project_id, owner_id) = store
        .get_saved_view_meta(view_id)?
        .ok_or_else(|| AppError::NotFound("Vue sauvegardée introuvable.".into()))?;
    if owner_id != actor.id {
        require_project_perm(store, actor, project_id, Permission::ManageProjectStructure)?;
    }
    store.delete_saved_view(view_id)
}

pub fn global_search(
    store: &dyn DataStore,
    actor: &UserProfile,
    query: String,
) -> AppResult<Vec<GlobalSearchHit>> {
    if query.trim().is_empty() {
        return Ok(Vec::new());
    }
    store.global_search(actor.id, actor.global_role, &query, 24)
}

pub fn list_project_dependencies(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<Vec<TaskDependency>> {
    require_project_perm(store, actor, project_id, Permission::ReadContent)?;
    store.list_project_dependencies(project_id)
}

pub fn add_task_dependency(
    store: &dyn DataStore,
    actor: &UserProfile,
    task_id: Uuid,
    depends_on_task_id: Uuid,
    dependency_type: Option<String>,
) -> AppResult<TaskDependency> {
    let project_id = require_task_perm(store, actor, task_id, Permission::WriteTask)?;
    if task_id == depends_on_task_id {
        return Err(AppError::Validation(
            "Une tâche ne peut pas dépendre d'elle-même.".into(),
        ));
    }

    // Règle stricte 1↔1 : chaque tâche ne peut avoir au plus qu'un seul prédécesseur (entrée)
    // et au plus qu'un seul successeur (sortie).
    let existing = store.list_project_dependencies(project_id)?;
    if existing.iter().any(|d| d.task_id == task_id) {
        return Err(AppError::Validation(
            "Dépendance 1↔1 uniquement : cette tâche dépend déjà d'une autre tâche. Supprimez d'abord la dépendance existante.".into(),
        ));
    }
    if existing
        .iter()
        .any(|d| d.depends_on_task_id == depends_on_task_id)
    {
        return Err(AppError::Validation(
            "Dépendance 1↔1 uniquement : la tâche prédécesseur est déjà liée à une autre tâche. Supprimez d'abord la dépendance existante.".into(),
        ));
    }

    let dep = store.add_task_dependency(
        task_id,
        depends_on_task_id,
        dependency_type.as_deref().unwrap_or("finish_to_start"),
    )?;
    let _ = store.record_audit_log(
        Some(actor.id),
        "task.dependency_added",
        "task",
        &task_id.to_string(),
        None,
        Some(&format!(r#"{{"dependsOn":"{depends_on_task_id}"}}"#)),
    );
    Ok(dep)
}

pub fn delete_task_dependency(
    store: &dyn DataStore,
    actor: &UserProfile,
    dependency_id: Uuid,
) -> AppResult<()> {
    let project_id = store
        .get_dependency_project_id(dependency_id)?
        .ok_or_else(|| AppError::NotFound("Dépendance introuvable.".into()))?;
    require_project_perm(store, actor, project_id, Permission::WriteTask)?;
    store.delete_task_dependency(dependency_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::rbac::{GlobalRole, ScopeRole};
    use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
    use crate::security::crypto::MasterKey;
    use crate::services::admin_service::{self, AdminCreateUserRequest};
    use crate::services::auth_service::{self, SetupFirstAdminRequest};
    use crate::services::project_service::{self, CreateProjectRequest};
    use crate::services::space_service::{self, CreateSpaceRequest, SetSpaceMemberRequest};
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn full_task_lifecycle_encrypted_attachments_timer_and_rbac_search() {
        let dir = tempdir().expect("tempdir");
        let store =
            SqliteEncryptedStore::open(dir.path().join("lot1c.nxdb"), MasterKey::generate())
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

        let reader = admin_service::create_user(
            &store,
            &admin,
            AdminCreateUserRequest {
                email: "lecteur@nexus.fr".into(),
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
                name: "Engineering".into(),
                description: None,
                color: None,
                icon: None,
            },
        )
        .expect("space");

        let project = project_service::create_project(
            &store,
            &admin,
            CreateProjectRequest {
                space_id: space.id,
                folder_id: None,
                name: "NexusPM v1".into(),
                description: None,
                color: None,
                icon: None,
                is_template: Some(false),
                start_date: None,
                due_date: None,
                end_date: None,
            },
        )
        .expect("project");

        let statuses = store.list_project_statuses(project.id).expect("statuses");

        // Création tâche + sous-tâche + checklist + commentaire @mention
        let task = create_task(
            &store,
            &admin,
            CreateTaskRequest {
                project_id: project.id,
                parent_task_id: None,
                status_id: Some(statuses[0].id),
                title: "Configurer chiffrement AES-256".into(),
                description: Some("Vérifier les pièces jointes".into()),
                priority: Some(TaskPriority::High),
                assignee_id: Some(admin.id),
                start_date: None,
                due_date: Some("2026-12-31".into()),
                estimated_minutes: Some(90),
                is_milestone: Some(false),
            },
        )
        .expect("task");

        let subtask = create_task(
            &store,
            &admin,
            CreateTaskRequest {
                project_id: project.id,
                parent_task_id: Some(task.id),
                status_id: Some(statuses[0].id),
                title: "Tests unitaires".into(),
                description: None,
                priority: None,
                assignee_id: None,
                start_date: None,
                due_date: None,
                estimated_minutes: None,
                is_milestone: None,
            },
        )
        .expect("subtask");
        // Héritage par défaut des dates et de l'assigné de la tâche parente
        assert_eq!(subtask.due_date.as_deref(), Some("2026-12-31"));
        assert_eq!(subtask.assignee_id, Some(admin.id));

        let chk = add_checklist_item(&store, &admin, task.id, "Relire crypto.rs".into()).expect("chk");
        toggle_checklist_item(&store, &admin, chk.id, true).expect("toggle");

        let comment = add_comment(
            &store,
            &admin,
            task.id,
            "Bravo @lecteur@nexus.fr pour la revue !".into(),
        )
        .expect("comment");
        assert_eq!(comment.mentions, vec!["lecteur@nexus.fr"]);

        // Pièce jointe chiffrée AES-256-GCM (vérifie qu'elle n'est pas en clair sur disque)
        let secret_payload = b"CONFIDENTIEL-NEXUSPM-SPECS";
        let att = add_attachment(
            &store,
            &admin,
            AddAttachmentRequest {
                task_id: task.id,
                file_name: "specs.txt".into(),
                mime_type: "text/plain".into(),
                data_base64: BASE64.encode(secret_payload),
            },
        )
        .expect("attachment");

        let enc_file = dir.path().join("attachments").join(format!("{}.enc", att.id));
        let disk_bytes = fs::read(&enc_file).expect("read enc file");
        assert!(!disk_bytes.windows(12).any(|w| w == b"CONFIDENTIEL"));

        let downloaded = read_attachment(&store, &admin, att.id).expect("download");
        assert_eq!(
            BASE64.decode(downloaded.data_base64).expect("b64"),
            secret_payload
        );

        // Chronomètre + temps manuel + édition + listing projet
        start_timer(&store, &admin, task.id, Some("Dev".into())).expect("start");
        let stopped = stop_timer(&store, &admin, task.id).expect("stop").expect("some");
        assert!(stopped.duration_seconds >= 1);
        let manual =
            add_manual_time(&store, &admin, task.id, 30, Some("Revue".into())).expect("manual");
        let edited =
            update_time_entry(&store, &admin, manual.id, 45, Some("Revue complète".into()))
                .expect("update time");
        assert_eq!(edited.duration_seconds, 2700);
        assert_eq!(edited.note, "Revue complète");

        let project_entries =
            list_project_time_entries(&store, &admin, project.id).expect("project entries");
        assert_eq!(project_entries.len(), 2);

        // Tag + recherche globale Ctrl+K par tag
        let sec_tag =
            create_tag(&store, &admin, space.id, "securite-v1".into(), "#10B981".into())
                .expect("tag");
        attach_tag(&store, &admin, task.id, sec_tag.id).expect("attach tag");
        let tag_hits = global_search(&store, &admin, "#securite-v1".into()).expect("tag search");
        assert_eq!(tag_hits.len(), 1);
        assert_eq!(tag_hits[0].id, task.id);

        let detail = get_task_detail(&store, &admin, task.id).expect("detail");
        assert_eq!(detail.subtasks.len(), 1);
        assert_eq!(detail.checklist.len(), 1);
        assert_eq!(detail.task.checklist_done, 1);
        assert_eq!(detail.comments.len(), 1);
        assert_eq!(detail.attachments.len(), 1);
        assert!(detail.task.tracked_seconds >= 2701);

        // Sans droit : lecteur ne trouve rien dans Ctrl+K
        assert!(global_search(&store, &reader, "AES-256".into())
            .expect("search")
            .is_empty());

        // Avec droit READER : lecteur trouve la tâche mais NE PEUT PAS la déplacer
        space_service::upsert_space_member(
            &store,
            &admin,
            SetSpaceMemberRequest {
                space_id: space.id,
                user_id: reader.id,
                role: ScopeRole::Reader,
            },
        )
        .expect("grant reader");

        let hits = global_search(&store, &reader, "AES-256".into()).expect("search reader");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].entity_type, "task");

        assert!(matches!(
            move_task(
                &store,
                &reader,
                MoveTaskRequest {
                    task_id: task.id,
                    status_id: statuses[1].id,
                    position: 0,
                }
            ),
            Err(AppError::Forbidden(_))
        ));
    }
}
