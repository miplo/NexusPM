use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

/// Événement applicatif diffusé vers le frontend (bus local en Offline, LISTEN/NOTIFY en Online).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RealtimeEvent {
    SystemReady { version: String },
    NotificationCreated { title: String, body: String },
}

/// Bus d'événements temps réel découplé de la source (local ou PostgreSQL).
pub struct EventBus {
    sender: broadcast::Sender<RealtimeEvent>,
}

impl EventBus {
    pub fn new(capacity: usize) -> Self {
        let (sender, _) = broadcast::channel(capacity);
        Self { sender }
    }

    pub fn publish(&self, event: RealtimeEvent) {
        let _ = self.sender.send(event);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<RealtimeEvent> {
        self.sender.subscribe()
    }
}
