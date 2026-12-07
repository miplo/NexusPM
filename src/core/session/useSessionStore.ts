import { create } from "zustand";
import {
  extractErrorMessage,
  ipcClient,
  type LoginRequest,
  type SessionStatus,
  type SetupFirstAdminRequest,
} from "@core/ipc/client";

interface SessionStore {
  status: SessionStatus | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  connectLocal: (customPath?: string) => Promise<void>;
  connectOnline: (profileId: string) => Promise<void>;
  disconnect: () => Promise<void>;
  setupFirstAdmin: (req: SetupFirstAdminRequest) => Promise<void>;
  login: (req: LoginRequest) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
}

export const useSessionStore = create<SessionStore>((set) => ({
  status: null,
  loading: true,
  error: null,

  clearError: () => set({ error: null }),

  refresh: async () => {
    set({ loading: true, error: null });
    try {
      const status = await ipcClient.getSessionStatus();
      set({ status, loading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), loading: false });
    }
  },

  connectLocal: async (customPath) => {
    set({ loading: true, error: null });
    try {
      const status = await ipcClient.connectLocalMode(customPath);
      set({ status, loading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), loading: false });
    }
  },

  connectOnline: async (profileId) => {
    set({ loading: true, error: null });
    try {
      const status = await ipcClient.connectOnlineMode(profileId);
      set({ status, loading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), loading: false });
    }
  },

  disconnect: async () => {
    set({ loading: true, error: null });
    try {
      const status = await ipcClient.disconnectWorkspace();
      set({ status, loading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), loading: false });
    }
  },

  setupFirstAdmin: async (req) => {
    set({ loading: true, error: null });
    try {
      const status = await ipcClient.setupFirstAdmin(req);
      set({ status, loading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), loading: false });
    }
  },

  login: async (req) => {
    set({ loading: true, error: null });
    try {
      const status = await ipcClient.login(req);
      set({ status, loading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), loading: false });
    }
  },

  logout: async () => {
    set({ loading: true, error: null });
    try {
      const status = await ipcClient.logout();
      set({ status, loading: false });
    } catch (err) {
      set({ error: extractErrorMessage(err), loading: false });
    }
  },
}));
