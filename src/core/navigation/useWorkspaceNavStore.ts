import { create } from "zustand";

export type ProjectTab =
  | "dashboard"
  | "list"
  | "table"
  | "kanban"
  | "gantt"
  | "calendar"
  | "mindmap"
  | "team"
  | "plan"
  | "workload"
  | "chat";

export type WorkspaceRoute =
  | { kind: "home" }
  | { kind: "home-customize" }
  | { kind: "space"; spaceId: string }
  | { kind: "project"; projectId: string; tab: ProjectTab }
  | { kind: "templates" }
  | { kind: "audit" }
  | { kind: "admin" }
  | { kind: "app-settings"; tab?: string };

interface WorkspaceNavStore {
  route: WorkspaceRoute;
  activeTaskId: string | null;
  commandPaletteOpen: boolean;
  goHome: () => void;
  openHomeCustomize: () => void;
  openSpace: (spaceId: string) => void;
  openProject: (projectId: string, tab?: ProjectTab, taskId?: string | null) => void;
  setProjectTab: (tab: ProjectTab) => void;
  openTask: (taskId: string | null) => void;
  openTemplates: () => void;
  openAudit: () => void;
  openAdmin: () => void;
  openAppSettings: (tab?: string) => void;
  setCommandPaletteOpen: (open: boolean) => void;
}

export const useWorkspaceNavStore = create<WorkspaceNavStore>((set) => ({
  route: { kind: "home" },
  activeTaskId: null,
  commandPaletteOpen: false,
  goHome: () => set({ route: { kind: "home" }, activeTaskId: null }),
  openHomeCustomize: () => set({ route: { kind: "home-customize" }, activeTaskId: null }),
  openSpace: (spaceId) => set({ route: { kind: "space", spaceId }, activeTaskId: null }),
  openProject: (projectId, tab = "dashboard", taskId = null) =>
    set({ route: { kind: "project", projectId, tab }, activeTaskId: taskId }),
  setProjectTab: (tab) =>
    set((state) =>
      state.route.kind === "project" ? { route: { ...state.route, tab } } : state,
    ),
  openTask: (taskId) => set({ activeTaskId: taskId }),
  openTemplates: () => set({ route: { kind: "templates" }, activeTaskId: null }),
  openAudit: () => set({ route: { kind: "audit" }, activeTaskId: null }),
  openAdmin: () => set({ route: { kind: "admin" }, activeTaskId: null }),
  openAppSettings: (tab) => set({ route: { kind: "app-settings", tab }, activeTaskId: null }),
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
}));
