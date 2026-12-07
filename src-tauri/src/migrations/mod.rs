use crate::domain::error::{AppError, AppResult};
use chrono::Utc;
use rusqlite::Connection;

struct SqliteMigration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const SQLITE_MIGRATIONS: &[SqliteMigration] = &[
    SqliteMigration {
        version: 1,
        name: "001_initial_schema",
        sql: include_str!("sqlite/001_initial_schema.sql"),
    },
    SqliteMigration {
        version: 2,
        name: "002_chat_and_notifications",
        sql: include_str!("sqlite/002_chat_and_notifications.sql"),
    },
];

/// Applique les migrations SQLite non encore exécutées de façon idempotente.
/// Retourne le nombre de nouvelles migrations appliquées.
pub fn run_sqlite_migrations(conn: &mut Connection) -> AppResult<usize> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY NOT NULL,
            name TEXT NOT NULL,
            applied_at TEXT NOT NULL
        );",
    )
    .map_err(|e| AppError::Storage(format!("Impossible de créer schema_migrations : {e}")))?;

    let mut applied_count = 0usize;

    for migration in SQLITE_MIGRATIONS {
        let already_applied: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
                [migration.version],
                |row| row.get(0),
            )
            .map_err(|e| AppError::Storage(format!("Erreur lecture schema_migrations : {e}")))?;

        if already_applied {
            continue;
        }

        let tx = conn
            .transaction()
            .map_err(|e| AppError::Storage(format!("Échec transaction migration : {e}")))?;

        tx.execute_batch(migration.sql).map_err(|e| {
            AppError::Storage(format!(
                "Échec de la migration {} ({}) : {e}",
                migration.version, migration.name
            ))
        })?;

        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?1, ?2, ?3)",
            rusqlite::params![migration.version, migration.name, Utc::now().to_rfc3339()],
        )
        .map_err(|e| AppError::Storage(format!("Échec enregistrement migration : {e}")))?;

        tx.commit()
            .map_err(|e| AppError::Storage(format!("Échec validation migration : {e}")))?;

        applied_count += 1;
    }

    Ok(applied_count)
}
