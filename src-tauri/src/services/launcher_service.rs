use crate::domain::error::{AppError, AppResult};
use crate::domain::mode::StorageMode;
use crate::domain::project::{
    CreateCustomFieldInput, CreateProjectInput, CreateStatusInput,
};
use crate::domain::rbac::GlobalRole;
use crate::domain::space::{CreateFolderInput, CreateSpaceInput};
use crate::domain::task::CreateTaskInput;
use crate::domain::user::UserProfile;
use crate::repositories::datastore::DataStore;
use crate::repositories::postgres::{self, PgConnectionTestResult, PostgresStore};
use crate::repositories::sqlite_encrypted::SqliteEncryptedStore;
use crate::security::keyring_store;
use crate::security::pg_profiles::{self, PgConnectionProfile, PgSslMode};
use chrono::Utc;
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use uuid::Uuid;

const DEFAULT_VAULT_FILENAME: &str = "nexuspm.nxdb";
const DEFAULT_VAULT_KEY_ID: &str = "default";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStatus {
    pub connected: bool,
    pub mode: Option<StorageMode>,
    pub storage_label: Option<String>,
    pub needs_initial_setup: bool,
    pub current_user: Option<UserProfile>,
    pub default_vault_path: String,
    pub local_vault_exists: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestPgConnectionRequest {
    pub profile_id: Option<Uuid>,
    pub host: Option<String>,
    pub port: Option<u16>,
    pub database: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub ssl_mode: Option<PgSslMode>,
}

pub fn default_local_vault_path() -> AppResult<PathBuf> {
    let dirs = ProjectDirs::from("com", "miplo", "NexusPM").ok_or_else(|| {
        AppError::Storage("Impossible de résoudre le répertoire de données Windows.".into())
    })?;
    Ok(dirs.data_local_dir().join(DEFAULT_VAULT_FILENAME))
}

/// Ouvre (ou crée) la base SQLite locale chiffrée AES-256-GCM avec clé stockée dans Windows Credential Manager.
pub fn open_local_store(custom_path: Option<String>) -> AppResult<Arc<dyn DataStore>> {
    let vault_path = match custom_path {
        Some(raw) if !raw.trim().is_empty() => PathBuf::from(raw.trim()),
        _ => default_local_vault_path()?,
    };

    let master_key = keyring_store::get_or_create_local_vault_key(DEFAULT_VAULT_KEY_ID)?;
    let store = SqliteEncryptedStore::open(vault_path, master_key)?;
    store.ping()?;
    Ok(Arc::new(store))
}

/// Teste une connexion PostgreSQL (profil existant ou paramètres saisis à la volée).
pub fn test_online_connection(req: TestPgConnectionRequest) -> AppResult<PgConnectionTestResult> {
    let (profile, password) = if let Some(pid) = req.profile_id {
        let mut p = pg_profiles::get_profile(pid)?;
        if let Some(h) = req.host.filter(|s| !s.trim().is_empty()) {
            p.host = h.trim().to_string();
        }
        if let Some(port) = req.port.filter(|&v| v > 0) {
            p.port = port;
        }
        if let Some(db) = req.database.filter(|s| !s.trim().is_empty()) {
            p.database = db.trim().to_string();
        }
        if let Some(u) = req.username.filter(|s| !s.trim().is_empty()) {
            p.username = u.trim().to_string();
        }
        if let Some(ssl) = req.ssl_mode {
            p.ssl_mode = ssl;
        }
        let pwd = match req.password.filter(|s| !s.is_empty()) {
            Some(pwd) => pwd,
            None => pg_profiles::load_profile_password(pid)?,
        };
        (p, pwd)
    } else {
        let host = req
            .host
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::Validation("L'adresse de l'hôte PostgreSQL est requise.".into()))?;
        let database = req
            .database
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::Validation("Le nom de la base de données est requis.".into()))?;
        let username = req
            .username
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::Validation("Le nom d'utilisateur PostgreSQL est requis.".into()))?;
        let password = req.password.unwrap_or_default();
        let profile = PgConnectionProfile {
            id: Uuid::nil(),
            name: "Test".into(),
            host,
            port: req.port.filter(|&v| v > 0).unwrap_or(5432),
            database,
            username,
            ssl_mode: req.ssl_mode.unwrap_or(PgSslMode::Prefer),
            created_at: Utc::now(),
        };
        (profile, password)
    };

    postgres::test_connection(&profile, &password)
}

/// Ouvre la connexion PostgreSQL Online, exécute les migrations automatiques et retourne les paramètres du listener temps réel.
pub fn open_online_store(
    profile_id: Uuid,
) -> AppResult<(Arc<dyn DataStore>, PgConnectionProfile, String)> {
    let profile = pg_profiles::get_profile(profile_id)?;
    let password = pg_profiles::load_profile_password(profile_id)?;
    let store = PostgresStore::connect(&profile, &password)?;
    store.ping()?;
    Ok((Arc::new(store), profile, password))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalToPostgresMigrationReport {
    pub target_label: String,
    pub spaces_migrated: usize,
    pub folders_migrated: usize,
    pub projects_migrated: usize,
    pub tasks_migrated: usize,
    pub skipped_existing_projects: usize,
    pub migrated_at: String,
}

/// Migre les espaces, dossiers, projets, statuts, champs personnalisés, tâches, sous-tâches,
/// checklists et dépendances d'un coffre local chiffré vers une base PostgreSQL cible
/// sans jamais modifier ni supprimer la base locale d'origine.
pub fn migrate_local_store_to_target(
    source: &dyn DataStore,
    target: &dyn DataStore,
    actor: &UserProfile,
) -> AppResult<LocalToPostgresMigrationReport> {
    // Résoudre un auteur valide dans la base cible (même email si existant, sinon premier admin/user cible)
    let target_users = target.list_users()?;
    let target_actor_id = target_users
        .iter()
        .find(|u| u.email.eq_ignore_ascii_case(&actor.email))
        .or_else(|| target_users.first())
        .map(|u| u.id)
        .ok_or_else(|| {
            AppError::Validation(
                "La base PostgreSQL cible ne contient encore aucun compte administrateur. Connectez-vous une première fois en Mode Online pour initialiser le compte administrateur."
                    .into(),
            )
        })?;

    // Map email -> user_id cible pour conserver les assignations autant que possible
    let source_users = source.list_users()?;
    let mut user_id_map: HashMap<Uuid, Uuid> = HashMap::new();
    for su in &source_users {
        if let Some(tu) = target_users
            .iter()
            .find(|u| u.email.eq_ignore_ascii_case(&su.email))
        {
            user_id_map.insert(su.id, tu.id);
        }
    }

    let source_spaces = source.list_spaces_for_user(actor.id, GlobalRole::Admin)?;
    let target_spaces = target.list_spaces_for_user(target_actor_id, GlobalRole::Admin)?;

    let mut spaces_migrated = 0usize;
    let mut folders_migrated = 0usize;
    let mut projects_migrated = 0usize;
    let mut tasks_migrated = 0usize;
    let mut skipped_existing_projects = 0usize;

    for src_space in &source_spaces {
        let target_space = if let Some(existing) = target_spaces
            .iter()
            .find(|s| s.name.eq_ignore_ascii_case(&src_space.name))
        {
            existing.clone()
        } else {
            let created = target.create_space(CreateSpaceInput {
                name: src_space.name.clone(),
                description: src_space.description.clone(),
                color: src_space.color.clone(),
                icon: src_space.icon.clone(),
                created_by: target_actor_id,
            })?;
            spaces_migrated += 1;
            created
        };

        // Migrer les dossiers de cet espace
        let src_folders = source.list_folders(src_space.id)?;
        let tgt_folders = target.list_folders(target_space.id)?;
        let mut folder_map: HashMap<Uuid, Uuid> = HashMap::new();

        for sf in &src_folders {
            if let Some(existing) = tgt_folders
                .iter()
                .find(|f| f.name.eq_ignore_ascii_case(&sf.name))
            {
                folder_map.insert(sf.id, existing.id);
            } else {
                let created = target.create_folder(CreateFolderInput {
                    space_id: target_space.id,
                    name: sf.name.clone(),
                    color: sf.color.clone(),
                })?;
                folder_map.insert(sf.id, created.id);
                folders_migrated += 1;
            }
        }

        // Migrer les projets de cet espace
        let src_projects =
            source.list_projects_for_user(src_space.id, actor.id, GlobalRole::Admin, true)?;
        let tgt_projects = target.list_projects_for_user(
            target_space.id,
            target_actor_id,
            GlobalRole::Admin,
            true,
        )?;

        for sp in &src_projects {
            if tgt_projects
                .iter()
                .any(|p| p.name.eq_ignore_ascii_case(&sp.name))
            {
                skipped_existing_projects += 1;
                continue;
            }

            let target_folder_id = sp.folder_id.and_then(|fid| folder_map.get(&fid).copied());
            let new_project = target.create_project(CreateProjectInput {
                space_id: target_space.id,
                folder_id: target_folder_id,
                name: sp.name.clone(),
                description: sp.description.clone(),
                color: sp.color.clone(),
                icon: sp.icon.clone(),
                is_template: sp.is_template,
                start_date: sp.start_date.clone(),
                due_date: sp.due_date.clone(),
                end_date: sp.end_date.clone(),
                created_by: target_actor_id,
            })?;
            projects_migrated += 1;

            // Statuts personnalisés
            let src_statuses = source.list_project_statuses(sp.id)?;
            let tgt_statuses = target.list_project_statuses(new_project.id)?;
            let mut status_map: HashMap<Uuid, Uuid> = HashMap::new();
            for st in &src_statuses {
                if let Some(matched) = tgt_statuses
                    .iter()
                    .find(|ts| ts.name.eq_ignore_ascii_case(&st.name))
                {
                    status_map.insert(st.id, matched.id);
                } else {
                    let created = target.create_project_status(CreateStatusInput {
                        project_id: new_project.id,
                        name: st.name.clone(),
                        color: st.color.clone(),
                        category: st.category,
                    })?;
                    status_map.insert(st.id, created.id);
                }
            }

            let fallback_status_id = tgt_statuses
                .first()
                .map(|s| s.id)
                .ok_or_else(|| AppError::Internal("Statut par défaut cible introuvable.".into()))?;

            // Champs personnalisés
            let src_fields = source.list_custom_fields(sp.id)?;
            let mut field_map: HashMap<Uuid, Uuid> = HashMap::new();
            for cf in &src_fields {
                let created = target.create_custom_field(CreateCustomFieldInput {
                    project_id: new_project.id,
                    name: cf.name.clone(),
                    field_type: cf.field_type,
                    options: cf.options.clone(),
                    is_required: cf.is_required,
                })?;
                field_map.insert(cf.id, created.id);
            }

            // Tâches & sous-tâches
            let src_tasks = source.list_project_all_tasks(sp.id)?;
            let mut task_map: HashMap<Uuid, Uuid> = HashMap::new();
            let mut parent_links: Vec<(Uuid, Uuid)> = Vec::new();

            for tk in &src_tasks {
                let mapped_status = status_map
                    .get(&tk.status_id)
                    .copied()
                    .unwrap_or(fallback_status_id);
                let mapped_assignee = tk
                    .assignee_id
                    .and_then(|aid| user_id_map.get(&aid).copied());

                let created_task = target.create_task(CreateTaskInput {
                    project_id: new_project.id,
                    parent_task_id: None,
                    status_id: mapped_status,
                    title: tk.title.clone(),
                    description: tk.description.clone(),
                    priority: tk.priority,
                    assignee_id: mapped_assignee,
                    start_date: tk.start_date.clone(),
                    due_date: tk.due_date.clone(),
                    estimated_minutes: tk.estimated_minutes,
                    is_milestone: tk.is_milestone,
                    created_by: target_actor_id,
                })?;
                tasks_migrated += 1;

                for (old_fid, val) in &tk.custom_field_values {
                    if let Some(&new_fid) = field_map.get(old_fid) {
                        let _ = target.set_custom_field_value(
                            created_task.id,
                            new_fid,
                            Some(val.clone()),
                        );
                    }
                }

                // Checklists de la tâche
                if let Ok(Some(detail)) = source.get_task_detail(tk.id) {
                    for chk in &detail.checklist {
                        if let Ok(item) = target.add_checklist_item(created_task.id, &chk.title) {
                            if chk.is_done {
                                let _ = target.toggle_checklist_item(item.id, true);
                            }
                        }
                    }
                }

                if let Some(old_parent_id) = tk.parent_task_id {
                    parent_links.push((created_task.id, old_parent_id));
                }
                task_map.insert(tk.id, created_task.id);
            }

            for (new_child_id, old_parent_id) in parent_links {
                if let Some(&new_parent_id) = task_map.get(&old_parent_id) {
                    let _ = target.reparent_task(new_child_id, Some(new_parent_id));
                }
            }

            // Dépendances Gantt
            let deps = source.list_project_dependencies(sp.id)?;
            for dep in &deps {
                if let (Some(&nt), Some(&nd)) = (
                    task_map.get(&dep.task_id),
                    task_map.get(&dep.depends_on_task_id),
                ) {
                    let _ = target.add_task_dependency(nt, nd, &dep.dependency_type);
                }
            }
        }
    }

    let _ = target.record_audit_log(
        Some(target_actor_id),
        "migration.local_to_postgres",
        "system",
        "local_vault",
        None,
        Some(&format!(
            r#"{{"spaces":{},"projects":{},"tasks":{},"skipped":{}}}"#,
            spaces_migrated, projects_migrated, tasks_migrated, skipped_existing_projects
        )),
    );

    Ok(LocalToPostgresMigrationReport {
        target_label: target.storage_label(),
        spaces_migrated,
        folders_migrated,
        projects_migrated,
        tasks_migrated,
        skipped_existing_projects,
        migrated_at: Utc::now().to_rfc3339(),
    })
}
