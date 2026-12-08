import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Flag,
  Link2,
  Plus,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectStatus, TaskDependency, TaskSummary } from "@core/ipc/client";
import { Button, HelpTip, Select, requestDeleteConfirmation } from "@shared/index";

type GanttZoom = "day" | "week" | "month" | "quarter";

const PX_PER_DAY: Record<GanttZoom, number> = {
  day: 36,
  week: 20,
  month: 10,
  quarter: 5,
};

const ROW_HEIGHT = 44;

interface GanttViewProps {
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  dependencies: TaskDependency[];
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
  onUpdateDates: (task: TaskSummary, startDate: string, dueDate: string) => void;
  onAddDependency: (taskId: string, dependsOnTaskId: string) => void;
  onDeleteDependency: (dependencyId: string) => void;
}

function parseIsoDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y || 2026, (m || 1) - 1, d || 1);
}

function formatIsoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDays(d: Date, days: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function diffDays(a: Date, b: Date): number {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcB - utcA) / 86_400_000);
}

interface DragState {
  task: TaskSummary;
  mode: "move" | "resize-left" | "resize-right";
  originX: number;
  origStart: Date;
  origEnd: Date;
  deltaDays: number;
}

export function GanttView({
  tasks,
  allTasks,
  statuses,
  dependencies,
  canWrite,
  onSelectTask,
  onUpdateDates,
  onAddDependency,
  onDeleteDependency,
}: GanttViewProps) {
  const { t, i18n } = useTranslation();
  const [zoom, setZoom] = useState<GanttZoom>("week");
  const [drag, setDrag] = useState<DragState | null>(null);
  const [depFromId, setDepFromId] = useState("");
  const [depToId, setDepToId] = useState("");
  // Sous-tâches affichées par défaut ; `collapsedIds` mémorise celles repliées manuellement
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});
  const [titleSort, setTitleSort] = useState<"none" | "asc" | "desc">("none");

  const pxPerDay = PX_PER_DAY[zoom];
  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  const today = useMemo(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }, []);

  const subtasksByParent = useMemo(() => {
    const map = new Map<string, TaskSummary[]>();
    for (const tk of allTasks ?? []) {
      if (!tk.parentTaskId) continue;
      const list = map.get(tk.parentTaskId) ?? [];
      list.push(tk);
      map.set(tk.parentTaskId, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.position - b.position);
    }
    return map;
  }, [allTasks]);

  const toggleCollapse = (parentId: string) => {
    setCollapsedIds((prev) => ({ ...prev, [parentId]: !prev[parentId] }));
  };

  const parentIdsWithSubtasks = useMemo(
    () => tasks.filter((tk) => (subtasksByParent.get(tk.id)?.length ?? 0) > 0).map((tk) => tk.id),
    [tasks, subtasksByParent],
  );

  const allSubtasksCollapsed =
    parentIdsWithSubtasks.length > 0 &&
    parentIdsWithSubtasks.every((id) => Boolean(collapsedIds[id]));

  const handleToggleAllSubtasks = () => {
    if (allSubtasksCollapsed) {
      setCollapsedIds({});
    } else {
      const next: Record<string, boolean> = {};
      for (const id of parentIdsWithSubtasks) next[id] = true;
      setCollapsedIds(next);
    }
  };

  // Liste hiérarchique des lignes visibles (tâches parentes + sous-tâches dépliées par défaut)
  const scheduledRows = useMemo(() => {
    const rows: {
      task: TaskSummary;
      depth: number;
      hasChildren: boolean;
      start: Date;
      end: Date;
    }[] = [];

    const pushTask = (task: TaskSummary, depth: number, hasChildren: boolean) => {
      const start = task.startDate
        ? parseIsoDay(task.startDate)
        : task.dueDate
          ? addDays(parseIsoDay(task.dueDate), task.isMilestone ? 0 : -2)
          : today;
      const rawEnd = task.dueDate
        ? parseIsoDay(task.dueDate)
        : task.isMilestone
          ? start
          : addDays(start, 3);
      const end = rawEnd < start ? start : rawEnd;
      rows.push({ task, depth, hasChildren, start, end });
    };

    const sortTasks = (list: TaskSummary[]) => {
      if (titleSort === "none") return list;
      const mul = titleSort === "asc" ? 1 : -1;
      return [...list].sort(
        (a, b) => a.title.localeCompare(b.title, locale, { numeric: true, sensitivity: "base" }) * mul,
      );
    };

    for (const parent of sortTasks(tasks)) {
      const children = sortTasks(subtasksByParent.get(parent.id) ?? []);
      const hasChildren = children.length > 0;
      pushTask(parent, 0, hasChildren);
      if (hasChildren && !collapsedIds[parent.id]) {
        for (const sub of children) {
          pushTask(sub, 1, false);
        }
      }
    }

    return rows;
  }, [tasks, subtasksByParent, collapsedIds, today, titleSort, locale]);

  const allVisibleForDeps = useMemo(() => {
    const pool = allTasks && allTasks.length > 0 ? allTasks : tasks;
    return pool;
  }, [allTasks, tasks]);

  const { rangeStart, totalDays } = useMemo(() => {
    let minD = addDays(today, -7);
    let maxD = addDays(today, 45);
    for (const row of scheduledRows) {
      if (row.start < minD) minD = addDays(row.start, -7);
      if (row.end > maxD) maxD = addDays(row.end, 14);
    }
    const span = Math.max(45, diffDays(minD, maxD));
    return { rangeStart: minD, totalDays: span };
  }, [scheduledRows, today]);

  useEffect(() => {
    if (!drag) return;
    const onMove = (e: PointerEvent) => {
      const deltaDays = Math.round((e.clientX - drag.originX) / pxPerDay);
      setDrag((prev) => (prev ? { ...prev, deltaDays } : null));
    };
    const onUp = () => {
      setDrag((current) => {
        if (current && current.deltaDays !== 0) {
          let newStart = current.origStart;
          let newEnd = current.origEnd;
          if (current.mode === "move") {
            newStart = addDays(current.origStart, current.deltaDays);
            newEnd = addDays(current.origEnd, current.deltaDays);
          } else if (current.mode === "resize-left") {
            const candidate = addDays(current.origStart, current.deltaDays);
            newStart = candidate <= current.origEnd ? candidate : current.origEnd;
          } else if (current.mode === "resize-right") {
            const candidate = addDays(current.origEnd, current.deltaDays);
            newEnd = candidate >= current.origStart ? candidate : current.origStart;
          }
          onUpdateDates(current.task, formatIsoDay(newStart), formatIsoDay(newEnd));
        }
        return null;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag, pxPerDay, onUpdateDates]);

  const timelineWidth = totalDays * pxPerDay;
  const todayOffsetPx = diffDays(rangeStart, today) * pxPerDay;

  const headerTicks = useMemo(() => {
    const ticks: { label: string; leftPx: number; widthPx: number }[] = [];
    if (zoom === "day") {
      for (let i = 0; i < totalDays; i += 1) {
        const d = addDays(rangeStart, i);
        ticks.push({
          label: d.toLocaleDateString(locale, { day: "2-digit", month: "short" }),
          leftPx: i * pxPerDay,
          widthPx: pxPerDay,
        });
      }
    } else if (zoom === "week") {
      for (let i = 0; i < totalDays; i += 7) {
        const d = addDays(rangeStart, i);
        ticks.push({
          label: d.toLocaleDateString(locale, { day: "2-digit", month: "short" }),
          leftPx: i * pxPerDay,
          widthPx: Math.min(7, totalDays - i) * pxPerDay,
        });
      }
    } else {
      const step = zoom === "month" ? 30 : 90;
      for (let i = 0; i < totalDays; i += step) {
        const d = addDays(rangeStart, i);
        ticks.push({
          label: d.toLocaleDateString(locale, { month: "short", year: "2-digit" }),
          leftPx: i * pxPerDay,
          widthPx: Math.min(step, totalDays - i) * pxPerDay,
        });
      }
    }
    return ticks;
  }, [zoom, totalDays, rangeStart, pxPerDay, locale]);

  // Coordonnées visuelles de chaque barre (incluant aperçu drag temps réel)
  const barCoords = useMemo(() => {
    const map = new Map<string, { rowIdx: number; left: number; width: number }>();
    scheduledRows.forEach((row, idx) => {
      let s = row.start;
      let e = row.end;
      if (drag && drag.task.id === row.task.id) {
        if (drag.mode === "move") {
          s = addDays(s, drag.deltaDays);
          e = addDays(e, drag.deltaDays);
        } else if (drag.mode === "resize-left") {
          const cand = addDays(s, drag.deltaDays);
          s = cand <= e ? cand : e;
        } else {
          const cand = addDays(e, drag.deltaDays);
          e = cand >= s ? cand : s;
        }
      }
      const left = diffDays(rangeStart, s) * pxPerDay;
      const durationDays = Math.max(1, diffDays(s, e) + 1);
      const width = row.task.isMilestone ? 20 : Math.max(20, durationDays * pxPerDay);
      map.set(row.task.id, { rowIdx: idx, left, width });
    });
    return map;
  }, [scheduledRows, drag, rangeStart, pxPerDay]);

  const handleLinkSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!depFromId || !depToId || depFromId === depToId) return;
    onAddDependency(depToId, depFromId);
    setDepFromId("");
    setDepToId("");
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-elevated px-4 py-3">
        <div className="flex items-center gap-2">
          <p className="text-xs text-text-secondary">{t("gantt.dragHint")}</p>
          <HelpTip
            title={t("help.gantt.title")}
            content={t("help.gantt.content")}
            bullets={[
              t("help.gantt.bullet1"),
              t("help.gantt.bullet2"),
              t("help.gantt.bullet3"),
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {parentIdsWithSubtasks.length > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={handleToggleAllSubtasks}
              leftIcon={
                allSubtasksCollapsed ? (
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                )
              }
            >
              {allSubtasksCollapsed ? t("gantt.expandAll") : t("gantt.collapseAll")}
            </Button>
          ) : null}
          <div className="flex items-center gap-1 rounded-lg border border-border-default bg-bg-secondary p-0.5">
            {(["day", "week", "month", "quarter"] as GanttZoom[]).map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZoom(z)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  zoom === z
                    ? "bg-bg-elevated text-text-primary shadow-xs"
                    : "text-text-secondary hover:text-text-primary"
                }`}
              >
                {t(`gantt.${z}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {scheduledRows.length === 0 ? (
        <div className="rounded-xl border border-border-default bg-bg-elevated p-8 text-center text-sm text-text-muted">
          {t("gantt.noDatedTasks")}
        </div>
      ) : (
        <div className="flex overflow-hidden rounded-xl border border-border-default bg-bg-elevated">
          {/* Colonne titres avec chevrons déplier/replier sous-tâches */}
          <div className="w-72 shrink-0 border-r border-border-default">
            <div className="flex h-10 items-center gap-1.5 border-b border-border-default bg-bg-secondary/60 px-2.5 text-xs font-semibold uppercase text-text-muted">
              {parentIdsWithSubtasks.length > 0 ? (
                <button
                  type="button"
                  onClick={handleToggleAllSubtasks}
                  aria-label={allSubtasksCollapsed ? t("gantt.expandAll") : t("gantt.collapseAll")}
                  title={allSubtasksCollapsed ? t("gantt.expandAll") : t("gantt.collapseAll")}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted transition-colors hover:bg-bg-elevated hover:text-text-primary cursor-pointer"
                >
                  {allSubtasksCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="inline-block w-5 shrink-0" />
              )}
              <button
                type="button"
                onClick={() =>
                  setTitleSort((prev) => (prev === "asc" ? "desc" : "asc"))
                }
                title={
                  titleSort === "asc" ? t("gantt.sortDesc") : t("gantt.sortAsc")
                }
                className="inline-flex flex-1 items-center gap-1.5 text-left uppercase transition-colors hover:text-text-primary cursor-pointer"
              >
                <span>{t("gantt.taskLabel")}</span>
                {titleSort === "asc" ? (
                  <ArrowUp className="h-3.5 w-3.5 text-brand-500" />
                ) : titleSort === "desc" ? (
                  <ArrowDown className="h-3.5 w-3.5 text-brand-500" />
                ) : (
                  <ArrowUpDown className="h-3 w-3 opacity-60" />
                )}
              </button>
            </div>
            {scheduledRows.map(({ task, depth, hasChildren }) => {
              const isCollapsed = Boolean(collapsedIds[task.id]);
              return (
                <div
                  key={task.id}
                  style={{ height: ROW_HEIGHT }}
                  className={`flex items-center gap-1.5 border-b border-border-default text-xs ${
                    depth > 0 ? "bg-bg-primary/45 pl-8 pr-3" : "px-2.5"
                  }`}
                >
                  {depth === 0 ? (
                    hasChildren ? (
                      <button
                        type="button"
                        onClick={() => toggleCollapse(task.id)}
                        aria-label={
                          isCollapsed ? t("tasks.expandSubtasks") : t("tasks.collapseSubtasks")
                        }
                        title={
                          isCollapsed ? t("tasks.expandSubtasks") : t("tasks.collapseSubtasks")
                        }
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    ) : (
                      <span className="inline-block w-5 shrink-0" />
                    )
                  ) : (
                    <span className="text-text-muted">↳</span>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectTask(task.id)}
                    className={`flex min-w-0 flex-1 items-center gap-1.5 truncate hover:text-brand-600 cursor-pointer ${
                      depth > 0
                        ? "font-normal text-text-secondary"
                        : "font-medium text-text-primary"
                    }`}
                  >
                    {task.isMilestone ? (
                      <Flag className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    ) : null}
                    <span className="truncate">{task.title}</span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Timeline scrollable */}
          <div className="flex-1 overflow-x-auto">
            <div style={{ width: timelineWidth }} className="relative">
              {/* En-têtes de dates */}
              <div className="relative h-10 border-b border-border-default bg-bg-secondary/60">
                {headerTicks.map((tk, i) => (
                  <div
                    key={i}
                    style={{ left: tk.leftPx, width: tk.widthPx }}
                    className="absolute top-0 flex h-full items-center border-r border-border-default px-1.5 text-[11px] font-medium text-text-muted"
                  >
                    <span className="truncate">{tk.label}</span>
                  </div>
                ))}
              </div>

              {/* Grille & Barres */}
              <div
                style={{ height: scheduledRows.length * ROW_HEIGHT }}
                className="relative select-none"
              >
                {/* Ligne verticale Aujourd'hui */}
                {todayOffsetPx >= 0 && todayOffsetPx <= timelineWidth ? (
                  <div
                    style={{ left: todayOffsetPx }}
                    className="pointer-events-none absolute top-0 bottom-0 z-10 w-0.5 bg-rose-500/75"
                  />
                ) : null}

                {/* Calque SVG des dépendances */}
                <svg
                  className="pointer-events-none absolute inset-0 z-10"
                  width={timelineWidth}
                  height={scheduledRows.length * ROW_HEIGHT}
                >
                  <defs>
                    <marker
                      id="gantt-arrow"
                      markerWidth="8"
                      markerHeight="8"
                      refX="6"
                      refY="3"
                      orient="auto"
                    >
                      <path d="M0,0 L0,6 L6,3 z" fill="#6366F1" />
                    </marker>
                  </defs>
                  {dependencies.map((dep) => {
                    const from = barCoords.get(dep.dependsOnTaskId);
                    const to = barCoords.get(dep.taskId);
                    if (!from || !to) return null;
                    const x1 = from.left + from.width;
                    const y1 = from.rowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
                    const x2 = to.left;
                    const y2 = to.rowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;
                    const midX = x2 >= x1 + 16 ? (x1 + x2) / 2 : x1 + 14;
                    const d =
                      x2 >= x1 + 16
                        ? `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`
                        : `M ${x1} ${y1} L ${x1 + 12} ${y1} L ${x1 + 12} ${(y1 + y2) / 2} L ${x2 - 12} ${(y1 + y2) / 2} L ${x2 - 12} ${y2} L ${x2} ${y2}`;
                    return (
                      <path
                        key={dep.id}
                        d={d}
                        fill="none"
                        stroke="#6366F1"
                        strokeWidth={1.75}
                        markerEnd="url(#gantt-arrow)"
                        opacity={0.85}
                      />
                    );
                  })}
                </svg>

                {/* Lignes & Barres */}
                {scheduledRows.map(({ task, depth, start, end }) => {
                  const coords = barCoords.get(task.id)!;
                  const stColor =
                    statuses.find((s) => s.id === task.statusId)?.color ?? "#6366F1";

                  return (
                    <div
                      key={task.id}
                      style={{ height: ROW_HEIGHT }}
                      className={`relative border-b border-border-default ${
                        depth > 0 ? "bg-bg-primary/45" : ""
                      }`}
                    >
                      {task.isMilestone ? (
                        <div
                          onPointerDown={(e) => {
                            if (!canWrite) return;
                            e.stopPropagation();
                            setDrag({
                              task,
                              mode: "move",
                              originX: e.clientX,
                              origStart: start,
                              origEnd: end,
                              deltaDays: 0,
                            });
                          }}
                          onDoubleClick={() => onSelectTask(task.id)}
                          style={{ left: coords.left }}
                          title={`${task.title} (${formatIsoDay(start)})`}
                          className="absolute top-3 z-20 flex h-5 w-5 rotate-45 items-center justify-center rounded-xs bg-amber-500 shadow-sm cursor-grab active:cursor-grabbing"
                        />
                      ) : (
                        <div
                          onPointerDown={(e) => {
                            if (!canWrite) return;
                            setDrag({
                              task,
                              mode: "move",
                              originX: e.clientX,
                              origStart: start,
                              origEnd: end,
                              deltaDays: 0,
                            });
                          }}
                          onDoubleClick={() => onSelectTask(task.id)}
                          style={{
                            left: coords.left,
                            width: coords.width,
                            backgroundColor: stColor,
                            opacity: depth > 0 ? 0.85 : 1,
                          }}
                          title={`${task.title} (${formatIsoDay(start)} → ${formatIsoDay(end)})`}
                          className={`group absolute z-20 flex items-center rounded-md px-2 text-[11px] font-medium text-white shadow-xs cursor-grab active:cursor-grabbing ${
                            depth > 0 ? "top-2.5 h-6" : "top-2 h-7"
                          }`}
                        >
                          {canWrite ? (
                            <span
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDrag({
                                  task,
                                  mode: "resize-left",
                                  originX: e.clientX,
                                  origStart: start,
                                  origEnd: end,
                                  deltaDays: 0,
                                });
                              }}
                              className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-l-md bg-black/15 opacity-0 group-hover:opacity-100"
                            />
                          ) : null}
                          <span className="truncate">{task.title}</span>
                          {canWrite ? (
                            <span
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                setDrag({
                                  task,
                                  mode: "resize-right",
                                  originX: e.clientX,
                                  origStart: start,
                                  origEnd: end,
                                  deltaDays: 0,
                                });
                              }}
                              className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize rounded-r-md bg-black/15 opacity-0 group-hover:opacity-100"
                            />
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gestion des dépendances */}
      <div className="rounded-xl border border-border-default bg-bg-elevated p-4">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
          <Link2 className="h-3.5 w-3.5" />
          {t("gantt.dependencies")} ({dependencies.length})
        </div>

        {canWrite && allVisibleForDeps.length >= 2 ? (
          <form onSubmit={handleLinkSubmit} className="mb-3 flex flex-wrap items-end gap-2">
            <div className="min-w-48 flex-1">
              <Select
                id="gantt-dep-to"
                label={t("gantt.taskLabel")}
                value={depToId}
                onChange={(e) => setDepToId(e.target.value)}
              >
                <option value="">— {t("gantt.taskLabel")} —</option>
                {allVisibleForDeps.map((tk) => (
                  <option key={tk.id} value={tk.id}>
                    {tk.parentTaskId ? `↳ ${tk.title}` : tk.title}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-48 flex-1">
              <Select
                id="gantt-dep-from"
                label={t("gantt.dependsOn")}
                value={depFromId}
                onChange={(e) => setDepFromId(e.target.value)}
              >
                <option value="">— {t("gantt.dependsOn")} —</option>
                {allVisibleForDeps
                  .filter((tk) => tk.id !== depToId)
                  .map((tk) => (
                    <option key={tk.id} value={tk.id}>
                      {tk.parentTaskId ? `↳ ${tk.title}` : tk.title}
                    </option>
                  ))}
              </Select>
            </div>
            <Button
              size="md"
              type="submit"
              disabled={!depFromId || !depToId}
              leftIcon={<Plus className="h-4 w-4" />}
            >
              {t("gantt.addDependency")}
            </Button>
          </form>
        ) : null}

        {dependencies.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {dependencies.map((dep) => {
              const succ =
                allVisibleForDeps.find((tk) => tk.id === dep.taskId)?.title ?? dep.taskId;
              const pred =
                allVisibleForDeps.find((tk) => tk.id === dep.dependsOnTaskId)?.title ??
                dep.dependsOnTaskId;
              return (
                <li
                  key={dep.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-border-default bg-bg-primary px-2.5 py-1 text-xs"
                >
                  <span>
                    <strong>{pred}</strong> → <strong>{succ}</strong>
                  </span>
                  {canWrite ? (
                    <button
                      type="button"
                      onClick={() =>
                        requestDeleteConfirmation({
                          itemLabel: `${pred} → ${succ}`,
                          entityType: t("confirmDelete.types.dependency"),
                          onConfirm: () => onDeleteDependency(dep.id),
                        })
                      }
                      className="text-text-muted hover:text-status-danger cursor-pointer"
                      aria-label={t("common.delete")}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </div>
  );
}
