import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  CornerDownRight,
  Pencil,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ipcClient,
  type ProjectTimeEntry,
  type TaskSummary,
  type UserProfile,
} from "@core/ipc/client";
import { useSessionStore } from "@core/session/useSessionStore";
import { Badge, Button, Card, CardContent, HelpTip, Input, requestDeleteConfirmation } from "@shared/index";
import { formatDuration } from "./filterUtils";

interface WorkloadViewProps {
  projectId: string;
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  users: UserProfile[];
  canWrite?: boolean;
  canManage?: boolean;
  onSelectTask: (taskId: string) => void;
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

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function WorkloadView({
  projectId,
  tasks,
  allTasks,
  users,
  canWrite = false,
  canManage = false,
  onSelectTask,
}: WorkloadViewProps) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const currentUser = useSessionStore((s) => s.status?.currentUser);

  const [subTab, setSubTab] = useState<"capacity" | "time">("capacity");
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(new Date()));
  const [weeklyCapacityHours, setWeeklyCapacityHours] = useState(35);
  const [filterUserId, setFilterUserId] = useState<string>("");

  // Édition inline d'une saisie de temps depuis l'écran Suivi du temps
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editHours, setEditHours] = useState("0");
  const [editMinutes, setEditMinutes] = useState("0");
  const [editNote, setEditNote] = useState("");

  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";
  const effectiveTasks = useMemo(
    () => (allTasks && allTasks.length > 0 ? allTasks : tasks),
    [allTasks, tasks],
  );
  const taskById = useMemo(
    () => new Map(effectiveTasks.map((tk) => [tk.id, tk])),
    [effectiveTasks],
  );

  const timeEntriesQuery = useQuery({
    queryKey: ["project", projectId, "timeEntries"],
    queryFn: () => ipcClient.listProjectTimeEntries(projectId),
  });

  const invalidateTime = () => {
    void qc.invalidateQueries({ queryKey: ["project", projectId, "timeEntries"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "tasks"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "allTasks"] });
  };

  const updateEntryMut = useMutation({
    mutationFn: (entryId: string) => {
      const totalMins =
        Math.max(0, Number(editHours) || 0) * 60 + Math.max(0, Number(editMinutes) || 0);
      return ipcClient.updateTimeEntry(entryId, Math.max(1, totalMins), editNote);
    },
    onSuccess: () => {
      setEditingEntryId(null);
      invalidateTime();
    },
  });

  const deleteEntryMut = useMutation({
    mutationFn: (entryId: string) => ipcClient.deleteTimeEntry(entryId),
    onSuccess: () => invalidateTime(),
  });

  const weeks = useMemo(() => {
    return Array.from({ length: 4 }, (_, i) => {
      const start = addDays(weekStart, i * 7);
      const end = addDays(start, 6);
      return {
        key: toIso(start),
        startIso: toIso(start),
        endIso: toIso(end),
        label: `${start.toLocaleDateString(locale, { day: "2-digit", month: "short" })} – ${end.toLocaleDateString(locale, { day: "2-digit", month: "short" })}`,
      };
    });
  }, [weekStart, locale]);

  const rows = useMemo(() => {
    const list: { id: string | null; name: string; color: string }[] = users.map((u) => ({
      id: u.id,
      name: u.displayName,
      color: u.avatarColor,
    }));
    if (effectiveTasks.some((tk) => tk.assigneeId === null)) {
      list.push({ id: null, name: t("tasks.unassigned"), color: "#64748B" });
    }
    return list;
  }, [users, effectiveTasks, t]);

  const getCellTasks = (assigneeId: string | null, startIso: string, endIso: string) => {
    return effectiveTasks.filter((tk) => {
      if (tk.assigneeId !== assigneeId) return false;
      const refDate = tk.dueDate ?? tk.startDate ?? toIso(new Date());
      return refDate >= startIso && refDate <= endIso;
    });
  };

  /**
   * Regroupe les tâches d'une cellule par tâche parente afin de visualiser clairement
   * de quelle tâche parente dépend chaque sous-tâche.
   */
  const groupCellTasksHierarchically = (cellTasks: TaskSummary[]) => {
    const parentGroups: {
      parent: TaskSummary | null;
      parentInCell: boolean;
      subtasks: TaskSummary[];
    }[] = [];
    const groupByParentId = new Map<
      string,
      { parent: TaskSummary | null; parentInCell: boolean; subtasks: TaskSummary[] }
    >();

    // 1. Ajouter d'abord les tâches racines présentes dans la cellule
    const rootItems = cellTasks
      .filter((tk) => !tk.parentTaskId)
      .sort((a, b) => a.position - b.position);
    for (const root of rootItems) {
      const grp = { parent: root, parentInCell: true, subtasks: [] as TaskSummary[] };
      groupByParentId.set(root.id, grp);
      parentGroups.push(grp);
    }

    // 2. Rattacher chaque sous-tâche de la cellule à sa tâche parente
    const subItems = cellTasks
      .filter((tk) => Boolean(tk.parentTaskId))
      .sort((a, b) => a.position - b.position);
    for (const sub of subItems) {
      const pid = sub.parentTaskId!;
      let grp = groupByParentId.get(pid);
      if (!grp) {
        const parentObj = taskById.get(pid) ?? null;
        grp = { parent: parentObj, parentInCell: false, subtasks: [] };
        groupByParentId.set(pid, grp);
        parentGroups.push(grp);
      }
      grp.subtasks.push(sub);
    }

    return parentGroups;
  };

  // Consolidation du suivi de temps par collaborateur
  const timeEntries = useMemo(() => timeEntriesQuery.data ?? [], [timeEntriesQuery.data]);
  const filteredEntries = useMemo(
    () => (filterUserId ? timeEntries.filter((e) => e.userId === filterUserId) : timeEntries),
    [timeEntries, filterUserId],
  );

  const timeStats = useMemo(() => {
    const totalTrackedSec = timeEntries.reduce((sum, e) => sum + e.durationSeconds, 0);
    const totalEstimatedMin = effectiveTasks.reduce((sum, tk) => sum + (tk.estimatedMinutes ?? 0), 0);
    const pctConsumed =
      totalEstimatedMin > 0
        ? Math.round((totalTrackedSec / (totalEstimatedMin * 60)) * 100)
        : 0;

    const byUserMap = new Map<
      string,
      { userId: string; userName: string; color: string; trackedSeconds: number; entryCount: number; taskIds: Set<string> }
    >();
    for (const u of users) {
      byUserMap.set(u.id, {
        userId: u.id,
        userName: u.displayName,
        color: u.avatarColor,
        trackedSeconds: 0,
        entryCount: 0,
        taskIds: new Set(),
      });
    }
    for (const entry of timeEntries) {
      const existing = byUserMap.get(entry.userId) ?? {
        userId: entry.userId,
        userName: entry.userName,
        color: "#6366F1",
        trackedSeconds: 0,
        entryCount: 0,
        taskIds: new Set(),
      };
      existing.trackedSeconds += entry.durationSeconds;
      existing.entryCount += 1;
      existing.taskIds.add(entry.taskId);
      byUserMap.set(entry.userId, existing);
    }

    const byUser = Array.from(byUserMap.values())
      .filter((u) => u.entryCount > 0 || u.trackedSeconds > 0)
      .sort((a, b) => b.trackedSeconds - a.trackedSeconds);

    return {
      totalTrackedSec,
      totalEstimatedMin,
      pctConsumed,
      byUser,
    };
  }, [timeEntries, effectiveTasks, users]);

  const startEditEntry = (entry: ProjectTimeEntry) => {
    const totalMins = Math.max(1, Math.round(entry.durationSeconds / 60));
    setEditingEntryId(entry.id);
    setEditHours(String(Math.floor(totalMins / 60)));
    setEditMinutes(String(totalMins % 60));
    setEditNote(entry.note);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Bandeau supérieur + Switcher Planification / Suivi du temps */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-elevated px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg border border-border-default bg-bg-secondary p-0.5">
            <button
              type="button"
              onClick={() => setSubTab("capacity")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                subTab === "capacity"
                  ? "bg-bg-elevated text-text-primary shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              {t("workload.tabCapacity")}
            </button>
            <button
              type="button"
              onClick={() => setSubTab("time")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                subTab === "time"
                  ? "bg-bg-elevated text-text-primary shadow-xs"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {t("workload.tabTimeReport")}
              {timeEntries.length > 0 ? (
                <Badge variant="brand" className="text-[10px]">
                  {formatDuration(timeStats.totalTrackedSec)}
                </Badge>
              ) : null}
            </button>
          </div>

          <HelpTip
            title={t("help.workload.title")}
            content={t("help.workload.content")}
            bullets={[
              t("help.workload.bullet1"),
              t("help.workload.bullet2"),
              t("help.workload.bullet3"),
            ]}
          />
        </div>

        {subTab === "capacity" ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setWeekStart((w) => addDays(w, -7))}
                aria-label="Semaine précédente"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setWeekStart(startOfWeekMonday(new Date()))}
              >
                {t("calendar.today")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setWeekStart((w) => addDays(w, 7))}
                aria-label="Semaine suivante"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-text-secondary">{t("workload.weeklyCapacity")} :</span>
              <Input
                type="number"
                min={1}
                max={80}
                value={weeklyCapacityHours}
                onChange={(e) => setWeeklyCapacityHours(Math.max(1, Number(e.target.value) || 35))}
                className="h-8 w-20 text-xs"
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-text-secondary">{t("workload.member")} :</span>
            <select
              value={filterUserId}
              onChange={(e) => setFilterUserId(e.target.value)}
              className="h-8 rounded-lg border border-border-default bg-bg-primary px-2.5 text-xs text-text-primary"
            >
              <option value="">{t("tasks.allAssignees")}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {subTab === "capacity" ? (
        <div className="overflow-x-auto rounded-xl border border-border-default bg-bg-elevated">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border-default bg-bg-secondary/60 uppercase text-text-muted">
              <tr>
                <th className="w-52 px-4 py-3">{t("workload.member")}</th>
                {weeks.map((w) => (
                  <th key={w.key} className="min-w-48 px-3 py-3">
                    {w.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-default">
              {rows.map((member) => (
                <tr key={member.id ?? "unassigned"}>
                  <td className="px-4 py-3 align-top">
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                        style={{ backgroundColor: member.color }}
                      >
                        {member.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="font-semibold text-text-primary">{member.name}</span>
                    </div>
                  </td>
                  {weeks.map((w) => {
                    const cellTasks = getCellTasks(member.id, w.startIso, w.endIso);
                    const estHours =
                      Math.round(
                        (cellTasks.reduce((sum, x) => sum + (x.estimatedMinutes ?? 60), 0) / 60) * 10,
                      ) / 10;
                    const trackedSec = cellTasks.reduce((sum, x) => sum + x.trackedSeconds, 0);
                    const ratio = weeklyCapacityHours > 0 ? estHours / weeklyCapacityHours : 0;
                    const pct = Math.round(ratio * 100);
                    const overloaded = ratio > 1;
                    const nearLimit = ratio >= 0.8 && ratio <= 1;

                    return (
                      <td key={w.key} className="px-3 py-3 align-top">
                        <div
                          className={`rounded-lg border p-2.5 ${
                            overloaded
                              ? "border-rose-500/40 bg-rose-500/10"
                              : nearLimit
                                ? "border-amber-500/40 bg-amber-500/10"
                                : "border-border-default bg-bg-primary"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold">
                              {estHours}h / {weeklyCapacityHours}h
                            </span>
                            {overloaded ? (
                              <Badge variant="danger" className="text-[10px]">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                {pct}% · {t("workload.overload")}
                              </Badge>
                            ) : nearLimit ? (
                              <Badge variant="warning" className="text-[10px]">
                                {pct}%
                              </Badge>
                            ) : (
                              <span className="text-[11px] text-text-muted">{pct}%</span>
                            )}
                          </div>

                          {trackedSec > 0 ? (
                            <p className="mb-1.5 flex items-center gap-1 font-mono text-[10px] text-brand-600 dark:text-brand-400">
                              <Clock className="h-2.5 w-2.5" />
                              {t("workload.trackedShort")} : {formatDuration(trackedSec)}
                            </p>
                          ) : null}

                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
                            <div
                              className={`h-full rounded-full ${
                                overloaded
                                  ? "bg-rose-500"
                                  : nearLimit
                                    ? "bg-amber-500"
                                    : "bg-emerald-500"
                              }`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>

                          {cellTasks.length > 0 ? (
                            <div className="mt-2 flex flex-col gap-1.5">
                              {groupCellTasksHierarchically(cellTasks).map((grp, gIdx) => (
                                <div
                                  key={grp.parent?.id ?? `orphan-${gIdx}`}
                                  className="flex flex-col gap-1"
                                >
                                  {grp.parent ? (
                                    grp.parentInCell ? (
                                      <button
                                        type="button"
                                        onClick={() => onSelectTask(grp.parent!.id)}
                                        className="flex items-center justify-between gap-2 rounded bg-bg-elevated px-2 py-1 text-left text-[11px] font-medium text-text-primary hover:text-brand-600 cursor-pointer"
                                      >
                                        <span className="truncate">{grp.parent.title}</span>
                                        <span className="shrink-0 font-mono text-[10px] text-text-muted">
                                          {Math.round(((grp.parent.estimatedMinutes ?? 60) / 60) * 10) /
                                            10}
                                          h
                                        </span>
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => onSelectTask(grp.parent!.id)}
                                        title={grp.parent.title}
                                        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-left text-[10px] font-semibold text-text-muted hover:text-brand-600 cursor-pointer"
                                      >
                                        <span className="truncate">{grp.parent.title}</span>
                                      </button>
                                    )
                                  ) : null}

                                  {grp.subtasks.length > 0 ? (
                                    <div className="ml-2.5 flex flex-col gap-1 border-l-2 border-brand-500/35 pl-2">
                                      {grp.subtasks.map((sub) => (
                                        <button
                                          key={sub.id}
                                          type="button"
                                          onClick={() => onSelectTask(sub.id)}
                                          className="flex items-center justify-between gap-2 rounded bg-bg-elevated/80 px-2 py-1 text-left text-[11px] text-text-secondary hover:text-brand-600 cursor-pointer"
                                        >
                                          <span className="flex min-w-0 items-center gap-1">
                                            <CornerDownRight className="h-3 w-3 shrink-0 text-brand-500/70" />
                                            <span className="truncate">{sub.title}</span>
                                          </span>
                                          <span className="shrink-0 font-mono text-[10px] text-text-muted">
                                            {Math.round(((sub.estimatedMinutes ?? 60) / 60) * 10) /
                                              10}
                                            h
                                          </span>
                                        </button>
                                      ))}
                                    </div>
                                  ) : null}
                                </div>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* Onglet 2 : Exploitation dédiée du Suivi du temps */
        <div className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-text-muted">{t("workload.totalTracked")}</p>
                <p className="mt-1 font-mono text-xl font-bold text-brand-600 dark:text-brand-400">
                  {formatDuration(timeStats.totalTrackedSec)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-text-muted">{t("workload.totalEstimated")}</p>
                <p className="mt-1 font-mono text-xl font-bold">
                  {formatDuration(timeStats.totalEstimatedMin * 60)}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-text-muted">{t("workload.consumedRatio")}</p>
                <p className="mt-1 font-mono text-xl font-bold">
                  {timeStats.totalEstimatedMin > 0 ? `${timeStats.pctConsumed}%` : "—"}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-text-muted">{t("workload.entriesCount")}</p>
                <p className="mt-1 font-mono text-xl font-bold">{timeEntries.length}</p>
              </CardContent>
            </Card>
          </div>

          {/* Synthèse par collaborateur */}
          {timeStats.byUser.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-border-default bg-bg-elevated">
              <div className="border-b border-border-default bg-bg-secondary/60 px-4 py-2.5 text-xs font-semibold uppercase text-text-muted">
                {t("workload.timeByMember")}
              </div>
              <div className="divide-y divide-border-default">
                {timeStats.byUser.map((u) => {
                  const pctOfTotal =
                    timeStats.totalTrackedSec > 0
                      ? Math.round((u.trackedSeconds / timeStats.totalTrackedSec) * 100)
                      : 0;
                  return (
                    <div
                      key={u.userId}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                          style={{ backgroundColor: u.color }}
                        >
                          {u.userName.slice(0, 2).toUpperCase()}
                        </span>
                        <div>
                          <p className="font-semibold text-text-primary">{u.userName}</p>
                          <p className="text-[11px] text-text-muted">
                            {u.entryCount} {t("workload.entriesUnit")} · {u.taskIds.size}{" "}
                            {t("workload.tasksUnit")}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="hidden w-32 overflow-hidden rounded-full bg-bg-subtle sm:block">
                          <div
                            className="h-2 rounded-full bg-brand-600"
                            style={{ width: `${pctOfTotal}%` }}
                          />
                        </div>
                        <span className="w-16 text-right font-mono font-semibold text-text-primary">
                          {formatDuration(u.trackedSeconds)}
                        </span>
                        <span className="w-10 text-right text-[11px] text-text-muted">
                          {pctOfTotal}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Journal détaillé des saisies */}
          <div className="overflow-hidden rounded-xl border border-border-default bg-bg-elevated">
            <div className="border-b border-border-default bg-bg-secondary/60 px-4 py-2.5 text-xs font-semibold uppercase text-text-muted">
              {t("workload.timeJournal")} ({filteredEntries.length})
            </div>
            {filteredEntries.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-text-muted">
                {t("workload.noTimeEntries")}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border-default text-[11px] uppercase text-text-muted">
                    <tr>
                      <th className="px-4 py-2">{t("tasks.title")}</th>
                      <th className="px-3 py-2">{t("workload.member")}</th>
                      <th className="px-3 py-2">{t("workload.dateCol")}</th>
                      <th className="px-3 py-2">{t("workload.durationCol")}</th>
                      <th className="px-3 py-2">{t("tasks.manualNote")}</th>
                      <th className="px-3 py-2 text-right">{t("common.actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-default">
                    {filteredEntries.map((entry) => {
                      const canModify =
                        canWrite &&
                        Boolean(entry.endedAt) &&
                        (canManage || (currentUser && entry.userId === currentUser.id));
                      const isEditing = editingEntryId === entry.id;
                      const entryTask = taskById.get(entry.taskId);
                      const parentTask = entryTask?.parentTaskId
                        ? taskById.get(entryTask.parentTaskId)
                        : null;
                      return (
                        <tr key={entry.id} className="hover:bg-bg-secondary/30">
                          <td className="px-4 py-2.5 font-medium">
                            {parentTask ? (
                              <div className="flex flex-col gap-0.5">
                                <button
                                  type="button"
                                  onClick={() => onSelectTask(parentTask.id)}
                                  className="text-left text-[10px] font-semibold text-text-muted hover:text-brand-600 cursor-pointer"
                                >
                                  {parentTask.title}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onSelectTask(entry.taskId)}
                                  className="inline-flex items-center gap-1 pl-2 text-left text-text-primary hover:text-brand-600 cursor-pointer"
                                >
                                  <CornerDownRight className="h-3 w-3 shrink-0 text-brand-500/70" />
                                  <span>{entry.taskTitle}</span>
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onSelectTask(entry.taskId)}
                                className="text-left text-text-primary hover:text-brand-600 cursor-pointer"
                              >
                                {entry.taskTitle}
                              </button>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-text-secondary">{entry.userName}</td>
                          <td className="px-3 py-2.5 text-text-muted">
                            {new Date(entry.startedAt).toLocaleDateString(locale, {
                              day: "2-digit",
                              month: "short",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="px-3 py-2.5 font-mono font-semibold text-brand-600 dark:text-brand-400">
                            {isEditing ? (
                              <div className="flex items-center gap-1">
                                <Input
                                  type="number"
                                  min={0}
                                  max={999}
                                  value={editHours}
                                  onChange={(e) => setEditHours(e.target.value)}
                                  className="h-7 w-14 text-xs"
                                />
                                <span>h</span>
                                <Input
                                  type="number"
                                  min={0}
                                  max={59}
                                  value={editMinutes}
                                  onChange={(e) => setEditMinutes(e.target.value)}
                                  className="h-7 w-14 text-xs"
                                />
                                <span>min</span>
                              </div>
                            ) : entry.endedAt ? (
                              formatDuration(entry.durationSeconds)
                            ) : (
                              t("tasks.timerRunning")
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-text-secondary">
                            {isEditing ? (
                              <Input
                                value={editNote}
                                onChange={(e) => setEditNote(e.target.value)}
                                className="h-7 text-xs"
                              />
                            ) : (
                              entry.note || "—"
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {canModify ? (
                              isEditing ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => updateEntryMut.mutate(entry.id)}
                                    aria-label={t("common.save")}
                                    className="rounded p-1 text-status-success hover:bg-bg-secondary cursor-pointer"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingEntryId(null)}
                                    aria-label={t("common.cancel")}
                                    className="rounded p-1 text-text-muted hover:bg-bg-secondary cursor-pointer"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => startEditEntry(entry)}
                                    aria-label={t("common.edit")}
                                    className="rounded p-1 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      requestDeleteConfirmation({
                                        itemLabel: `${entry.taskTitle} (${formatDuration(entry.durationSeconds)})`,
                                        entityType: t("confirmDelete.types.timeEntry"),
                                        onConfirm: () => deleteEntryMut.mutate(entry.id),
                                      })
                                    }
                                    aria-label={t("common.delete")}
                                    className="rounded p-1 text-text-muted hover:bg-bg-secondary hover:text-status-danger cursor-pointer"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              )
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
