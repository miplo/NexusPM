use super::PostgresStore;
use crate::domain::ai::{AiActionPlan, AiExecutionReport, AiProposedAction};
use crate::domain::error::{AppError, AppResult};
use crate::domain::project::StatusCategory;
use chrono::Utc;
use postgres::Transaction;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

fn normalize_status_label(raw: &str) -> String {
    raw.trim()
        .to_lowercase()
        .replace(['à', 'â', 'ä'], "a")
        .replace(['é', 'è', 'ê', 'ë'], "e")
        .replace(['î', 'ï'], "i")
        .replace(['ô', 'ö'], "o")
        .replace(['ù', 'û', 'ü'], "u")
}

fn resolve_status_id_pg(
    tx: &mut Transaction<'_>,
    project_id: Uuid,
    requested_status: &str,
) -> AppResult<Uuid> {
    let pid_str = project_id.to_string();
    let rows = tx
        .query(
            "SELECT id, name, category, is_default
             FROM project_statuses
             WHERE project_id = $1
             ORDER BY position ASC",
            &[&pid_str],
        )
        .map_err(|e| AppError::Storage(format!("Lecture statuts PostgreSQL échouée : {e}")))?;

    let mut statuses = Vec::with_capacity(rows.len());
    for r in rows {
        let id_str: String = r.get(0);
        let id = Uuid::parse_str(&id_str)
            .map_err(|e| AppError::Storage(format!("UUID statut PG invalide : {e}")))?;
        let name: String = r.get(1);
        let category: String = r.get(2);
        let is_def: bool = r.get(3);
        statuses.push((id, name, category, is_def));
    }

    if statuses.is_empty() {
        return Err(AppError::Validation(
            "Aucun statut configuré sur le projet cible.".into(),
        ));
    }

    let trimmed = requested_status.trim();
    if let Ok(exact_uuid) = Uuid::parse_str(trimmed) {
        if let Some((id, _, _, _)) = statuses.iter().find(|(id, _, _, _)| *id == exact_uuid) {
            return Ok(*id);
        }
    }

    let norm = normalize_status_label(trimmed);
    if !norm.is_empty() {
        if let Some((id, _, _, _)) = statuses
            .iter()
            .find(|(_, name, _, _)| normalize_status_label(name) == norm)
        {
            return Ok(*id);
        }
        let target_cat = if norm.contains("cours") || norm.contains("progress") || norm.contains("doing") {
            Some("in_progress")
        } else if norm.contains("termin") || norm.contains("done") || norm.contains("fait") || norm.contains("fini") {
            Some("done")
        } else if norm.contains("faire") || norm.contains("todo") || norm.contains("backlog") {
            Some("todo")
        } else {
            None
        };
        if let Some(cat) = target_cat {
            if let Some((id, _, _, _)) = statuses.iter().find(|(_, _, c, _)| c == cat) {
                return Ok(*id);
            }
        }
    }

    if let Some((id, _, _, _)) = statuses.iter().find(|(_, _, _, is_def)| *is_def) {
        return Ok(*id);
    }
    Ok(statuses[0].0)
}

fn validate_assignee_pg(
    tx: &mut Transaction<'_>,
    raw_id: Option<&str>,
) -> AppResult<Option<Uuid>> {
    let Some(s) = raw_id.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let Ok(uid) = Uuid::parse_str(s) else {
        return Ok(None);
    };
    let uid_str = uid.to_string();
    let row = tx
        .query_opt(
            "SELECT id FROM users WHERE id = $1 AND is_active = TRUE",
            &[&uid_str],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
    Ok(row.map(|_| uid))
}

fn verify_project_in_space_pg(
    tx: &mut Transaction<'_>,
    project_id: Uuid,
    space_id: Uuid,
) -> AppResult<()> {
    let pid_str = project_id.to_string();
    let sid_str = space_id.to_string();
    let row = tx
        .query_opt(
            "SELECT id FROM projects WHERE id = $1 AND space_id = $2",
            &[&pid_str, &sid_str],
        )
        .map_err(|e| AppError::Storage(e.to_string()))?;
    if row.is_none() {
        return Err(AppError::Validation(format!(
            "Projet cible introuvable dans cet espace ({project_id})."
        )));
    }
    Ok(())
}

fn creates_cycle_in_set(pred_id: Uuid, succ_id: Uuid, edges: &[(Uuid, Uuid)]) -> bool {
    if pred_id == succ_id {
        return true;
    }
    let mut visited = HashSet::new();
    let mut stack = vec![pred_id];
    while let Some(cur) = stack.pop() {
        if cur == succ_id {
            return true;
        }
        if !visited.insert(cur) {
            continue;
        }
        for &(task_id, depends_on) in edges {
            if task_id == cur {
                stack.push(depends_on);
            }
        }
    }
    false
}

impl PostgresStore {
    pub(super) fn pg_execute_ai_plan_tx(
        &self,
        space_id: Uuid,
        actor_id: Uuid,
        plan: &AiActionPlan,
    ) -> AppResult<AiExecutionReport> {
        let mut client = self.lock_client()?;
        let now = Utc::now().to_rfc3339();
        let space_id_str = space_id.to_string();
        let actor_id_str = actor_id.to_string();
        let mut report = AiExecutionReport::default();

        let mut indexed: Vec<(usize, &AiProposedAction)> = plan.actions.iter().enumerate().collect();
        indexed.sort_by_key(|(idx, a)| (a.order(), *idx));

        let touched_projects: HashSet<Uuid> = {
            let mut tx = client.transaction().map_err(|e| {
                AppError::Storage(format!("Ouverture transaction PostgreSQL IA échouée : {e}"))
            })?;

            let mut project_ref_map: HashMap<String, Uuid> = HashMap::new();
            let mut task_ref_map: HashMap<String, Uuid> = HashMap::new();
            let mut task_project_map: HashMap<Uuid, Uuid> = HashMap::new();
            let mut task_status_map: HashMap<Uuid, Uuid> = HashMap::new();
            let mut task_assignee_map: HashMap<Uuid, Option<Uuid>> = HashMap::new();
            let mut touched: HashSet<Uuid> = HashSet::new();
            let mut pending_deps: Vec<(Uuid, String)> = Vec::new();

            // Passe 1 : Projets
            for (_, action) in &indexed {
                if let AiProposedAction::CreateProject {
                    temp_id,
                    name,
                    description,
                    color,
                    start_date,
                    end_date,
                    ..
                } = action
                {
                    let proj_id = Uuid::new_v4();
                    let proj_id_str = proj_id.to_string();
                    let clean_name = name.trim();
                    if clean_name.is_empty() {
                        return Err(AppError::Validation("Nom de projet IA requis.".into()));
                    }
                    let clean_color = if color.trim().is_empty() {
                        "#6366F1"
                    } else {
                        color.trim()
                    };
                    let clean_desc = description.trim();
                    let clean_start = start_date.as_deref().map(str::trim).filter(|s| !s.is_empty());
                    let clean_due = end_date.as_deref().map(str::trim).filter(|s| !s.is_empty());

                    tx.execute(
                        "INSERT INTO projects (id, space_id, folder_id, name, description, color, icon, is_template, start_date, due_date, end_date, created_by, created_at, updated_at)
                         VALUES ($1, $2, NULL, $3, $4, $5, 'briefcase', FALSE, $6, $7, NULL, $8, $9, $9)",
                        &[
                            &proj_id_str,
                            &space_id_str,
                            &clean_name,
                            &clean_desc,
                            &clean_color,
                            &clean_start,
                            &clean_due,
                            &actor_id_str,
                            &now,
                        ],
                    )
                    .map_err(|e| AppError::Storage(format!("Création projet PG IA échouée : {e}")))?;

                    let defaults = [
                        ("À faire", "#64748B", StatusCategory::Todo, 0i64, true),
                        ("En cours", "#3B82F6", StatusCategory::InProgress, 1i64, false),
                        ("Terminé", "#10B981", StatusCategory::Done, 2i64, false),
                    ];
                    for (st_name, st_color, cat, pos, is_def) in defaults {
                        let st_id = Uuid::new_v4().to_string();
                        let cat_str = cat.as_str();
                        tx.execute(
                            "INSERT INTO project_statuses (id, project_id, name, color, category, position, is_default)
                             VALUES ($1, $2, $3, $4, $5, $6, $7)",
                            &[&st_id, &proj_id_str, &st_name, &st_color, &cat_str, &pos, &is_def],
                        )
                        .map_err(|e| AppError::Storage(format!("Création statuts PG IA échouée : {e}")))?;
                    }

                    project_ref_map.insert(temp_id.clone(), proj_id);
                    report.projects_created += 1;
                    report.created_project_ids.push(proj_id);
                    touched.insert(proj_id);
                }
            }

            // Passe 2 : Jalons & Tâches principales
            for (seq_idx, action) in &indexed {
                match action {
                    AiProposedAction::CreateMilestone {
                        temp_id,
                        order,
                        project_ref,
                        title,
                        due_date,
                        description,
                    } => {
                        let proj_id = if let Some(&mapped) = project_ref_map.get(project_ref) {
                            mapped
                        } else {
                            let pid = Uuid::parse_str(project_ref.trim()).map_err(|_| {
                                AppError::Validation(format!(
                                    "Référence projet IA introuvable : '{project_ref}'."
                                ))
                            })?;
                            verify_project_in_space_pg(&mut tx, pid, space_id)?;
                            pid
                        };
                        let status_id = resolve_status_id_pg(&mut tx, proj_id, "À faire")?;
                        let task_id = Uuid::new_v4();
                        let task_id_str = task_id.to_string();
                        let proj_id_str = proj_id.to_string();
                        let status_id_str = status_id.to_string();
                        let clean_title = title.trim();
                        let clean_desc = description.as_deref().unwrap_or("").trim();
                        let clean_due = due_date.as_deref().map(str::trim).filter(|s| !s.is_empty());
                        let pos = if *order >= 0 { *order } else { *seq_idx as i64 };

                        tx.execute(
                            "INSERT INTO tasks (id, project_id, parent_task_id, status_id, title, description, priority, assignee_id, start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at)
                             VALUES ($1, $2, NULL, $3, $4, $5, 'high', NULL, $6, $6, NULL, $7, TRUE, $8, $9, $9)",
                            &[
                                &task_id_str,
                                &proj_id_str,
                                &status_id_str,
                                &clean_title,
                                &clean_desc,
                                &clean_due,
                                &pos,
                                &actor_id_str,
                                &now,
                            ],
                        )
                        .map_err(|e| AppError::Storage(format!("Création jalon PG IA échouée : {e}")))?;

                        task_ref_map.insert(temp_id.clone(), task_id);
                        task_project_map.insert(task_id, proj_id);
                        task_status_map.insert(task_id, status_id);
                        task_assignee_map.insert(task_id, None);
                        touched.insert(proj_id);
                        report.milestones_created += 1;
                    }
                    AiProposedAction::CreateTask {
                        temp_id,
                        order,
                        project_ref,
                        title,
                        description,
                        status,
                        priority,
                        assignee_ids,
                        start_date,
                        due_date,
                        estimated_hours,
                        dependencies,
                        ..
                    } => {
                        let proj_id = if let Some(&mapped) = project_ref_map.get(project_ref) {
                            mapped
                        } else {
                            let pid = Uuid::parse_str(project_ref.trim()).map_err(|_| {
                                AppError::Validation(format!(
                                    "Référence projet IA introuvable : '{project_ref}'."
                                ))
                            })?;
                            verify_project_in_space_pg(&mut tx, pid, space_id)?;
                            pid
                        };
                        let status_id = resolve_status_id_pg(&mut tx, proj_id, status)?;
                        let assignee = validate_assignee_pg(
                            &mut tx,
                            assignee_ids.first().map(String::as_str),
                        )?;
                        let task_id = Uuid::new_v4();
                        let task_id_str = task_id.to_string();
                        let proj_id_str = proj_id.to_string();
                        let status_id_str = status_id.to_string();
                        let clean_title = title.trim();
                        let clean_desc = description.as_deref().unwrap_or("").trim();
                        let prio_str = priority.to_task_priority().as_str();
                        let assignee_str = assignee.map(|u| u.to_string());
                        let clean_start = start_date.as_deref().map(str::trim).filter(|s| !s.is_empty());
                        let clean_due = due_date.as_deref().map(str::trim).filter(|s| !s.is_empty());
                        let est_min = estimated_hours
                            .filter(|h| h.is_finite() && *h > 0.0)
                            .map(|h| (h * 60.0).round() as i64);
                        let pos = if *order >= 0 { *order } else { *seq_idx as i64 };

                        tx.execute(
                            "INSERT INTO tasks (id, project_id, parent_task_id, status_id, title, description, priority, assignee_id, start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at)
                             VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, FALSE, $12, $13, $13)",
                            &[
                                &task_id_str,
                                &proj_id_str,
                                &status_id_str,
                                &clean_title,
                                &clean_desc,
                                &prio_str,
                                &assignee_str,
                                &clean_start,
                                &clean_due,
                                &est_min,
                                &pos,
                                &actor_id_str,
                                &now,
                            ],
                        )
                        .map_err(|e| AppError::Storage(format!("Création tâche PG IA échouée : {e}")))?;

                        task_ref_map.insert(temp_id.clone(), task_id);
                        task_project_map.insert(task_id, proj_id);
                        task_status_map.insert(task_id, status_id);
                        task_assignee_map.insert(task_id, assignee);
                        touched.insert(proj_id);
                        report.tasks_created += 1;

                        for dep_ref in dependencies {
                            if !dep_ref.trim().is_empty() {
                                pending_deps.push((task_id, dep_ref.clone()));
                            }
                        }
                    }
                    _ => {}
                }
            }

            // Passe 3 : Sous-tâches
            for (seq_idx, action) in &indexed {
                if let AiProposedAction::CreateSubtask {
                    temp_id,
                    order,
                    parent_task_ref,
                    title,
                    assignee_id,
                    estimated_hours,
                    due_date,
                } = action
                {
                    let (parent_id, proj_id, status_id, parent_assignee, parent_start, parent_due) =
                        if let Some(&mapped_parent) = task_ref_map.get(parent_task_ref) {
                            let pid = *task_project_map.get(&mapped_parent).ok_or_else(|| {
                                AppError::Validation("Projet parent de sous-tâche introuvable.".into())
                            })?;
                            let sid = *task_status_map.get(&mapped_parent).ok_or_else(|| {
                                AppError::Validation("Statut parent de sous-tâche introuvable.".into())
                            })?;
                            let passign = task_assignee_map.get(&mapped_parent).copied().flatten();
                            let mp_str = mapped_parent.to_string();
                            let row = tx
                                .query_one(
                                    "SELECT start_date, due_date FROM tasks WHERE id = $1",
                                    &[&mp_str],
                                )
                                .map_err(|e| AppError::Storage(e.to_string()))?;
                            let pstart: Option<String> = row.get(0);
                            let pdue: Option<String> = row.get(1);
                            (mapped_parent, pid, sid, passign, pstart, pdue)
                        } else {
                            let existing_pid = Uuid::parse_str(parent_task_ref.trim()).map_err(|_| {
                                AppError::Validation(format!(
                                    "Tâche parente IA introuvable : '{parent_task_ref}'."
                                ))
                            })?;
                            let ep_str = existing_pid.to_string();
                            let row = tx
                                .query_opt(
                                    "SELECT t.project_id, t.status_id, t.assignee_id, t.start_date, t.due_date
                                     FROM tasks t
                                     JOIN projects p ON p.id = t.project_id
                                     WHERE t.id = $1 AND p.space_id = $2",
                                    &[&ep_str, &space_id_str],
                                )
                                .map_err(|e| AppError::Storage(e.to_string()))?
                                .ok_or_else(|| {
                                    AppError::Validation(format!(
                                        "Tâche parente introuvable dans cet espace : '{parent_task_ref}'."
                                    ))
                                })?;
                            let pid_s: String = row.get(0);
                            let sid_s: String = row.get(1);
                            let aid_s: Option<String> = row.get(2);
                            let pstart: Option<String> = row.get(3);
                            let pdue: Option<String> = row.get(4);
                            let pid = Uuid::parse_str(&pid_s)
                                .map_err(|e| AppError::Storage(e.to_string()))?;
                            let sid = Uuid::parse_str(&sid_s)
                                .map_err(|e| AppError::Storage(e.to_string()))?;
                            let aid = aid_s.and_then(|s| Uuid::parse_str(&s).ok());
                            (existing_pid, pid, sid, aid, pstart, pdue)
                        };

                    let explicit_assignee = validate_assignee_pg(&mut tx, assignee_id.as_deref())?;
                    let final_assignee = explicit_assignee.or(parent_assignee).map(|u| u.to_string());
                    let final_due = due_date
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .or(parent_due);
                    let est_min = estimated_hours
                        .filter(|h| h.is_finite() && *h > 0.0)
                        .map(|h| (h * 60.0).round() as i64);
                    let sub_id = Uuid::new_v4();
                    let sub_id_str = sub_id.to_string();
                    let proj_id_str = proj_id.to_string();
                    let parent_id_str = parent_id.to_string();
                    let status_id_str = status_id.to_string();
                    let clean_title = title.trim();
                    let pos = if *order >= 0 { *order } else { *seq_idx as i64 };

                    tx.execute(
                        "INSERT INTO tasks (id, project_id, parent_task_id, status_id, title, description, priority, assignee_id, start_date, due_date, estimated_minutes, position, is_milestone, created_by, created_at, updated_at)
                         VALUES ($1, $2, $3, $4, $5, '', 'normal', $6, $7, $8, $9, $10, FALSE, $11, $12, $12)",
                        &[
                            &sub_id_str,
                            &proj_id_str,
                            &parent_id_str,
                            &status_id_str,
                            &clean_title,
                            &final_assignee,
                            &parent_start,
                            &final_due,
                            &est_min,
                            &pos,
                            &actor_id_str,
                            &now,
                        ],
                    )
                    .map_err(|e| AppError::Storage(format!("Création sous-tâche PG IA échouée : {e}")))?;

                    task_ref_map.insert(temp_id.clone(), sub_id);
                    task_project_map.insert(sub_id, proj_id);
                    touched.insert(proj_id);
                    report.subtasks_created += 1;
                }
            }

            // Passe 4 : Modifications de tâches existantes
            for (_, action) in &indexed {
                if let AiProposedAction::UpdateTask { task_id, changes, .. } = action {
                    let target_uuid = task_ref_map
                        .get(task_id)
                        .copied()
                        .or_else(|| Uuid::parse_str(task_id.trim()).ok())
                        .ok_or_else(|| {
                            AppError::Validation(format!(
                                "Identifiant de tâche IA invalide : '{task_id}'."
                            ))
                        })?;
                    let target_str = target_uuid.to_string();
                    let row = tx
                        .query_opt(
                            "SELECT t.project_id, t.status_id, t.title, t.description, t.priority, t.assignee_id, t.start_date, t.due_date, t.estimated_minutes
                             FROM tasks t
                             JOIN projects p ON p.id = t.project_id
                             WHERE t.id = $1 AND p.space_id = $2",
                            &[&target_str, &space_id_str],
                        )
                        .map_err(|e| AppError::Storage(e.to_string()))?
                        .ok_or_else(|| {
                            AppError::Validation(format!(
                                "Tâche à modifier introuvable dans cet espace ({target_uuid})."
                            ))
                        })?;

                    let proj_s: String = row.get(0);
                    let cur_status_s: String = row.get(1);
                    let cur_title: String = row.get(2);
                    let cur_desc: String = row.get(3);
                    let cur_prio: String = row.get(4);
                    let cur_assignee: Option<String> = row.get(5);
                    let cur_start: Option<String> = row.get(6);
                    let cur_due: Option<String> = row.get(7);
                    let cur_est: Option<i64> = row.get(8);

                    let proj_id = Uuid::parse_str(&proj_s)
                        .map_err(|e| AppError::Storage(e.to_string()))?;
                    let new_status_id = if let Some(st) = changes.status.as_deref() {
                        resolve_status_id_pg(&mut tx, proj_id, st)?.to_string()
                    } else {
                        cur_status_s
                    };
                    let new_title = changes
                        .title
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or(&cur_title)
                        .to_string();
                    let new_desc = changes
                        .description
                        .as_deref()
                        .map(str::trim)
                        .unwrap_or(&cur_desc)
                        .to_string();
                    let new_prio = changes
                        .priority
                        .map(|p| p.to_task_priority().as_str().to_string())
                        .unwrap_or(cur_prio);
                    let new_assignee = if let Some(aid) = changes.assignee_id.as_deref() {
                        validate_assignee_pg(&mut tx, Some(aid))?.map(|u| u.to_string())
                    } else {
                        cur_assignee
                    };
                    let new_start = changes
                        .start_date
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .or(cur_start);
                    let new_due = changes
                        .due_date
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .or(cur_due);
                    let new_est = changes
                        .estimated_hours
                        .filter(|h| h.is_finite() && *h > 0.0)
                        .map(|h| (h * 60.0).round() as i64)
                        .or(cur_est);

                    tx.execute(
                        "UPDATE tasks
                         SET status_id = $1, title = $2, description = $3, priority = $4, assignee_id = $5, start_date = $6, due_date = $7, estimated_minutes = $8, updated_at = $9
                         WHERE id = $10",
                        &[
                            &new_status_id,
                            &new_title,
                            &new_desc,
                            &new_prio,
                            &new_assignee,
                            &new_start,
                            &new_due,
                            &new_est,
                            &now,
                            &target_str,
                        ],
                    )
                    .map_err(|e| AppError::Storage(format!("Mise à jour tâche PG IA échouée : {e}")))?;

                    touched.insert(proj_id);
                    report.tasks_updated += 1;
                }
            }

            // Passe 5 : Dépendances Gantt 1↔1 + anti-cycles
            if !pending_deps.is_empty() {
                let mut existing_edges: Vec<(Uuid, Uuid)> = Vec::new();
                let mut occupied_in: HashSet<Uuid> = HashSet::new();
                let mut occupied_out: HashSet<Uuid> = HashSet::new();

                for &pid in &touched {
                    let pid_str = pid.to_string();
                    let rows = tx
                        .query(
                            "SELECT d.task_id, d.depends_on_task_id
                             FROM task_dependencies d
                             JOIN tasks t ON t.id = d.task_id
                             WHERE t.project_id = $1",
                            &[&pid_str],
                        )
                        .map_err(|e| AppError::Storage(e.to_string()))?;
                    for r in rows {
                        let tid_s: String = r.get(0);
                        let dep_s: String = r.get(1);
                        if let (Ok(tid), Ok(did)) = (Uuid::parse_str(&tid_s), Uuid::parse_str(&dep_s)) {
                            existing_edges.push((tid, did));
                            occupied_in.insert(tid);
                            occupied_out.insert(did);
                        }
                    }
                }

                for (succ_id, dep_ref) in pending_deps {
                    let pred_opt = task_ref_map
                        .get(&dep_ref)
                        .copied()
                        .or_else(|| Uuid::parse_str(dep_ref.trim()).ok());
                    let Some(pred_id) = pred_opt else {
                        continue;
                    };
                    if pred_id == succ_id
                        || occupied_in.contains(&succ_id)
                        || occupied_out.contains(&pred_id)
                        || creates_cycle_in_set(pred_id, succ_id, &existing_edges)
                    {
                        continue;
                    }
                    let dep_id_str = Uuid::new_v4().to_string();
                    let succ_str = succ_id.to_string();
                    let pred_str = pred_id.to_string();
                    tx.execute(
                        "INSERT INTO task_dependencies (id, task_id, depends_on_task_id, dependency_type, created_at)
                         VALUES ($1, $2, $3, 'finish_to_start', $4)",
                        &[&dep_id_str, &succ_str, &pred_str, &now],
                    )
                    .map_err(|e| AppError::Storage(format!("Création dépendance PG IA échouée : {e}")))?;

                    existing_edges.push((succ_id, pred_id));
                    occupied_in.insert(succ_id);
                    occupied_out.insert(pred_id);
                    report.dependencies_created += 1;
                }
            }

            let audit_id = Uuid::new_v4().to_string();
            let audit_payload = serde_json::json!({
                "summary": plan.summary,
                "projectsCreated": report.projects_created,
                "milestonesCreated": report.milestones_created,
                "tasksCreated": report.tasks_created,
                "subtasksCreated": report.subtasks_created,
                "tasksUpdated": report.tasks_updated,
                "dependenciesCreated": report.dependencies_created,
            })
            .to_string();

            tx.execute(
                "INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, before_json, after_json, created_at)
                 VALUES ($1, $2, 'ai.plan_executed', 'space', $3, NULL, $4, $5)",
                &[&audit_id, &actor_id_str, &space_id_str, &audit_payload, &now],
            )
            .map_err(|e| AppError::Storage(format!("Journal d'audit PG IA échoué : {e}")))?;

            tx.commit().map_err(|e| {
                AppError::Storage(format!("COMMIT transaction PostgreSQL IA échoué : {e}"))
            })?;

            touched
        };

        // Émission temps réel PostgreSQL LISTEN / NOTIFY pour tous les postes connectés
        let space_payload = serde_json::json!({
            "kind": "workspace",
            "action": "ai_plan_executed",
            "spaceId": space_id_str,
        })
        .to_string();
        Self::emit_pg_notify(&mut client, &space_payload);

        for &pid in &touched_projects {
            let proj_payload = serde_json::json!({
                "kind": "task",
                "action": "ai_plan_executed",
                "spaceId": space_id_str,
                "projectId": pid.to_string(),
            })
            .to_string();
            Self::emit_pg_notify(&mut client, &proj_payload);
        }

        report.touched_project_ids = touched_projects.into_iter().collect();
        Ok(report)
    }
}
