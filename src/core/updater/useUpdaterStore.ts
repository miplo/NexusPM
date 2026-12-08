import type { Update } from "@tauri-apps/plugin-updater";
import { create } from "zustand";
import {
  extractErrorMessage,
  ipcClient,
  isTauriRuntime,
  type VaultBackupReport,
} from "@core/ipc/client";

export type UpdaterStatus =
  | "idle"
  | "checking"
  | "up_to_date"
  | "available"
  | "downloading"
  | "ready_to_restart"
  | "error";

interface UpdaterState {
  status: UpdaterStatus;
  availableVersion: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  backupReport: VaultBackupReport | null;
  errorMessage: string | null;
  pendingUpdate: Update | null;
  checkForUpdates: (options?: { silent?: boolean }) => Promise<void>;
  downloadAndInstall: () => Promise<void>;
  restartNow: () => Promise<void>;
}

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  status: "idle",
  availableVersion: null,
  releaseDate: null,
  releaseNotes: null,
  downloadedBytes: 0,
  totalBytes: null,
  backupReport: null,
  errorMessage: null,
  pendingUpdate: null,

  checkForUpdates: async (options) => {
    const silent = options?.silent ?? false;
    if (!isTauriRuntime()) {
      if (!silent) {
        set({ status: "up_to_date", errorMessage: null });
      }
      return;
    }

    if (get().status === "checking" || get().status === "downloading") {
      return;
    }

    set({ status: "checking", errorMessage: null });
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check();
      if (update) {
        set({
          status: "available",
          availableVersion: update.version,
          releaseDate: update.date ?? null,
          releaseNotes: update.body ?? null,
          pendingUpdate: update,
          errorMessage: null,
        });
      } else {
        set({
          status: silent ? "idle" : "up_to_date",
          availableVersion: null,
          releaseDate: null,
          releaseNotes: null,
          pendingUpdate: null,
          errorMessage: null,
        });
      }
    } catch (err) {
      if (silent) {
        set({ status: "idle", errorMessage: null });
      } else {
        set({
          status: "error",
          errorMessage: extractErrorMessage(err),
        });
      }
    }
  },

  downloadAndInstall: async () => {
    const update = get().pendingUpdate;
    if (!update) return;

    set({
      status: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
      errorMessage: null,
    });

    try {
      // Sauvegarde de sécurité du coffre local avant installation (nexuspm.nxdb.pre-<ver>.bak)
      const backup = await ipcClient.backupLocalVaultForUpdate(update.version);
      set({ backupReport: backup });

      let downloaded = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          set({
            downloadedBytes: 0,
            totalBytes: event.data.contentLength ?? null,
          });
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          set({ downloadedBytes: downloaded });
        } else if (event.event === "Finished") {
          set({ status: "ready_to_restart" });
        }
      });

      set({ status: "ready_to_restart" });
    } catch (err) {
      set({
        status: "error",
        errorMessage: extractErrorMessage(err),
      });
    }
  },

  restartNow: async () => {
    await ipcClient.restartApplication();
  },
}));
