use crate::domain::collaboration::{CreateChannelInput, CreateChatMessageInput};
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
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::Utc;
use directories::ProjectDirs;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultBackupReport {
    pub backed_up: bool,
    pub backup_path: Option<String>,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MigrationConflictMode {
    #[default]
    SkipExisting,
    Overwrite,
    Copy,
}

pub fn default_local_vault_path() -> AppResult<PathBuf> {
    let dirs = ProjectDirs::from("com", "miplo", "NexusPM").ok_or_else(|| {
        AppError::Storage("Impossible de résoudre le répertoire de données Windows.".into())
    })?;
    Ok(dirs.data_local_dir().join(DEFAULT_VAULT_FILENAME))
}

/// Crée une sauvegarde de sécurité du coffre local (`data\backups\nexuspm.nxdb.pre-<ver>.bak`)
/// avant toute installation de mise à jour automatique.
pub fn backup_local_vault_for_update(target_version: Option<&str>) -> AppResult<VaultBackupReport> {
    let vault_path = default_local_vault_path()?;
    let version = target_version
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(env!("CARGO_PKG_VERSION"));
    backup_local_vault_from_path(&vault_path, version)
}

pub fn backup_local_vault_from_path(
    vault_path: &Path,
    version_label: &str,
) -> AppResult<VaultBackupReport> {
    if !vault_path.exists() {
        return Ok(VaultBackupReport {
            backed_up: false,
            backup_path: None,
            size_bytes: 0,
        });
    }

    let safe_version: String = version_label
        .trim_start_matches('v')
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    let suffix = if safe_version.is_empty() {
        env!("CARGO_PKG_VERSION").to_string()
    } else {
        safe_version
    };

    let backups_dir = vault_path
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join("backups");
    fs::create_dir_all(&backups_dir).map_err(|e| {
        AppError::Storage(format!(
            "Création du dossier de sauvegarde automatique échouée : {e}"
        ))
    })?;

    let backup_path = backups_dir.join(format!("nexuspm.nxdb.pre-{suffix}.bak"));
    let copied_bytes = fs::copy(vault_path, &backup_path).map_err(|e| {
        AppError::Storage(format!(
            "Copie de sauvegarde du coffre local avant mise à jour échouée : {e}"
        ))
    })?;

    Ok(VaultBackupReport {
        backed_up: true,
        backup_path: Some(backup_path.display().to_string()),
        size_bytes: copied_bytes,
    })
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
    pub conflict_mode: MigrationConflictMode,
    pub spaces_migrated: usize,
    pub folders_migrated: usize,
    pub projects_migrated: usize,
    pub overwritten_projects: usize,
    pub copied_projects: usize,
    pub tasks_migrated: usize,
    pub skipped_existing_projects: usize,
    pub attachments_migrated: usize,
    pub attachments_verified: usize,
    pub attachments_total_bytes: u64,
    pub chat_channels_migrated: usize,
    pub chat_messages_migrated: usize,
    pub integrity_warnings: Vec<String>,
    pub migrated_at: String,
}

fn compute_sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn build_unique_copy_name(base_name: &str, existing_names: &[String]) -> String {
    let first = format!("{base_name} (Import local)");
    if !existing_names
        .iter()
        .any(|n| n.eq_ignore_ascii_case(&first))
    {
        return first;
    }
    for n in 2..=999 {
        let candidate = format!("{base_name} (Import local {n})");
        if !existing_names
            .iter()
            .any(|existing| existing.eq_ignore_ascii_case(&candidate))
        {
            return candidate;
        }
    }
    format!("{base_name} (Import local {})", Utc::now().timestamp())
}

#[derive(Default)]
struct MigrationCounters {
    attachments_migrated: usize,
    attachments_verified: usize,
    attachments_total_bytes: u64,
    chat_channels_migrated: usize,
    chat_messages_migrated: usize,
    integrity_warnings: Vec<String>,
}

fn migrate_channel_messages(
    source: &dyn DataStore,
    target: &dyn DataStore,
    src_channel_id: Uuid,
    tgt_channel_id: Uuid,
    user_id_map: &HashMap<Uuid, Uuid>,
    target_actor_id: Uuid,
    counters: &mut MigrationCounters,
) -> AppResult<()> {
    let src_messages = source.list_chat_messages(src_channel_id, None)?;
    let mut msg_id_map: HashMap<Uuid, Uuid> = HashMap::new();

    for msg in &src_messages {
        let mapped_author = user_id_map
            .get(&msg.author_id)
            .copied()
            .unwrap_or(target_actor_id);
        let mapped_parent = msg
            .parent_message_id
            .and_then(|pid| msg_id_map.get(&pid).copied());

        let mut attachment_name = msg.attachment_name.clone();
        let mut attachment_mime = msg.attachment_mime.clone();
        let mut attachment_bytes: Option<Vec<u8>> = None;
        let mut expected_sha256: Option<String> = None;

        if msg.attachment_name.is_some() {
            match source.read_chat_attachment(msg.id) {
                Ok(Some((_, payload))) => match BASE64.decode(&payload.data_base64) {
                    Ok(plain) => {
                        expected_sha256 = Some(compute_sha256_hex(&plain));
                        attachment_name = Some(payload.file_name);
                        attachment_mime = Some(payload.mime_type);
                        attachment_bytes = Some(plain);
                    }
                    Err(e) => {
                        counters.integrity_warnings.push(format!(
                            "Pièce jointe chat « {} » illisible (base64) : {e}",
                            msg.attachment_name.as_deref().unwrap_or("fichier")
                        ));
                        attachment_name = None;
                        attachment_mime = None;
                    }
                },
                Ok(None) => {
                    counters.integrity_warnings.push(format!(
                        "Pièce jointe chat « {} » introuvable sur disque local.",
                        msg.attachment_name.as_deref().unwrap_or("fichier")
                    ));
                    attachment_name = None;
                    attachment_mime = None;
                }
                Err(e) => {
                    counters.integrity_warnings.push(format!(
                        "Déchiffrement pièce jointe chat « {} » échoué : {e}",
                        msg.attachment_name.as_deref().unwrap_or("fichier")
                    ));
                    attachment_name = None;
                    attachment_mime = None;
                }
            }
        }

        let expected_len = attachment_bytes
            .as_ref()
            .map(|b| b.len() as i64)
            .unwrap_or(0);

        let (created_msg, stored_len) = target.add_chat_message_verified(CreateChatMessageInput {
            channel_id: tgt_channel_id,
            author_id: mapped_author,
            parent_message_id: mapped_parent,
            body_md: msg.body_md.clone(),
            mentions: msg.mentions.clone(),
            attachment_name: attachment_name.clone(),
            attachment_mime,
            attachment_bytes,
        })?;

        counters.chat_messages_migrated += 1;
        msg_id_map.insert(msg.id, created_msg.id);

        if let Some(sha_hex) = expected_sha256 {
            counters.attachments_migrated += 1;
            counters.attachments_total_bytes += stored_len.max(0) as u64;
            if stored_len == expected_len && !sha_hex.is_empty() {
                counters.attachments_verified += 1;
            } else {
                counters.integrity_warnings.push(format!(
                    "Écart de taille détecté après transfert chat « {} » (attendu {} o, stocké {} o, SHA-256 {}).",
                    attachment_name.as_deref().unwrap_or("fichier"),
                    expected_len,
                    stored_len,
                    &sha_hex[..12]
                ));
            }
        }
    }

    Ok(())
}

/// Migre les espaces, dossiers, projets, statuts, champs personnalisés, tâches, sous-tâches,
/// checklists, commentaires, pièces jointes chiffrées (déchiffrement AES-256-GCM en mémoire -> SHA-256 -> BYTEA + vérification OCTET_LENGTH),
/// dépendances Gantt ainsi que les canaux et messages de chat (avec leurs pièces jointes)
/// sans jamais modifier ni supprimer la base locale d'origine.
pub fn migrate_local_store_to_target(
    source: &dyn DataStore,
    target: &dyn DataStore,
    actor: &UserProfile,
    conflict_mode: MigrationConflictMode,
) -> AppResult<LocalToPostgresMigrationReport> {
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
    let mut overwritten_projects = 0usize;
    let mut copied_projects = 0usize;
    let mut tasks_migrated = 0usize;
    let mut skipped_existing_projects = 0usize;
    let mut counters = MigrationCounters::default();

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

        // Canaux de chat au niveau de l'espace (migrés s'ils n'existent pas encore dans l'espace cible)
        let src_space_channels = source.list_channels(src_space.id, None)?;
        let tgt_space_channels = target.list_channels(target_space.id, None)?;
        for src_ch in &src_space_channels {
            if !tgt_space_channels
                .iter()
                .any(|c| c.name.eq_ignore_ascii_case(&src_ch.name))
            {
                let created_ch = target.create_channel(CreateChannelInput {
                    space_id: target_space.id,
                    project_id: None,
                    name: src_ch.name.clone(),
                    description: src_ch.description.clone(),
                    created_by: target_actor_id,
                })?;
                counters.chat_channels_migrated += 1;
                migrate_channel_messages(
                    source,
                    target,
                    src_ch.id,
                    created_ch.id,
                    &user_id_map,
                    target_actor_id,
                    &mut counters,
                )?;
            }
        }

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

        // Migrer les projets de cet espace selon la stratégie de conflit
        let src_projects =
            source.list_projects_for_user(src_space.id, actor.id, GlobalRole::Admin, true)?;
        let mut tgt_projects = target.list_projects_for_user(
            target_space.id,
            target_actor_id,
            GlobalRole::Admin,
            true,
        )?;

        for sp in &src_projects {
            let existing_match = tgt_projects
                .iter()
                .find(|p| p.name.eq_ignore_ascii_case(&sp.name))
                .cloned();

            let target_project_name = match (existing_match, conflict_mode) {
                (Some(_), MigrationConflictMode::SkipExisting) => {
                    skipped_existing_projects += 1;
                    continue;
                }
                (Some(existing), MigrationConflictMode::Overwrite) => {
                    target.delete_project(existing.id)?;
                    tgt_projects.retain(|p| p.id != existing.id);
                    overwritten_projects += 1;
                    sp.name.clone()
                }
                (Some(_), MigrationConflictMode::Copy) => {
                    let existing_names: Vec<String> =
                        tgt_projects.iter().map(|p| p.name.clone()).collect();
                    copied_projects += 1;
                    build_unique_copy_name(&sp.name, &existing_names)
                }
                (None, _) => sp.name.clone(),
            };

            let target_folder_id = sp.folder_id.and_then(|fid| folder_map.get(&fid).copied());
            let new_project = target.create_project(CreateProjectInput {
                space_id: target_space.id,
                folder_id: target_folder_id,
                name: target_project_name,
                description: sp.description.clone(),
                color: sp.color.clone(),
                icon: sp.icon.clone(),
                is_template: sp.is_template,
                start_date: sp.start_date.clone(),
                due_date: sp.due_date.clone(),
                end_date: sp.end_date.clone(),
                created_by: target_actor_id,
            })?;
            tgt_projects.push(new_project.clone());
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

            // Tâches, sous-tâches, checklists, commentaires et pièces jointes vérifiées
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

                if let Ok(Some(detail)) = source.get_task_detail(tk.id) {
                    // Checklists
                    for chk in &detail.checklist {
                        if let Ok(item) = target.add_checklist_item(created_task.id, &chk.title) {
                            if chk.is_done {
                                let _ = target.toggle_checklist_item(item.id, true);
                            }
                        }
                    }

                    // Commentaires
                    for comment in &detail.comments {
                        let mapped_author = user_id_map
                            .get(&comment.author_id)
                            .copied()
                            .unwrap_or(target_actor_id);
                        let _ = target.add_comment(
                            created_task.id,
                            mapped_author,
                            &comment.body_md,
                            &comment.mentions,
                        );
                    }

                    // Pièces jointes de tâche : déchiffrement AES-256-GCM -> SHA-256 -> BYTEA atomique + OCTET_LENGTH
                    for att in &detail.attachments {
                        match source.read_attachment(att.id) {
                            Ok(Some((_, payload))) => match BASE64.decode(&payload.data_base64) {
                                Ok(plain_bytes) => {
                                    let sha256_hex = compute_sha256_hex(&plain_bytes);
                                    let expected_len = plain_bytes.len() as i64;
                                    if att.size_bytes > 0 && att.size_bytes != expected_len {
                                        counters.integrity_warnings.push(format!(
                                            "Taille source inattendue pour « {} » : métadonnées {} o vs déchiffré {} o.",
                                            att.file_name, att.size_bytes, expected_len
                                        ));
                                    }

                                    let mapped_uploader = user_id_map
                                        .get(&att.uploader_id)
                                        .copied()
                                        .unwrap_or(target_actor_id);

                                    match target.add_attachment_verified(
                                        created_task.id,
                                        mapped_uploader,
                                        &payload.file_name,
                                        &payload.mime_type,
                                        &plain_bytes,
                                    ) {
                                        Ok((_, stored_len)) => {
                                            counters.attachments_migrated += 1;
                                            counters.attachments_total_bytes +=
                                                stored_len.max(0) as u64;
                                            if stored_len == expected_len && !sha256_hex.is_empty() {
                                                counters.attachments_verified += 1;
                                            } else {
                                                counters.integrity_warnings.push(format!(
                                                    "Écart OCTET_LENGTH pour « {} » (attendu {} o, stocké {} o, SHA-256 {}).",
                                                    payload.file_name,
                                                    expected_len,
                                                    stored_len,
                                                    &sha256_hex[..12]
                                                ));
                                            }
                                        }
                                        Err(e) => {
                                            counters.integrity_warnings.push(format!(
                                                "Transfert pièce jointe « {} » échoué : {e}",
                                                att.file_name
                                            ));
                                        }
                                    }
                                }
                                Err(e) => {
                                    counters.integrity_warnings.push(format!(
                                        "Décodage base64 pièce jointe « {} » échoué : {e}",
                                        att.file_name
                                    ));
                                }
                            },
                            Ok(None) => {
                                counters.integrity_warnings.push(format!(
                                    "Pièce jointe « {} » introuvable dans le coffre local.",
                                    att.file_name
                                ));
                            }
                            Err(e) => {
                                counters.integrity_warnings.push(format!(
                                    "Déchiffrement AES-256-GCM échoué pour « {} » : {e}",
                                    att.file_name
                                ));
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

            // Canaux de chat du projet + messages + pièces jointes chat vérifiées
            let src_proj_channels = source.list_channels(src_space.id, Some(sp.id))?;
            for src_ch in &src_proj_channels {
                let created_ch = target.create_channel(CreateChannelInput {
                    space_id: target_space.id,
                    project_id: Some(new_project.id),
                    name: src_ch.name.clone(),
                    description: src_ch.description.clone(),
                    created_by: target_actor_id,
                })?;
                counters.chat_channels_migrated += 1;
                migrate_channel_messages(
                    source,
                    target,
                    src_ch.id,
                    created_ch.id,
                    &user_id_map,
                    target_actor_id,
                    &mut counters,
                )?;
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
            r#"{{"spaces":{},"projects":{},"overwritten":{},"copied":{},"tasks":{},"skipped":{},"attachments":{},"attachmentsVerified":{},"bytes":{},"warnings":{}}}"#,
            spaces_migrated,
            projects_migrated,
            overwritten_projects,
            copied_projects,
            tasks_migrated,
            skipped_existing_projects,
            counters.attachments_migrated,
            counters.attachments_verified,
            counters.attachments_total_bytes,
            counters.integrity_warnings.len()
        )),
    );

    Ok(LocalToPostgresMigrationReport {
        target_label: target.storage_label(),
        conflict_mode,
        spaces_migrated,
        folders_migrated,
        projects_migrated,
        overwritten_projects,
        copied_projects,
        tasks_migrated,
        skipped_existing_projects,
        attachments_migrated: counters.attachments_migrated,
        attachments_verified: counters.attachments_verified,
        attachments_total_bytes: counters.attachments_total_bytes,
        chat_channels_migrated: counters.chat_channels_migrated,
        chat_messages_migrated: counters.chat_messages_migrated,
        integrity_warnings: counters.integrity_warnings,
        migrated_at: Utc::now().to_rfc3339(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::task::TaskPriority;
    use crate::domain::user::CreateUserInput;
    use crate::security::crypto::MasterKey;
    use tempfile::tempdir;

    fn make_store(dir: &Path, name: &str, seed_byte: u8) -> (SqliteEncryptedStore, UserProfile) {
        let store =
            SqliteEncryptedStore::open(dir.join(name), MasterKey::from_bytes([seed_byte; 32])).unwrap();
        let admin = store
            .create_user(CreateUserInput {
                email: "admin@nexuspm.fr".into(),
                display_name: "Admin Test".into(),
                first_name: "Admin".into(),
                last_name: "Test".into(),
                phone: String::new(),
                organization: String::new(),
                job_title: String::new(),
                department: String::new(),
                notes: String::new(),
                password_hash: "hash".into(),
                global_role: GlobalRole::Admin,
                avatar_color: "#6366F1".into(),
                locale: "fr".into(),
            })
            .unwrap();
        (store, admin)
    }

    #[test]
    fn backs_up_local_vault_before_auto_update() {
        let dir = tempdir().unwrap();
        let vault = dir.path().join("nexuspm.nxdb");
        fs::write(&vault, b"encrypted-vault-payload-v2").unwrap();

        let report = backup_local_vault_from_path(&vault, "2.0.0").unwrap();
        assert!(report.backed_up);
        assert_eq!(report.size_bytes, 26);
        let bak_path = PathBuf::from(report.backup_path.unwrap());
        assert!(bak_path.ends_with("backups\\nexuspm.nxdb.pre-2.0.0.bak") || bak_path.ends_with("backups/nexuspm.nxdb.pre-2.0.0.bak"));
        assert_eq!(fs::read(&bak_path).unwrap(), b"encrypted-vault-payload-v2");
    }

    #[test]
    fn migrates_encrypted_task_and_chat_attachments_and_handles_all_conflict_modes() {
        let src_dir = tempdir().unwrap();
        let tgt_dir = tempdir().unwrap();
        let (source, admin) = make_store(src_dir.path(), "source.nxdb", 0x11);
        let (target, _) = make_store(tgt_dir.path(), "target.nxdb", 0x22);

        let space = source
            .create_space(CreateSpaceInput {
                name: "R&D".into(),
                description: String::new(),
                color: "#6366F1".into(),
                icon: "folder-kanban".into(),
                created_by: admin.id,
            })
            .unwrap();
        let project = source
            .create_project(CreateProjectInput {
                space_id: space.id,
                folder_id: None,
                name: "NexusPM Core".into(),
                description: "v2".into(),
                color: "#6366F1".into(),
                icon: "briefcase".into(),
                is_template: false,
                start_date: None,
                due_date: None,
                end_date: None,
                created_by: admin.id,
            })
            .unwrap();
        let status_id = source.list_project_statuses(project.id).unwrap()[0].id;
        let task = source
            .create_task(CreateTaskInput {
                project_id: project.id,
                parent_task_id: None,
                status_id,
                title: "Spec v2".into(),
                description: String::new(),
                priority: TaskPriority::High,
                assignee_id: Some(admin.id),
                start_date: None,
                due_date: None,
                estimated_minutes: Some(60),
                is_milestone: false,
                created_by: admin.id,
            })
            .unwrap();

        let task_file_bytes = b"Contenu PDF confidentiel NexusPM v2.0";
        source
            .add_attachment(
                task.id,
                admin.id,
                "spec_v2.pdf",
                "application/pdf",
                task_file_bytes,
            )
            .unwrap();

        let channel = source
            .create_channel(CreateChannelInput {
                space_id: space.id,
                project_id: Some(project.id),
                name: "general".into(),
                description: String::new(),
                created_by: admin.id,
            })
            .unwrap();
        let chat_file_bytes = b"Capture PNG chat";
        source
            .add_chat_message(CreateChatMessageInput {
                channel_id: channel.id,
                author_id: admin.id,
                parent_message_id: None,
                body_md: "Voici le doc".into(),
                mentions: vec![],
                attachment_name: Some("screen.png".into()),
                attachment_mime: Some("image/png".into()),
                attachment_bytes: Some(chat_file_bytes.to_vec()),
            })
            .unwrap();

        // 1. Premier transfert (SkipExisting par défaut)
        let first = migrate_local_store_to_target(
            &source,
            &target,
            &admin,
            MigrationConflictMode::SkipExisting,
        )
        .unwrap();
        assert_eq!(first.projects_migrated, 1);
        assert_eq!(first.attachments_migrated, 2);
        assert_eq!(first.attachments_verified, 2);
        assert_eq!(
            first.attachments_total_bytes,
            (task_file_bytes.len() + chat_file_bytes.len()) as u64
        );
        assert!(first.integrity_warnings.is_empty());

        // 2. Relance en mode SkipExisting -> projet ignoré
        let second = migrate_local_store_to_target(
            &source,
            &target,
            &admin,
            MigrationConflictMode::SkipExisting,
        )
        .unwrap();
        assert_eq!(second.projects_migrated, 0);
        assert_eq!(second.skipped_existing_projects, 1);

        // 3. Relance en mode Overwrite -> projet remplacé avec ses 2 pièces jointes vérifiées
        let third = migrate_local_store_to_target(
            &source,
            &target,
            &admin,
            MigrationConflictMode::Overwrite,
        )
        .unwrap();
        assert_eq!(third.overwritten_projects, 1);
        assert_eq!(third.projects_migrated, 1);
        assert_eq!(third.attachments_verified, 2);

        // 4. Relance en mode Copy -> crée "NexusPM Core (Import local)"
        let fourth = migrate_local_store_to_target(
            &source,
            &target,
            &admin,
            MigrationConflictMode::Copy,
        )
        .unwrap();
        assert_eq!(fourth.copied_projects, 1);
        assert_eq!(fourth.projects_migrated, 1);

        let tgt_space = target
            .list_spaces_for_user(admin.id, GlobalRole::Admin)
            .unwrap()
            .pop()
            .unwrap();
        let tgt_projects = target
            .list_projects_for_user(tgt_space.id, admin.id, GlobalRole::Admin, true)
            .unwrap();
        assert_eq!(tgt_projects.len(), 2);
        assert!(tgt_projects.iter().any(|p| p.name == "NexusPM Core (Import local)"));
    }
}
