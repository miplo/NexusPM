import { invoke } from "@tauri-apps/api/core";

export type StorageMode = "local_offline" | "online_postgres";
export type GlobalRole = "ADMIN" | "MEMBER";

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

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  globalRole: GlobalRole;
  isActive: boolean;
  avatarColor: string;
  locale: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface SessionStatus {
  connected: boolean;
  mode: StorageMode | null;
  storageLabel: string | null;
  needsInitialSetup: boolean;
  currentUser: UserProfile | null;
  defaultVaultPath: string;
  localVaultExists: boolean;
}

export interface SetupFirstAdminRequest {
  email: string;
  displayName: string;
  password: string;
  confirmPassword: string;
  locale?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface IpcError {
  code: string;
  message: string;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") {
    return err;
  }
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string") {
    return err.message;
  }
  return "Une erreur inattendue est survenue.";
}

// État simulé uniquement utilisé en aperçu navigateur / tests Vitest hors Tauri
interface BrowserMockState {
  connected: boolean;
  vaultPath: string;
  users: { profile: UserProfile; password: string }[];
  currentUser: UserProfile | null;
}

const mockState: BrowserMockState = {
  connected: false,
  vaultPath: "C:\\Users\\Demo\\AppData\\Local\\miplo\\NexusPM\\data\\nexuspm.nxdb",
  users: [],
  currentUser: null,
};

export function resetBrowserMockSession(): void {
  mockState.connected = false;
  mockState.users = [];
  mockState.currentUser = null;
}

function buildMockSession(): SessionStatus {
  return {
    connected: mockState.connected,
    mode: mockState.connected ? "local_offline" : null,
    storageLabel: mockState.connected ? mockState.vaultPath : null,
    needsInitialSetup: mockState.connected && mockState.users.length === 0,
    currentUser: mockState.currentUser,
    defaultVaultPath: mockState.vaultPath,
    localVaultExists: mockState.users.length > 0,
  };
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
    return invoke<AppInfo>("get_app_info");
  },

  async healthCheck(): Promise<HealthStatus> {
    if (!isTauriRuntime()) {
      return {
        status: "ok",
        timestamp: new Date().toISOString(),
        backend: "browser-fallback",
      };
    }
    return invoke<HealthStatus>("health_check");
  },

  async getSessionStatus(): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      return buildMockSession();
    }
    return invoke<SessionStatus>("get_session_status");
  },

  async connectLocalMode(customPath?: string): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      mockState.connected = true;
      if (customPath?.trim()) {
        mockState.vaultPath = customPath.trim();
      }
      mockState.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("connect_local_mode", {
      customPath: customPath?.trim() ? customPath.trim() : null,
    });
  },

  async disconnectWorkspace(): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      mockState.connected = false;
      mockState.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("disconnect_workspace");
  },

  async setupFirstAdmin(request: SetupFirstAdminRequest): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      if (mockState.users.length > 0) {
        throw { code: "FORBIDDEN", message: "Un compte administrateur existe déjà." };
      }
      if (request.password.length < 8) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Le mot de passe doit contenir au moins 8 caractères.",
        };
      }
      if (request.password !== request.confirmPassword) {
        throw { code: "VALIDATION_ERROR", message: "Les mots de passe ne correspondent pas." };
      }
      const now = new Date().toISOString();
      const profile: UserProfile = {
        id: "00000000-0000-4000-8000-000000000001",
        email: request.email.trim().toLowerCase(),
        displayName: request.displayName.trim(),
        globalRole: "ADMIN",
        isActive: true,
        avatarColor: "#4F46E5",
        locale: request.locale ?? "fr",
        createdAt: now,
        lastLoginAt: now,
      };
      mockState.users.push({ profile, password: request.password });
      mockState.currentUser = profile;
      return buildMockSession();
    }
    return invoke<SessionStatus>("setup_first_admin", { request });
  },

  async login(request: LoginRequest): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      const found = mockState.users.find(
        (u) => u.profile.email === request.email.trim().toLowerCase(),
      );
      if (!found || found.password !== request.password) {
        throw { code: "UNAUTHORIZED", message: "Email ou mot de passe incorrect." };
      }
      mockState.currentUser = found.profile;
      return buildMockSession();
    }
    return invoke<SessionStatus>("login", { request });
  },

  async logout(): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      mockState.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("logout");
  },
};
