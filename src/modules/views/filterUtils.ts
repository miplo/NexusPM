import type { TaskPriority, TaskSummary } from "@core/ipc/client";

export interface TaskFilterState {
  search: string;
  statusId: string;
  priority: "" | TaskPriority;
  assigneeId: string;
  tagId: string;
  groupBy: "status" | "priority" | "none";
  sortBy: "position" | "dueDate" | "priority" | "title";
}

export const DEFAULT_TASK_FILTERS: TaskFilterState = {
  search: "",
  statusId: "",
  priority: "",
  assigneeId: "",
  tagId: "",
  groupBy: "status",
  sortBy: "position",
};

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

export const PRIORITY_COLORS: Record<TaskPriority, string> = {
  urgent: "#EF4444",
  high: "#F59E0B",
  normal: "#3B82F6",
  low: "#64748B",
};

export function filterAndSortTasks(
  tasks: TaskSummary[],
  filters: TaskFilterState,
): TaskSummary[] {
  const q = filters.search.trim().toLowerCase();

  const filtered = tasks.filter((t) => {
    if (q && !t.title.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) {
      return false;
    }
    if (filters.statusId && t.statusId !== filters.statusId) return false;
    if (filters.priority && t.priority !== filters.priority) return false;
    if (filters.assigneeId) {
      if (filters.assigneeId === "__unassigned__" && t.assigneeId !== null) return false;
      if (filters.assigneeId !== "__unassigned__" && t.assigneeId !== filters.assigneeId) {
        return false;
      }
    }
    if (filters.tagId && !t.tags.some((tg) => tg.id === filters.tagId)) return false;
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case "priority":
        return PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority];
      case "dueDate": {
        const da = a.dueDate ?? "9999-12-31";
        const db = b.dueDate ?? "9999-12-31";
        return da.localeCompare(db);
      }
      case "title":
        return a.title.localeCompare(b.title);
      default:
        return a.position - b.position;
    }
  });
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
  return `${s}s`;
}
