import { create } from "zustand";

export type ProjectTab = "overview" | "statuses" | "fields" | "members";

export type WorkspaceRoute =
  | { kind: "home" }
  | { kind: "space"; spaceId: string }
  | { kind: "project"; projectId: string; tab: ProjectTab }
  | { kind: "templates" }
  | { kind: "admin" };

interface WorkspaceNavStore {
  route: WorkspaceRoute;
  goHome: () => void;
  openSpace: (spaceId: string) => void;
  openProject: (projectId: string, tab?: ProjectTab) => void;
  setProjectTab: (tab: ProjectTab) => void;
  openTemplates: () => void;
  openAdmin: () => void;
}

export const useWorkspaceNavStore = create<WorkspaceNavStore>((set) => ({
  route: { kind: "home" },
  goHome: () => set({ route: { kind: "home" } }),
  openSpace: (spaceId) => set({ route: { kind: "space", spaceId } }),
  openProject: (projectId, tab = "overview") =>
    set({ route: { kind: "project", projectId, tab } }),
  setProjectTab: (tab) =>
    set((state) =>
      state.route.kind === "project" ? { route: { ...state.route, tab } } : state,
    ),
  openTemplates: () => set({ route: { kind: "templates" } }),
  openAdmin: () => set({ route: { kind: "admin" } }),
}));
