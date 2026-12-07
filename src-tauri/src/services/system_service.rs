use crate::domain::mode::StorageMode;
use chrono::{DateTime, Utc};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: &'static str,
    pub version: &'static str,
    pub platform: &'static str,
    pub arch: &'static str,
    pub supported_modes: [StorageMode; 2],
    pub default_locale: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthStatus {
    pub status: &'static str,
    pub timestamp: DateTime<Utc>,
    pub backend: &'static str,
}

pub fn build_app_info() -> AppInfo {
    AppInfo {
        name: "NexusPM",
        version: env!("CARGO_PKG_VERSION"),
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        supported_modes: [StorageMode::LocalOffline, StorageMode::OnlinePostgres],
        default_locale: "fr",
    }
}

pub fn build_health_status() -> HealthStatus {
    HealthStatus {
        status: "ok",
        timestamp: Utc::now(),
        backend: "tauri-rust",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_info_exposes_expected_metadata() {
        let info = build_app_info();
        assert_eq!(info.name, "NexusPM");
        assert_eq!(info.default_locale, "fr");
        assert_eq!(info.supported_modes.len(), 2);
    }
}
