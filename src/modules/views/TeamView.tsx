import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CornerDownRight,
  Flag,
  Plus,
  Users,
} from "lucide-react";
import { useMemo, useState, type DragEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectStatus, TaskSummary, UserProfile } from "@core/ipc/client";
import { Badge, Button, Input } from "@shared/index";
import { formatDuration, PRIORITY_COLORS } from "./filterUtils";

type TeamFilterMode = "all" | "open" | "overdue" | "done";

interface TeamViewProps {
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  users: UserProfile[];
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
  onReassignTask: (task: TaskSummary, assigneeId: string | null) => void;
  onQuickCreateForUser: (title: string, assigneeId: string | null) => void;
}

export function TeamView({
  tasks,
  allTasks,
  statuses,
  users,
  canWrite,
  onSelectTask,
  onReassignTask,
  onQuickCreateForUser,
}: TeamViewProps) {
  const { t } = useTranslation();
  const [filterMode, setFilterMode] = useState<TeamFilterMode>("all");
  const [includeSubtasks, setIncludeSubtasks] = useState(true);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [addingForKey, setAddingForKey] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");

  const todayIso = new Date().toISOString().slice(0, 10);
  const doneStatusIds = useMemo(
    () => new Set(statuses.filter((s) => s.category === "done").map((s) => s.id)),
    [statuses],
  );

  const pool = useMemo(
    () => (includeSubtasks && allTasks && allTasks.length > 0 ? allTasks : tasks),
    [includeSubtasks, allTasks, tasks],
  );

  const taskById = useMemo(
    () => new Map((allTasks ?? tasks).map((tk) => [tk.id, tk])),
    [allTasks, tasks],
  );

  const filteredPool = useMemo(() => {
    return pool.filter((tk) => {
      const isDone = doneStatusIds.has(tk.statusId);
      const isOverdue = Boolean(tk.dueDate && tk.dueDate < todayIso && !isDone);
      if (filterMode === "open") return !isDone;
      if (filterMode === "done") return isDone;
      if (filterMode === "overdue") return isOverdue;
      return true;
    });
  }, [pool, filterMode, doneStatusIds, todayIso]);

  const columns = useMemo(() => {
    const list: {
      key: string;
      assigneeId: string | null;
      name: string;
      subtitle: string;
      color: string;
      items: TaskSummary[];
      totalItems: number;
      doneItems: number;
      overdueItems: number;
      estimatedHours: number;
      trackedSeconds: number;
    }[] = users.map((u) => {
      const allForUser = pool.filter((tk) => tk.assigneeId === u.id);
      const visible = filteredPool.filter((tk) => tk.assigneeId === u.id);
      const doneItems = allForUser.filter((tk) => doneStatusIds.has(tk.statusId)).length;
      const overdueItems = allForUser.filter(
        (tk) => tk.dueDate && tk.dueDate < todayIso && !doneStatusIds.has(tk.statusId),
      ).length;
      return {
        key: u.id,
        assigneeId: u.id,
        name: u.displayName,
        subtitle: [u.jobTitle, u.department].filter(Boolean).join(" · ") || u.email,
        color: u.avatarColor,
        items: visible,
        totalItems: allForUser.length,
        doneItems,
        overdueItems,
        estimatedHours:
          Math.round(
            (allForUser.reduce((s, tk) => s + (tk.estimatedMinutes ?? 0), 0) / 60) * 10,
          ) / 10,
        trackedSeconds: allForUser.reduce((s, tk) => s + tk.trackedSeconds, 0),
      };
    });

    const unassignedAll = pool.filter((tk) => tk.assigneeId === null);
    const unassignedVisible = filteredPool.filter((tk) => tk.assigneeId === null);
    list.push({
      key: "__unassigned__",
      assigneeId: null,
      name: t("tasks.unassigned"),
      subtitle: t("teamView.unassignedSubtitle"),
      color: "#64748B",
      items: unassignedVisible,
      totalItems: unassignedAll.length,
      doneItems: unassignedAll.filter((tk) => doneStatusIds.has(tk.statusId)).length,
      overdueItems: unassignedAll.filter(
        (tk) => tk.dueDate && tk.dueDate < todayIso && !doneStatusIds.has(tk.statusId),
      ).length,
      estimatedHours:
        Math.round(
          (unassignedAll.reduce((s, tk) => s + (tk.estimatedMinutes ?? 0), 0) / 60) * 10,
        ) / 10,
      trackedSeconds: unassignedAll.reduce((s, tk) => s + tk.trackedSeconds, 0),
    });

    return list;
  }, [users, pool, filteredPool, doneStatusIds, todayIso, t]);

  const handleDragStart = (e: DragEvent, taskId: string) => {
    e.dataTransfer.setData("text/nexuspm-team-task-id", taskId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDropOnColumn = (e: DragEvent, assigneeId: string | null) => {
    e.preventDefault();
    setDragOverColumn(null);
    if (!canWrite) return;
    const taskId = e.dataTransfer.getData("text/nexuspm-team-task-id");
    const task = taskById.get(taskId);
    if (task && task.assigneeId !== assigneeId) {
      onReassignTask(task, assigneeId);
    }
  };

  const handleQuickSubmit = (e: FormEvent, assigneeId: string | null) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    onQuickCreateForUser(quickTitle.trim(), assigneeId);
    setQuickTitle("");
    setAddingForKey(null);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Barre de filtres */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-elevated px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Users className="h-4 w-4 text-brand-500" />
          <span className="text-xs font-semibold text-text-primary">{t("teamView.hint")}</span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={includeSubtasks}
              onChange={(e) => setIncludeSubtasks(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-brand-600"
            />
            {t("teamView.includeSubtasks")}
          </label>

          <div className="flex items-center gap-1 rounded-lg border border-border-default bg-bg-secondary p-0.5">
            {(["all", "open", "overdue", "done"] as TeamFilterMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  filterMode === mode
                    ? "bg-bg-elevated text-text-primary shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {t(`teamView.filters.${mode}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Cartes d'équipe (colonnes par collaborateur) */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {columns.map((col) => {
          const pct = col.totalItems > 0 ? Math.round((col.doneItems / col.totalItems) * 100) : 0;
          const isOver = dragOverColumn === col.key;

          return (
            <div
              key={col.key}
              onDragOver={(e) => {
                if (!canWrite) return;
                e.preventDefault();
                setDragOverColumn(col.key);
              }}
              onDragLeave={() => setDragOverColumn((cur) => (cur === col.key ? null : cur))}
              onDrop={(e) => handleDropOnColumn(e, col.assigneeId)}
              className={`flex flex-col rounded-xl border bg-bg-elevated transition-colors ${
                isOver
                  ? "border-brand-500 ring-2 ring-brand-500/25"
                  : "border-border-default"
              }`}
            >
              {/* En-tête collaborateur */}
              <div className="flex flex-col gap-2.5 border-b border-border-default p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                      style={{ backgroundColor: col.color }}
                    >
                      {col.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-text-primary">{col.name}</p>
                      <p className="truncate text-[11px] text-text-muted">{col.subtitle}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {col.overdueItems > 0 ? (
                      <Badge variant="danger" className="text-[10px]">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        {col.overdueItems}
                      </Badge>
                    ) : null}
                    <Badge variant="neutral">{col.items.length}</Badge>
                  </div>
                </div>

                {/* Progression & synthèse temps */}
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11px] text-text-muted">
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                      {col.doneItems}/{col.totalItems} ({pct}%)
                    </span>
                    <span className="inline-flex items-center gap-2 font-mono">
                      <span>{col.estimatedHours}h est.</span>
                      {col.trackedSeconds > 0 ? (
                        <span className="inline-flex items-center gap-0.5 text-brand-600 dark:text-brand-400">
                          <Clock className="h-3 w-3" />
                          {formatDuration(col.trackedSeconds)}
                        </span>
                      ) : null}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Liste des tâches du collaborateur */}
              <div className="flex max-h-96 flex-1 flex-col gap-2 overflow-y-auto p-3">
                {col.items.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border-default px-3 py-6 text-center text-xs text-text-muted">
                    {t("teamView.emptyColumn")}
                  </p>
                ) : (
                  col.items.map((task) => {
                    const st = statuses.find((s) => s.id === task.statusId);
                    const stColor = st?.color ?? "#6366F1";
                    const parent = task.parentTaskId ? taskById.get(task.parentTaskId) : null;
                    const isLate = Boolean(
                      task.dueDate && task.dueDate < todayIso && !doneStatusIds.has(task.statusId),
                    );
                    return (
                      <button
                        key={task.id}
                        type="button"
                        draggable={canWrite}
                        onDragStart={(e) => handleDragStart(e, task.id)}
                        onClick={() => onSelectTask(task.id)}
                        style={{ borderLeftWidth: 3, borderLeftColor: stColor }}
                        className="flex flex-col gap-1.5 rounded-lg border border-border-default bg-bg-primary p-2.5 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
                      >
                        {parent ? (
                          <span className="truncate text-[10px] font-medium text-text-muted">
                            {parent.title}
                          </span>
                        ) : null}
                        <div className="flex items-start justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-text-primary">
                            {parent ? (
                              <CornerDownRight className="h-3 w-3 shrink-0 text-brand-500/70" />
                            ) : null}
                            <span className="truncate">{task.title}</span>
                          </span>
                          {st ? (
                            <span
                              className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold text-white"
                              style={{ backgroundColor: stColor }}
                            >
                              {st.name}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] text-text-muted">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-semibold text-white"
                              style={{ backgroundColor: PRIORITY_COLORS[task.priority] }}
                            >
                              <Flag className="h-2.5 w-2.5" />
                              {t(`tasks.priorities.${task.priority}`)}
                            </span>
                            {task.dueDate ? (
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono ${
                                  isLate
                                    ? "bg-rose-500/15 font-semibold text-rose-600 dark:text-rose-400"
                                    : "bg-bg-secondary text-text-secondary"
                                }`}
                              >
                                {task.dueDate}
                              </span>
                            ) : null}
                          </div>
                          {task.trackedSeconds > 0 ? (
                            <span className="inline-flex items-center gap-0.5 font-mono">
                              <Clock className="h-2.5 w-2.5" />
                              {formatDuration(task.trackedSeconds)}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Ajout rapide assigné à ce membre */}
              {canWrite ? (
                <div className="border-t border-border-default p-2.5">
                  {addingForKey === col.key ? (
                    <form
                      onSubmit={(e) => handleQuickSubmit(e, col.assigneeId)}
                      className="flex flex-col gap-1.5"
                    >
                      <Input
                        autoFocus
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder={t("tasks.quickAddPlaceholder")}
                        className="h-8 text-xs"
                      />
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setAddingForKey(null)}>
                          {t("common.cancel")}
                        </Button>
                        <Button size="sm" type="submit">
                          {t("common.create")}
                        </Button>
                      </div>
                    </form>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingForKey(col.key);
                        setQuickTitle("");
                      }}
                      className="flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-xs font-medium text-text-muted transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t("tasks.newTask")}
                    </button>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
