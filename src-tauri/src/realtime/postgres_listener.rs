use crate::repositories::postgres::PG_NOTIFY_CHANNEL;
use crate::security::pg_profiles::{plaintext_fallback_allowed, PgConnectionProfile, PgSslMode};
use futures_util::stream;
use futures_util::StreamExt;
use native_tls::TlsConnector;
use postgres_native_tls::MakeTlsConnector;
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio_postgres::{AsyncMessage, Config, NoTls};

pub const TAURI_REALTIME_EVENT: &str = "nexuspm://realtime";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RealtimeEventPayload {
    pub kind: String,
    #[serde(default)]
    pub action: Option<String>,
    #[serde(default)]
    pub space_id: Option<String>,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub task_id: Option<String>,
    #[serde(default)]
    pub channel_id: Option<String>,
    #[serde(default)]
    pub user_id: Option<String>,
}

fn build_async_config(profile: &PgConnectionProfile, password: &str) -> Config {
    let mut cfg = Config::new();
    cfg.host(&profile.host)
        .port(profile.port)
        .dbname(&profile.database)
        .user(&profile.username)
        .password(password)
        .connect_timeout(Duration::from_secs(10));
    cfg
}

/// Lance en tâche de fond l'écoute PostgreSQL `LISTEN nexuspm_events` avec reconnexion automatique.
/// Chaque notification reçue est relayée au Frontend React via l'événement Tauri `nexuspm://realtime`.
pub fn spawn_postgres_listener(
    app_handle: AppHandle,
    profile: PgConnectionProfile,
    password: String,
) -> tauri::async_runtime::JoinHandle<()> {
    tauri::async_runtime::spawn(async move {
        let mut backoff_secs = 2u64;

        loop {
            let outcome = run_listener_once(&app_handle, &profile, &password).await;
            if outcome.is_ok() {
                backoff_secs = 2;
            }
            tokio::time::sleep(Duration::from_secs(backoff_secs)).await;
            backoff_secs = (backoff_secs * 2).min(30);
        }
    })
}

async fn run_listener_once(
    app_handle: &AppHandle,
    profile: &PgConnectionProfile,
    password: &str,
) -> Result<(), String> {
    let cfg = build_async_config(profile, password);

    match profile.ssl_mode {
        PgSslMode::Disable => {
            let (client, mut connection) = cfg
                .connect(NoTls)
                .await
                .map_err(|e| format!("LISTEN sans TLS échoué : {e}"))?;
            listen_loop(app_handle, client, &mut connection).await
        }
        PgSslMode::Require => {
            let tls = TlsConnector::builder()
                .build()
                .map_err(|e| format!("TLS Schannel LISTEN échoué : {e}"))?;
            let connector = MakeTlsConnector::new(tls);
            let (client, mut connection) = cfg
                .connect(connector)
                .await
                .map_err(|e| format!("LISTEN TLS échoué : {e}"))?;
            listen_loop(app_handle, client, &mut connection).await
        }
        PgSslMode::Prefer => {
            let tls = TlsConnector::builder()
                .build()
                .map_err(|e| format!("TLS Schannel LISTEN échoué : {e}"))?;
            match cfg.connect(MakeTlsConnector::new(tls)).await {
                Ok((client, mut connection)) => {
                    return listen_loop(app_handle, client, &mut connection).await;
                }
                Err(e) if !plaintext_fallback_allowed(&profile.host) => {
                    return Err(format!("LISTEN TLS échoué : {e}"));
                }
                Err(_) => {}
            }
            let (client, mut connection) = cfg
                .connect(NoTls)
                .await
                .map_err(|e| format!("LISTEN Prefer échoué : {e}"))?;
            listen_loop(app_handle, client, &mut connection).await
        }
    }
}

async fn listen_loop<S, T>(
    app_handle: &AppHandle,
    client: tokio_postgres::Client,
    connection: &mut tokio_postgres::Connection<S, T>,
) -> Result<(), String>
where
    S: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
    T: tokio::io::AsyncRead + tokio::io::AsyncWrite + Unpin,
{
    let listen_sql = format!("LISTEN {PG_NOTIFY_CHANNEL}");

    let mut msg_stream = stream::poll_fn(|cx| connection.poll_message(cx));

    // Envoie la commande LISTEN pendant que la connexion est drivée en parallèle
    let listen_fut = client.batch_execute(&listen_sql);
    tokio::pin!(listen_fut);

    let mut subscribed = false;
    loop {
        if !subscribed {
            tokio::select! {
                res = &mut listen_fut => {
                    res.map_err(|e| format!("Commande LISTEN échouée : {e}"))?;
                    subscribed = true;
                }
                maybe_msg = msg_stream.next() => {
                    match maybe_msg {
                        Some(Ok(AsyncMessage::Notification(notif))) => {
                            forward_notification(app_handle, notif.payload());
                        }
                        Some(Ok(_)) => {}
                        Some(Err(e)) => return Err(format!("Erreur flux PG LISTEN : {e}")),
                        None => return Ok(()),
                    }
                }
            }
        } else {
            match msg_stream.next().await {
                Some(Ok(AsyncMessage::Notification(notif))) => {
                    forward_notification(app_handle, notif.payload());
                }
                Some(Ok(_)) => {}
                Some(Err(e)) => return Err(format!("Connexion PG LISTEN interrompue : {e}")),
                None => return Ok(()),
            }
        }
    }
}

fn forward_notification(app_handle: &AppHandle, raw_payload: &str) {
    let payload = serde_json::from_str::<RealtimeEventPayload>(raw_payload).unwrap_or_else(|_| {
        RealtimeEventPayload {
            kind: "workspace".into(),
            action: None,
            space_id: None,
            project_id: None,
            task_id: None,
            channel_id: None,
            user_id: None,
        }
    });
    let _ = app_handle.emit(TAURI_REALTIME_EVENT, payload);
}
