export interface ModuleDescriptor {
  id:
    | "launcher"
    | "auth"
    | "admin"
    | "spaces"
    | "projects"
    | "tasks"
    | "views"
    | "chat"
    | "notifications"
    | "search"
    | "audit-export";
  milestone: 0 | 1 | 2 | 3 | 4;
  ready: boolean;
}

export const MODULE_REGISTRY: ModuleDescriptor[] = [
  { id: "launcher", milestone: 0, ready: true },
  { id: "auth", milestone: 1, ready: false },
  { id: "admin", milestone: 1, ready: false },
  { id: "spaces", milestone: 1, ready: false },
  { id: "projects", milestone: 1, ready: false },
  { id: "tasks", milestone: 1, ready: false },
  { id: "views", milestone: 1, ready: false },
  { id: "search", milestone: 1, ready: false },
  { id: "audit-export", milestone: 2, ready: false },
  { id: "chat", milestone: 3, ready: false },
  { id: "notifications", milestone: 3, ready: false },
];
