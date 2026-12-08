import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  ListTree,
  MessageSquare,
  Paperclip,
  Plus,
} from "lucide-react";
import { useMemo, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectStatus, TaskSummary, UserProfile } from "@core/ipc/client";
import { useAppSettingsStore } from "@core/settings/useAppSettingsStore";
import { Badge, Button } from "@shared/index";
import { formatDuration, PRIORITY_COLORS } from "./filterUtils";

type CalendarMode = "month" | "week" | "day";

interface CalendarViewProps {
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  users?: UserProfile[];
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
  onRescheduleTask: (task: TaskSummary, newDueDate: string) => void;
  onCreateTaskOnDate: (title: string, dueDate: string) => void;
}

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfWeekMonday(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function addDays(d: Date, n: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() + n);
  return copy;
}

export function CalendarView({
  tasks,
  allTasks,
  statuses,
  users = [],
  canWrite,
  onSelectTask,
  onRescheduleTask,
  onCreateTaskOnDate,
}: CalendarViewProps) {
  const { t, i18n } = useTranslation();
  const workingDays = useAppSettingsStore((s) => s.workingDays);
  const [mode, setMode] = useState<CalendarMode>("month");
  const [cursor, setCursor] = useState(() => new Date());
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [quickDate, setQuickDate] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");

  const workingDaySet = useMemo(() => new Set(workingDays), [workingDays]);
  const doneStatusIds = useMemo(
    () => new Set(statuses.filter((s) => s.category === "done").map((s) => s.id)),
    [statuses],
  );
  const subtasksByParent = useMemo(() => {
    const map = new Map<string, TaskSummary[]>();
    for (const tk of allTasks ?? []) {
      if (!tk.parentTaskId) continue;
      const arr = map.get(tk.parentTaskId) ?? [];
      arr.push(tk);
      map.set(tk.parentTaskId, arr);
    }
    return map;
  }, [allTasks]);
  const todayIso = toIsoDate(new Date());
  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  const days = useMemo(() => {
    if (mode === "day") {
      return [new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate())];
    }
    if (mode === "week") {
      const start = startOfWeekMonday(cursor);
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const firstOfMonth = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const gridStart = startOfWeekMonday(firstOfMonth);
    return Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  }, [cursor, mode]);

  const unscheduled = useMemo(() => tasks.filter((x) => !x.dueDate), [tasks]);

  const navigate = (delta: -1 | 1) => {
    setCursor((prev) => {
      if (mode === "day") return addDays(prev, delta);
      if (mode === "week") return addDays(prev, delta * 7);
      return new Date(prev.getFullYear(), prev.getMonth() + delta, 1);
    });
  };

  const handleDragStart = (e: DragEvent, taskId: string) => {
    e.dataTransfer.setData("text/nexuspm-task-id", taskId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDropOnDate = (e: DragEvent, isoDate: string) => {
    e.preventDefault();
    setDragOverDate(null);
    if (!canWrite) return;
    const taskId = e.dataTransfer.getData("text/nexuspm-task-id");
    const task = tasks.find((x) => x.id === taskId);
    if (task && task.dueDate !== isoDate) {
      onRescheduleTask(task, isoDate);
    }
  };

  const headerTitle =
    mode === "day"
      ? cursor.toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" })
      : cursor.toLocaleDateString(locale, { month: "long", year: "numeric" });

  const weekdayColumns = useMemo(() => {
    const monday = startOfWeekMonday(new Date());
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      return {
        dayOfWeek: date.getDay(),
        label: date.toLocaleDateString(locale, { weekday: "short" }),
      };
    });
  }, [locale]);

  /** Nombre de jours ouvrés dans la période affichée (exclut les jours non travaillés/grisés). */
  const periodWorkingDaysCount = useMemo(() => {
    if (mode === "month") {
      return days.filter(
        (d) => d.getMonth() === cursor.getMonth() && workingDaySet.has(d.getDay()),
      ).length;
    }
    return days.filter((d) => workingDaySet.has(d.getDay())).length;
  }, [days, mode, cursor, workingDaySet]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-elevated px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => navigate(-1)} aria-label="Précédent">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setCursor(new Date())}>
            {t("calendar.today")}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => navigate(1)} aria-label="Suivant">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <span className="ml-2 text-sm font-semibold capitalize">{headerTitle}</span>
          {mode === "day" ? (
            <Badge variant={periodWorkingDaysCount > 0 ? "brand" : "neutral"}>
              {periodWorkingDaysCount > 0
                ? t("calendar.workingDayBadge")
                : t("calendar.nonWorkingDayBadge")}
            </Badge>
          ) : (
            <Badge variant="brand">
              {t("calendar.workingDaysCount", { count: periodWorkingDaysCount })}
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-border-default bg-bg-secondary p-0.5">
          {(["month", "week", "day"] as CalendarMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                mode === m
                  ? "bg-bg-elevated text-text-primary shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {t(`calendar.${m}`)}
            </button>
          ))}
        </div>
      </div>

      <p className="text-xs text-text-muted">{t("calendar.dropHint")}</p>

      <div className="overflow-hidden rounded-xl border border-border-default bg-bg-elevated">
        {mode !== "day" ? (
          <div className="grid grid-cols-7 border-b border-border-default bg-bg-secondary/60 text-center text-[11px] font-semibold uppercase text-text-muted">
            {weekdayColumns.map((col) => {
              const isWorked = workingDaySet.has(col.dayOfWeek);
              return (
                <div
                  key={col.dayOfWeek}
                  className={`py-2 ${isWorked ? "" : "bg-bg-subtle/60 italic opacity-65"}`}
                >
                  {col.label}
                </div>
              );
            })}
          </div>
        ) : null}

        <div className={`grid ${mode === "day" ? "grid-cols-1" : "grid-cols-7"}`}>
          {days.map((d) => {
            const iso = toIsoDate(d);
            const inCurrentMonth = d.getMonth() === cursor.getMonth();
            const isToday = iso === todayIso;
            const isWorkingDay = workingDaySet.has(d.getDay());
            const dayTasks = tasks.filter((x) => x.dueDate === iso);

            return (
              <div
                key={iso}
                onDragOver={(e) => {
                  if (!canWrite) return;
                  e.preventDefault();
                  setDragOverDate(iso);
                }}
                onDragLeave={() => setDragOverDate((cur) => (cur === iso ? null : cur))}
                onDrop={(e) => handleDropOnDate(e, iso)}
                title={!isWorkingDay ? t("calendar.nonWorkingDayHint") : undefined}
                className={`min-h-28 border-b border-r border-border-default p-2 transition-colors ${
                  dragOverDate === iso
                    ? "bg-brand-50/60 dark:bg-brand-50/20"
                    : !isWorkingDay
                      ? "nexus-non-working-day"
                      : ""
                } ${mode === "month" && !inCurrentMonth ? "opacity-55" : ""}`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold ${
                        isToday
                          ? "bg-brand-600 text-white"
                          : isWorkingDay
                            ? "text-text-secondary"
                            : "text-text-muted"
                      }`}
                    >
                      {d.getDate()}
                    </span>
                    {!isWorkingDay ? (
                      <span className="rounded bg-bg-elevated/80 px-1.5 py-0.5 text-[9px] font-medium text-text-muted">
                        {t("calendar.nonWorkingShort")}
                      </span>
                    ) : null}
                  </div>
                  {canWrite ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickDate(iso);
                        setQuickTitle("");
                      }}
                      title={t("calendar.addOnDate", { date: iso })}
                      className="rounded p-0.5 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </div>

                <div className={`flex flex-col ${mode === "month" ? "gap-1" : "gap-2"}`}>
                  {dayTasks.map((task) => {
                    const statusObj = statuses.find((s) => s.id === task.statusId);
                    const stColor = statusObj?.color ?? "#6366F1";

                    if (mode === "month") {
                      return (
                        <button
                          key={task.id}
                          type="button"
                          draggable={canWrite}
                          onDragStart={(e) => handleDragStart(e, task.id)}
                          onClick={() => onSelectTask(task.id)}
                          className="flex items-center gap-1.5 truncate rounded-md border border-border-default bg-bg-primary px-2 py-1 text-left text-[11px] font-medium hover:border-brand-500/60 cursor-pointer"
                          style={{ borderLeftWidth: 3, borderLeftColor: stColor }}
                        >
                          {task.isMilestone ? (
                            <Flag className="h-3 w-3 shrink-0 text-amber-500" />
                          ) : null}
                          <span className="truncate">{task.title}</span>
                        </button>
                      );
                    }

                    // Mode Semaine / Jour : cartes détaillées alignées sur la vue Kanban
                    const assignee = users.find((u) => u.id === task.assigneeId);
                    const subs = subtasksByParent.get(task.id) ?? [];
                    const doneSubs = subs.filter((s) => doneStatusIds.has(s.statusId)).length;

                    return (
                      <button
                        key={task.id}
                        type="button"
                        draggable={canWrite}
                        onDragStart={(e) => handleDragStart(e, task.id)}
                        onClick={() => onSelectTask(task.id)}
                        style={{ borderLeftWidth: 3, borderLeftColor: stColor }}
                        className="flex flex-col gap-2 rounded-xl border border-border-default bg-bg-elevated p-2.5 text-left shadow-xs transition-colors hover:border-brand-500/50 cursor-pointer"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold leading-snug text-text-primary">
                            {task.title}
                          </span>
                          {statusObj ? (
                            <span
                              className="shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold text-white"
                              style={{ backgroundColor: stColor }}
                            >
                              {statusObj.name}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                            style={{ backgroundColor: PRIORITY_COLORS[task.priority] }}
                          >
                            {t(`tasks.priorities.${task.priority}`)}
                          </span>
                          {task.isMilestone ? (
                            <Badge variant="brand" className="text-[10px]">
                              <Flag className="h-2.5 w-2.5" />
                              {t("tasks.milestone")}
                            </Badge>
                          ) : null}
                          {task.dueDate ? (
                            <span className="rounded bg-bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-text-secondary">
                              {task.startDate && task.startDate !== task.dueDate
                                ? `${task.startDate} → ${task.dueDate}`
                                : task.dueDate}
                            </span>
                          ) : null}
                        </div>

                        {task.tags.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {task.tags.map((tg) => (
                              <span
                                key={tg.id}
                                className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 dark:text-brand-500"
                              >
                                #{tg.name}
                              </span>
                            ))}
                          </div>
                        ) : null}

                        <div className="flex items-center justify-between gap-2 border-t border-border-default pt-1.5 text-[10px] text-text-muted">
                          <div className="flex flex-wrap items-center gap-2">
                            {subs.length > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <ListTree className="h-3 w-3" />
                                {doneSubs}/{subs.length}
                              </span>
                            ) : null}
                            {task.checklistTotal > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckSquare className="h-3 w-3" />
                                {task.checklistDone}/{task.checklistTotal}
                              </span>
                            ) : null}
                            {task.commentCount > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <MessageSquare className="h-3 w-3" />
                                {task.commentCount}
                              </span>
                            ) : null}
                            {task.attachmentCount > 0 ? (
                              <span className="inline-flex items-center gap-1">
                                <Paperclip className="h-3 w-3" />
                                {task.attachmentCount}
                              </span>
                            ) : null}
                            {task.trackedSeconds > 0 ? (
                              <span className="inline-flex items-center gap-1 font-mono">
                                <Clock className="h-3 w-3" />
                                {formatDuration(task.trackedSeconds)}
                              </span>
                            ) : null}
                          </div>
                          {assignee ? (
                            <span
                              title={assignee.displayName}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                              style={{ backgroundColor: assignee.avatarColor }}
                            >
                              {assignee.displayName.slice(0, 2).toUpperCase()}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}

                  {quickDate === iso ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (quickTitle.trim()) {
                          onCreateTaskOnDate(quickTitle.trim(), iso);
                        }
                        setQuickDate(null);
                        setQuickTitle("");
                      }}
                      className="mt-1"
                    >
                      <input
                        autoFocus
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        onBlur={() => setQuickDate(null)}
                        placeholder={t("tasks.quickAddPlaceholder")}
                        className="w-full rounded border border-brand-500 bg-bg-primary px-1.5 py-1 text-[11px] focus:outline-none"
                      />
                    </form>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {unscheduled.length > 0 ? (
        <div className="rounded-xl border border-border-default bg-bg-elevated p-3">
          <div className="mb-2 flex items-center gap-2">
            <span className="text-xs font-semibold text-text-secondary">
              {t("calendar.unscheduled")}
            </span>
            <Badge variant="neutral">{unscheduled.length}</Badge>
          </div>
          <div className="flex flex-wrap gap-2">
            {unscheduled.map((task) => (
              <button
                key={task.id}
                type="button"
                draggable={canWrite}
                onDragStart={(e) => handleDragStart(e, task.id)}
                onClick={() => onSelectTask(task.id)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-primary px-2.5 py-1 text-xs font-medium hover:border-brand-500/60 cursor-grab"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: PRIORITY_COLORS[task.priority] }}
                />
                {task.title}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
