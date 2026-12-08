use crate::domain::error::{AppError, AppResult};
use chrono::Utc;
use rusqlite::Connection;

struct SqlMigration {
    version: i64,
    name: &'static str,
    sql: &'static str,
}

const SQLITE_MIGRATIONS: &[SqlMigration] = &[
    SqlMigration {
        version: 1,
        name: "001_initial_schema",
        sql: include_str!("sqlite/001_initial_schema.sql"),
    },
    SqlMigration {
        version: 2,
        name: "002_chat_and_notifications",
        sql: include_str!("sqlite/002_chat_and_notifications.sql"),
    },
    SqlMigration {
        version: 3,
        name: "003_v1_0_1_enhancements",
        sql: include_str!("sqlite/003_v1_0_1_enhancements.sql"),
    },
];

const POSTGRES_MIGRATIONS: &[SqlMigration] = &[
    SqlMigration {
        version: 1,
        name: "001_initial_schema",
        sql: include_str!("postgres/001_initial_schema.sql"),
    },
    SqlMigration {
        version: 2,
        name: "002_chat_and_notifications",
        sql: include_str!("postgres/002_chat_and_notifications.sql"),
    },
    SqlMigration {
        version: 3,
        name: "003_v1_0_1_enhancements",
        sql: include_str!("postgres/003_v1_0_1_enhancements.sql"),
    },
];

/// Applique les migrations SQLite non encore exécutées de façon idempotente.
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

/// Applique les migrations PostgreSQL non encore exécutées de façon idempotente.
pub fn run_postgres_migrations(client: &mut postgres::Client) -> AppResult<usize> {
    client
        .batch_execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version BIGINT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                applied_at TEXT NOT NULL
            );",
        )
        .map_err(|e| {
            AppError::Storage(format!(
                "Impossible de créer schema_migrations PostgreSQL : {e}"
            ))
        })?;

    let mut applied_count = 0usize;

    for migration in POSTGRES_MIGRATIONS {
        let row = client
            .query_one(
                "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = $1)",
                &[&migration.version],
            )
            .map_err(|e| {
                AppError::Storage(format!(
                    "Erreur lecture schema_migrations PostgreSQL : {e}"
                ))
            })?;
        let already_applied: bool = row.get(0);

        if already_applied {
            continue;
        }

        let mut tx = client
            .transaction()
            .map_err(|e| AppError::Storage(format!("Échec transaction PostgreSQL : {e}")))?;

        tx.batch_execute(migration.sql).map_err(|e| {
            AppError::Storage(format!(
                "Échec migration PostgreSQL {} ({}) : {e}",
                migration.version, migration.name
            ))
        })?;

        tx.execute(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3)",
            &[&migration.version, &migration.name, &Utc::now().to_rfc3339()],
        )
        .map_err(|e| {
            AppError::Storage(format!(
                "Échec enregistrement migration PostgreSQL : {e}"
            ))
        })?;

        tx.commit()
            .map_err(|e| AppError::Storage(format!("Validation migration PostgreSQL échouée : {e}")))?;

        applied_count += 1;
    }

    Ok(applied_count)
}
