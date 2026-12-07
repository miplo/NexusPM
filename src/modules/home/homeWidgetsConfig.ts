export type HomeWidgetId =
  | "announcements"
  | "active_projects"
  | "status_overview"
  | "team_workload"
  | "upcoming_deadlines"
  | "my_priority_tasks"
  | "recent_notifications";

export type WidgetSpan = "half" | "full";

export interface HomeWidgetLayoutItem {
  id: HomeWidgetId;
  span: WidgetSpan;
}

export interface HomeWidgetDefinition {
  id: HomeWidgetId;
  titleKey: string;
  descriptionKey: string;
  defaultSpan: WidgetSpan;
  accentClass: string;
}

export const HOME_WIDGET_CATALOG: HomeWidgetDefinition[] = [
  {
    id: "announcements",
    titleKey: "home.widgets.announcements.title",
    descriptionKey: "home.widgets.announcements.desc",
    defaultSpan: "full",
    accentClass: "bg-brand-500/10 text-brand-600 dark:text-brand-400",
  },
  {
    id: "active_projects",
    titleKey: "home.widgets.active_projects.title",
    descriptionKey: "home.widgets.active_projects.desc",
    defaultSpan: "half",
    accentClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  },
  {
    id: "status_overview",
    titleKey: "home.widgets.status_overview.title",
    descriptionKey: "home.widgets.status_overview.desc",
    defaultSpan: "half",
    accentClass: "bg-violet-500/10 text-violet-600 dark:text-violet-400",
  },
  {
    id: "team_workload",
    titleKey: "home.widgets.team_workload.title",
    descriptionKey: "home.widgets.team_workload.desc",
    defaultSpan: "half",
    accentClass: "bg-sky-500/10 text-sky-600 dark:text-sky-400",
  },
  {
    id: "upcoming_deadlines",
    titleKey: "home.widgets.upcoming_deadlines.title",
    descriptionKey: "home.widgets.upcoming_deadlines.desc",
    defaultSpan: "half",
    accentClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  },
  {
    id: "my_priority_tasks",
    titleKey: "home.widgets.my_priority_tasks.title",
    descriptionKey: "home.widgets.my_priority_tasks.desc",
    defaultSpan: "half",
    accentClass: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
  },
  {
    id: "recent_notifications",
    titleKey: "home.widgets.recent_notifications.title",
    descriptionKey: "home.widgets.recent_notifications.desc",
    defaultSpan: "half",
    accentClass: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
  },
];

export const DEFAULT_HOME_LAYOUT: HomeWidgetLayoutItem[] = [
  { id: "announcements", span: "full" },
  { id: "active_projects", span: "half" },
  { id: "status_overview", span: "half" },
  { id: "team_workload", span: "half" },
  { id: "upcoming_deadlines", span: "half" },
];

const VALID_IDS = new Set<string>(HOME_WIDGET_CATALOG.map((w) => w.id));

function storageKey(userId: string): string {
  return `nexuspm.homeWidgets.v1.${userId}`;
}

export function loadHomeLayout(userId: string): HomeWidgetLayoutItem[] {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (!raw) return [...DEFAULT_HOME_LAYOUT];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [...DEFAULT_HOME_LAYOUT];
    const cleaned: HomeWidgetLayoutItem[] = [];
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
        cleaned.push({ id: item.id as HomeWidgetId, span });
      }
    }
    return cleaned;
  } catch {
    return [...DEFAULT_HOME_LAYOUT];
  }
}

export function saveHomeLayout(userId: string, items: HomeWidgetLayoutItem[]): void {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function resetHomeLayout(userId: string): HomeWidgetLayoutItem[] {
  saveHomeLayout(userId, DEFAULT_HOME_LAYOUT);
  return [...DEFAULT_HOME_LAYOUT];
}
