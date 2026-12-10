use crate::domain::audit::{AuditLogEntry, AuditLogFilter, ImportedTaskRow, ProjectExportBundle};
use crate::domain::error::{AppError, AppResult};
use crate::domain::project::{CreateCustomFieldInput, CreateProjectInput, CreateStatusInput, Project};
use crate::domain::rbac::{has_permission, GlobalRole, Permission};
use crate::domain::task::{CreateTaskInput, TaskPriority, TaskSummary};
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use chrono::Utc;
use std::collections::HashMap;
use uuid::Uuid;

pub fn list_audit_logs(
    store: &dyn DataStore,
    actor: &UserProfile,
    filter: AuditLogFilter,
) -> AppResult<Vec<AuditLogEntry>> {
    if actor.global_role != GlobalRole::Admin {
        return Err(AppError::Forbidden(
            "Consultation du journal d'audit réservée aux administrateurs globaux.".into(),
        ));
    }
    store.list_audit_logs(&filter)
}

pub fn export_project_json(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
) -> AppResult<ProjectExportBundle> {
    let project = store
        .get_project(project_id, actor.id, actor.global_role)?
        .ok_or_else(|| AppError::Forbidden("Projet introuvable ou accès refusé.".into()))?;

    let statuses = store.list_project_statuses(project_id)?;
    let custom_fields = store.list_custom_fields(project_id)?;
    let tasks = store.list_project_all_tasks(project_id)?;
    let dependencies = store.list_project_dependencies(project_id)?;

    let _ = store.record_audit_log(
        Some(actor.id),
        "export.project_json",
        "project",
        &project_id.to_string(),
        None,
        Some(&format!(r#"{{"tasksCount":{}}}"#, tasks.len())),
    );

    Ok(ProjectExportBundle {
        schema_version: 1,
        exported_at: Utc::now(),
        project,
        statuses,
        custom_fields,
        tasks,
        dependencies,
    })
}

pub fn import_project_json(
    store: &dyn DataStore,
    actor: &UserProfile,
    target_space_id: Uuid,
    bundle: ProjectExportBundle,
) -> AppResult<Project> {
    let role = store.get_space_role(target_space_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, Permission::ManageProjectStructure) {
        return Err(AppError::Forbidden(
            "Droits insuffisants pour importer un projet dans cet espace.".into(),
        ));
    }

    let created = store.create_project(CreateProjectInput {
        space_id: target_space_id,
        folder_id: None,
        name: format!("{} (Import)", bundle.project.name),
        description: bundle.project.description,
        color: bundle.project.color,
        icon: bundle.project.icon,
        is_template: false,
        start_date: bundle.project.start_date,
        due_date: bundle.project.due_date,
        end_date: bundle.project.end_date,
        created_by: actor.id,
    })?;

    // Mapper les statuts importés vers les statuts du projet créé
    let existing_statuses = store.list_project_statuses(created.id)?;
    let mut status_map: HashMap<Uuid, Uuid> = HashMap::new();
    for orig in &bundle.statuses {
        if let Some(matched) = existing_statuses
            .iter()
            .find(|s| s.name.eq_ignore_ascii_case(&orig.name))
        {
            status_map.insert(orig.id, matched.id);
        } else {
            let st = store.create_project_status(CreateStatusInput {
                project_id: created.id,
                name: orig.name.clone(),
                color: orig.color.clone(),
                category: orig.category,
            })?;
            status_map.insert(orig.id, st.id);
        }
    }

    let fallback_status_id = existing_statuses
        .first()
        .map(|s| s.id)
        .ok_or_else(|| AppError::Internal("Statut par défaut introuvable.".into()))?;

    let mut field_map: HashMap<Uuid, Uuid> = HashMap::new();
    for orig_f in &bundle.custom_fields {
        let cf = store.create_custom_field(CreateCustomFieldInput {
            project_id: created.id,
            name: orig_f.name.clone(),
            field_type: orig_f.field_type,
            options: orig_f.options.clone(),
            is_required: orig_f.is_required,
        })?;
        field_map.insert(orig_f.id, cf.id);
    }

    let mut task_map: HashMap<Uuid, Uuid> = HashMap::new();
    let mut parent_links: Vec<(Uuid, Uuid)> = Vec::new();
    for orig_t in &bundle.tasks {
        let mapped_status = status_map
            .get(&orig_t.status_id)
            .copied()
            .unwrap_or(fallback_status_id);
        let new_task = store.create_task(CreateTaskInput {
            project_id: created.id,
            parent_task_id: None,
            status_id: mapped_status,
            title: orig_t.title.clone(),
            description: orig_t.description.clone(),
            priority: orig_t.priority,
            assignee_id: None,
            start_date: orig_t.start_date.clone(),
            due_date: orig_t.due_date.clone(),
            estimated_minutes: orig_t.estimated_minutes,
            is_milestone: orig_t.is_milestone,
            created_by: actor.id,
        })?;

        for (old_fid, val) in &orig_t.custom_field_values {
            if let Some(new_fid) = field_map.get(old_fid) {
                let _ = store.set_custom_field_value(new_task.id, *new_fid, Some(val.clone()));
            }
        }
        if let Some(old_parent_id) = orig_t.parent_task_id {
            parent_links.push((new_task.id, old_parent_id));
        }
        task_map.insert(orig_t.id, new_task.id);
    }

    for (new_child_id, old_parent_id) in parent_links {
        if let Some(&new_parent_id) = task_map.get(&old_parent_id) {
            let _ = store.reparent_task(new_child_id, Some(new_parent_id));
        }
    }

    for dep in &bundle.dependencies {
        if let (Some(new_task), Some(new_dep)) = (
            task_map.get(&dep.task_id),
            task_map.get(&dep.depends_on_task_id),
        ) {
            let _ = store.add_task_dependency(*new_task, *new_dep, &dep.dependency_type);
        }
    }

    let _ = store.record_audit_log(
        Some(actor.id),
        "import.project_json",
        "project",
        &created.id.to_string(),
        None,
        Some(&format!(r#"{{"name":"{}","tasks":{}}}"#, created.name, task_map.len())),
    );

    Ok(created)
}

pub fn import_tasks_batch(
    store: &dyn DataStore,
    actor: &UserProfile,
    project_id: Uuid,
    rows: Vec<ImportedTaskRow>,
) -> AppResult<Vec<TaskSummary>> {
    let role = store.get_effective_project_role(project_id, actor.id, actor.global_role)?;
    if !has_permission(actor.global_role, role, Permission::WriteTask) {
        return Err(AppError::Forbidden(
            "Droits insuffisants pour importer des tâches dans ce projet.".into(),
        ));
    }

    let statuses = store.list_project_statuses(project_id)?;
    let default_status_id = statuses
        .first()
        .map(|s| s.id)
        .ok_or_else(|| AppError::Validation("Aucun statut disponible sur ce projet.".into()))?;

    let mut created = Vec::new();
    for row in rows {
        if row.title.trim().is_empty() {
            continue;
        }
        let status_id = row
            .status_name
            .as_deref()
            .and_then(|name| {
                statuses
                    .iter()
                    .find(|s| s.name.eq_ignore_ascii_case(name.trim()))
                    .map(|s| s.id)
            })
            .unwrap_or(default_status_id);

        let task = store.create_task(CreateTaskInput {
            project_id,
            parent_task_id: None,
            status_id,
            title: row.title,
            description: row.description.unwrap_or_default(),
            priority: row.priority.unwrap_or(TaskPriority::Normal),
            assignee_id: None,
            start_date: row.start_date.filter(|s| !s.trim().is_empty()),
            due_date: row.due_date.filter(|s| !s.trim().is_empty()),
            estimated_minutes: row.estimated_minutes,
            is_milestone: row.is_milestone.unwrap_or(false),
            created_by: actor.id,
        })?;
        created.push(task);
    }

    let _ = store.record_audit_log(
        Some(actor.id),
        "import.tasks_batch",
        "project",
        &project_id.to_string(),
        None,
        Some(&format!(r#"{{"imported":{}}}"#, created.len())),
    );

    Ok(created)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
    use crate::security::crypto::MasterKey;
    use crate::services::auth_service::{self, SetupFirstAdminRequest};
    use crate::services::project_service::{self, CreateProjectRequest};
    use crate::services::space_service::{self, CreateSpaceRequest};
    use crate::services::task_service::{self, CreateTaskRequest};
    use tempfile::tempdir;

    #[test]
    fn validates_gantt_dependencies_audit_logs_and_json_roundtrip() {
        let dir = tempdir().expect("tempdir");
        let store =
            SqliteEncryptedStore::open(dir.path().join("j2.nxdb"), MasterKey::generate())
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

        let space = space_service::create_space(
            &store,
            &admin,
            CreateSpaceRequest {
                name: "Pilotage".into(),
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
                name: "Roadmap 2026".into(),
                description: Some("Planification Gantt".into()),
                color: None,
                icon: None,
                is_template: Some(false),
                start_date: None,
                due_date: None,
                end_date: None,
            },
        )
        .expect("project");

        let t1 = task_service::create_task(
            &store,
            &admin,
            CreateTaskRequest {
                project_id: project.id,
                parent_task_id: None,
                status_id: None,
                title: "Cadrage".into(),
                description: None,
                priority: Some(TaskPriority::High),
                assignee_id: None,
                start_date: Some("2026-06-01".into()),
                due_date: Some("2026-06-05".into()),
                estimated_minutes: Some(120),
                is_milestone: Some(false),
            },
        )
        .expect("t1");

        let t2 = task_service::create_task(
            &store,
            &admin,
            CreateTaskRequest {
                project_id: project.id,
                parent_task_id: None,
                status_id: None,
                title: "Livraison Jalon".into(),
                description: None,
                priority: Some(TaskPriority::Urgent),
                assignee_id: None,
                start_date: Some("2026-06-06".into()),
                due_date: Some("2026-06-10".into()),
                estimated_minutes: Some(60),
                is_milestone: Some(true),
            },
        )
        .expect("t2");

        let t3 = task_service::create_task(
            &store,
            &admin,
            CreateTaskRequest {
                project_id: project.id,
                parent_task_id: None,
                status_id: None,
                title: "Recette finale".into(),
                description: None,
                priority: Some(TaskPriority::Normal),
                assignee_id: None,
                start_date: Some("2026-06-11".into()),
                due_date: Some("2026-06-14".into()),
                estimated_minutes: Some(60),
                is_milestone: Some(false),
            },
        )
        .expect("t3");

        // Dépendance t2 dépend de t1 -> OK, mais t1 dépend de t2 -> Cycle refusé !
        task_service::add_task_dependency(&store, &admin, t2.id, t1.id, None).expect("dep ok");
        let cycle = task_service::add_task_dependency(&store, &admin, t1.id, t2.id, None);
        assert!(matches!(cycle, Err(AppError::Validation(_))));

        // Règle stricte 1↔1 : refus d'un 2e successeur depuis t1 (t3 dépend de t1) et d'un 2e prédécesseur sur t2 (t2 dépend de t3)
        let second_out = task_service::add_task_dependency(&store, &admin, t3.id, t1.id, None);
        assert!(matches!(second_out, Err(AppError::Validation(_))));
        let second_in = task_service::add_task_dependency(&store, &admin, t2.id, t3.id, None);
        assert!(matches!(second_in, Err(AppError::Validation(_))));

        // Enchaînement 1↔1 valide : t3 dépend de t2 (t1 -> t2 -> t3)
        let dep2 = task_service::add_task_dependency(&store, &admin, t3.id, t2.id, None)
            .expect("chain dep ok");
        // Nettoyage pour préserver les assertions suivantes sur le nombre de tâches/dépendances
        task_service::delete_task_dependency(&store, &admin, dep2.id).expect("del dep2");
        task_service::delete_task(&store, &admin, t3.id).expect("del t3");

        // Export JSON + Import JSON dans un nouvel espace
        let bundle = export_project_json(&store, &admin, project.id).expect("export");
        assert_eq!(bundle.tasks.len(), 2);
        assert_eq!(bundle.dependencies.len(), 1);

        let imported = import_project_json(&store, &admin, space.id, bundle).expect("import");
        assert_eq!(store.list_project_tasks(imported.id).expect("tasks").len(), 2);
        assert_eq!(
            store
                .list_project_dependencies(imported.id)
                .expect("deps")
                .len(),
            1
        );

        // Import batch CSV/Excel
        let batch = import_tasks_batch(
            &store,
            &admin,
            imported.id,
            vec![ImportedTaskRow {
                title: "Tâche CSV".into(),
                description: Some("Importée".into()),
                status_name: Some("En cours".into()),
                priority: Some(TaskPriority::Low),
                start_date: None,
                due_date: Some("2026-06-20".into()),
                estimated_minutes: Some(45),
                is_milestone: Some(false),
            }],
        )
        .expect("batch");
        assert_eq!(batch.len(), 1);

        // Journal d'audit filtrable
        let logs = list_audit_logs(&store, &admin, AuditLogFilter::default()).expect("logs");
        assert!(logs.iter().any(|l| l.action == "export.project_json"));
        assert!(logs.iter().any(|l| l.action == "import.project_json"));
    }
}
