import { invoke } from "@tauri-apps/api/core";

export type StorageMode = "local_offline" | "online_postgres";

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
  supportedModes: StorageMode[];
  defaultLocale: string;
}

export interface HealthStatus {
  status: string;
  timestamp: string;
  backend: string;
}

export interface IpcError {
  code: string;
  message: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function invokeTyped<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  return invoke<T>(command, args);
}

export const ipcClient = {
  async getAppInfo(): Promise<AppInfo> {
    if (!isTauriRuntime()) {
      return {
        name: "NexusPM",
        version: "0.1.0",
        platform: "browser-preview",
        arch: "web",
        supportedModes: ["local_offline", "online_postgres"],
        defaultLocale: "fr",
      };
    }
    return invokeTyped<AppInfo>("get_app_info");
  },

  async healthCheck(): Promise<HealthStatus> {
    if (!isTauriRuntime()) {
      return {
        status: "ok",
        timestamp: new Date().toISOString(),
        backend: "browser-fallback",
      };
    }
    return invokeTyped<HealthStatus>("health_check");
  },
};
