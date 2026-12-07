import { create } from "zustand";

export type ProjectTab = "list" | "kanban" | "statuses" | "fields" | "members";

export type WorkspaceRoute =
  | { kind: "home" }
  | { kind: "space"; spaceId: string }
  | { kind: "project"; projectId: string; tab: ProjectTab }
  | { kind: "templates" }
  | { kind: "admin" };

interface WorkspaceNavStore {
  route: WorkspaceRoute;
  activeTaskId: string | null;
  commandPaletteOpen: boolean;
  goHome: () => void;
  openSpace: (spaceId: string) => void;
  openProject: (projectId: string, tab?: ProjectTab, taskId?: string | null) => void;
  setProjectTab: (tab: ProjectTab) => void;
  openTask: (taskId: string | null) => void;
  openTemplates: () => void;
  openAdmin: () => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

export const useWorkspaceNavStore = create<WorkspaceNavStore>((set) => ({
  route: { kind: "home" },
  activeTaskId: null,
  commandPaletteOpen: false,
  goHome: () => set({ route: { kind: "home" }, activeTaskId: null }),
  openSpace: (spaceId) => set({ route: { kind: "space", spaceId }, activeTaskId: null }),
  openProject: (projectId, tab = "list", taskId = null) =>
    set({ route: { kind: "project", projectId, tab }, activeTaskId: taskId }),
  setProjectTab: (tab) =>
    set((state) =>
      state.route.kind === "project" ? { route: { ...state.route, tab } } : state,
    ),
  openTask: (taskId) => set({ activeTaskId: taskId }),
  openTemplates: () => set({ route: { kind: "templates" }, activeTaskId: null }),
  openAdmin: () => set({ route: { kind: "admin" }, activeTaskId: null }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
}));
