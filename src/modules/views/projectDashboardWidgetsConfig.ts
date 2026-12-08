export type ProjectWidgetId =
  | "by_status"
  | "by_priority"
  | "workload_by_assignee"
  | "burndown"
  | "upcoming_deadlines"
  | "priority_tasks"
  | "milestones_list";

export type ProjectWidgetSpan = "half" | "full";

export interface ProjectWidgetLayoutItem {
  id: ProjectWidgetId;
  span: ProjectWidgetSpan;
}

export interface ProjectWidgetDefinition {
  id: ProjectWidgetId;
  titleKey: string;
  descriptionKey: string;
  defaultSpan: ProjectWidgetSpan;
  accentClass: string;
}

export const PROJECT_WIDGET_CATALOG: ProjectWidgetDefinition[] = [
  {
    id: "by_status",
    titleKey: "dashboard.byStatus",
    descriptionKey: "dashboard.widgets.by_status.desc",
    defaultSpan: "half",
    accentClass: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  },
  {
    id: "by_priority",
    titleKey: "dashboard.byPriority",
    descriptionKey: "dashboard.widgets.by_priority.desc",
    defaultSpan: "half",
    accentClass: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  },
  {
    id: "workload_by_assignee",
    titleKey: "dashboard.workloadByAssignee",
    descriptionKey: "dashboard.widgets.workload_by_assignee.desc",
    defaultSpan: "half",
    accentClass: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  },
  {
    id: "burndown",
    titleKey: "dashboard.burndown",
    descriptionKey: "dashboard.widgets.burndown.desc",
    defaultSpan: "half",
    accentClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  {
    id: "upcoming_deadlines",
    titleKey: "dashboard.widgets.upcoming_deadlines.title",
    descriptionKey: "dashboard.widgets.upcoming_deadlines.desc",
    defaultSpan: "half",
    accentClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
  {
    id: "priority_tasks",
    titleKey: "dashboard.widgets.priority_tasks.title",
    descriptionKey: "dashboard.widgets.priority_tasks.desc",
    defaultSpan: "half",
    accentClass: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  },
  {
    id: "milestones_list",
    titleKey: "dashboard.widgets.milestones_list.title",
    descriptionKey: "dashboard.widgets.milestones_list.desc",
    defaultSpan: "half",
    accentClass: "bg-brand-500/10 text-brand-600 dark:text-brand-400",
  },
];

export const DEFAULT_PROJECT_DASHBOARD_LAYOUT: ProjectWidgetLayoutItem[] = [
  { id: "by_status", span: "half" },
  { id: "by_priority", span: "half" },
  { id: "workload_by_assignee", span: "half" },
  { id: "burndown", span: "half" },
];

const VALID_IDS = new Set<string>(PROJECT_WIDGET_CATALOG.map((w) => w.id));

function storageKey(userId: string, projectId: string): string {
  return `nexuspm.projectDashboard.v1.${userId}.${projectId}`;
}

export function loadProjectDashboardLayout(
  userId: string,
  projectId: string,
): ProjectWidgetLayoutItem[] {
  try {
    const raw = window.localStorage.getItem(storageKey(userId, projectId));
    if (!raw) return [...DEFAULT_PROJECT_DASHBOARD_LAYOUT];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_PROJECT_DASHBOARD_LAYOUT];
    const cleaned: ProjectWidgetLayoutItem[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        "id" in item &&
        typeof item.id === "string" &&
        VALID_IDS.has(item.id) &&
        !seen.has(item.id)
      ) {
        seen.add(item.id);
        const span =
          "span" in item && (item.span === "full" || item.span === "half") ? item.span : "half";
        cleaned.push({ id: item.id as ProjectWidgetId, span });
      }
    }
    return cleaned;
  } catch {
    return [...DEFAULT_PROJECT_DASHBOARD_LAYOUT];
  }
}

export function saveProjectDashboardLayout(
  userId: string,
  projectId: string,
  items: ProjectWidgetLayoutItem[],
): void {
  try {
    window.localStorage.setItem(storageKey(userId, projectId), JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function resetProjectDashboardLayout(
  userId: string,
  projectId: string,
): ProjectWidgetLayoutItem[] {
  saveProjectDashboardLayout(userId, projectId, DEFAULT_PROJECT_DASHBOARD_LAYOUT);
  return [...DEFAULT_PROJECT_DASHBOARD_LAYOUT];
}
