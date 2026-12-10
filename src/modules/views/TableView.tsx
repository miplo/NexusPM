import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileSpreadsheet,
  Flag,
  FolderOpen,
  Maximize2,
  Pin,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Fragment, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  isTauriRuntime,
  type CustomField,
  type Project,
  type ProjectStatus,
  type TaskPriority,
  type TaskSummary,
  type UserProfile,
} from "@core/ipc/client";
import { exportProjectToExcel } from "@modules/audit-export";
import { Badge, Button, Input, requestDeleteConfirmation } from "@shared/index";
import { formatDuration, PRIORITY_COLORS } from "./filterUtils";

type OptionalColumnKey = "startDate" | "tracked" | "estimated" | "tags" | "milestone";
type SortColumn = "position" | "title" | "assignee" | "status" | "dueDate" | "priority";

const PRIORITY_WEIGHT: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  normal: 2,
  low: 3,
};

interface TableViewProps {
  project?: Project;
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  customFields: CustomField[];
  users: UserProfile[];
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
  onQuickCreate: (title: string, statusId?: string) => void;
  onInlineUpdate: (
    task: TaskSummary,
    patch: Partial<{
      title: string;
      statusId: string;
      priority: TaskPriority;
      assigneeId: string | null;
      startDate: string | null;
      dueDate: string | null;
    }>,
  ) => void;
  onBulkDelete?: (taskIds: string[]) => void | Promise<void>;
}

export function TableView({
  project,
  tasks,
  allTasks,
  statuses,
  customFields,
  users,
  canWrite,
  onSelectTask,
  onQuickCreate,
  onInlineUpdate,
  onBulkDelete,
}: TableViewProps) {
  const { t } = useTranslation();
  const [pinnedNameCol, setPinnedNameCol] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({});
  const [sortBy, setSortBy] = useState<SortColumn>("position");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [visibleOptionalCols, setVisibleOptionalCols] = useState<OptionalColumnKey[]>([]);
  const [visibleCustomFieldIds, setVisibleCustomFieldIds] = useState<string[]>([]);
  const [newRowTitle, setNewRowTitle] = useState("");
  const [addingRow, setAddingRow] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [excelFeedback, setExcelFeedback] = useState<{
    kind: "success" | "error";
    message: string;
    path?: string;
  } | null>(null);

  const subtasksByParent = useMemo(() => {
    const map = new Map<string, TaskSummary[]>();
    for (const tk of allTasks ?? []) {
      if (!tk.parentTaskId) continue;
      const arr = map.get(tk.parentTaskId) ?? [];
      arr.push(tk);
      map.set(tk.parentTaskId, arr);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.position - b.position);
    }
    return map;
  }, [allTasks]);

  const sortedTasks = useMemo(() => {
    const list = [...tasks];
    const mul = sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      switch (sortBy) {
        case "title":
          return a.title.localeCompare(b.title) * mul;
        case "assignee": {
          const na = users.find((u) => u.id === a.assigneeId)?.displayName ?? "zzz";
          const nb = users.find((u) => u.id === b.assigneeId)?.displayName ?? "zzz";
          return na.localeCompare(nb) * mul;
        }
        case "status": {
          const sa = statuses.findIndex((s) => s.id === a.statusId);
          const sb = statuses.findIndex((s) => s.id === b.statusId);
          return (sa - sb) * mul;
        }
        case "dueDate":
          return (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31") * mul;
        case "priority":
          return (PRIORITY_WEIGHT[a.priority] - PRIORITY_WEIGHT[b.priority]) * mul;
        default:
          return (a.position - b.position) * mul;
      }
    });
    return list;
  }, [tasks, sortBy, sortDir, users, statuses]);

  const parentIdsWithSubtasks = useMemo(
    () =>
      sortedTasks
        .filter((tk) => (subtasksByParent.get(tk.id)?.length ?? 0) > 0)
        .map((tk) => tk.id),
    [sortedTasks, subtasksByParent],
  );

  const allSubtasksExpanded =
    parentIdsWithSubtasks.length > 0 &&
    parentIdsWithSubtasks.every((id) => Boolean(expandedParents[id]));

  const handleToggleAllSubtasks = () => {
    if (allSubtasksExpanded) {
      setExpandedParents({});
    } else {
      const next: Record<string, boolean> = {};
      for (const id of parentIdsWithSubtasks) next[id] = true;
      setExpandedParents(next);
    }
  };

  const toggleSort = (col: SortColumn) => {
    if (sortBy === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir("asc");
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === sortedTasks.length && sortedTasks.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(sortedTasks.map((tk) => tk.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleOptionalCol = (col: OptionalColumnKey) => {
    setVisibleOptionalCols((prev) =>
      prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col],
    );
  };

  const toggleCustomFieldCol = (id: string) => {
    setVisibleCustomFieldIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const activeCustomFields = customFields.filter((cf) => visibleCustomFieldIds.includes(cf.id));

  const applyBulkStatus = (statusId: string) => {
    if (!statusId) return;
    for (const id of selectedIds) {
      const tk = (allTasks ?? tasks).find((x) => x.id === id);
      if (tk && tk.statusId !== statusId) {
        onInlineUpdate(tk, { statusId });
      }
    }
    setSelectedIds([]);
  };

  const applyBulkPriority = (priority: TaskPriority) => {
    for (const id of selectedIds) {
      const tk = (allTasks ?? tasks).find((x) => x.id === id);
      if (tk && tk.priority !== priority) {
        onInlineUpdate(tk, { priority });
      }
    }
    setSelectedIds([]);
  };

  const handleBulkDelete = () => {
    if (!onBulkDelete || selectedIds.length === 0) return;
    const idsToDelete = [...selectedIds];
    const pool = allTasks ?? tasks;
    const singleTask =
      idsToDelete.length === 1 ? pool.find((tk) => tk.id === idsToDelete[0]) : null;

    requestDeleteConfirmation({
      itemLabel: singleTask
        ? singleTask.title
        : t("tableView.bulkDeleteLabel", { count: idsToDelete.length }),
      entityType:
        idsToDelete.length === 1
          ? t("confirmDelete.types.task")
          : t("confirmDelete.types.tasksBulk"),
      details: t("confirmDelete.details.task"),
      onConfirm: async () => {
        await onBulkDelete(idsToDelete);
        setSelectedIds((prev) => prev.filter((id) => !idsToDelete.includes(id)));
      },
    });
  };

  const handleQuickAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!newRowTitle.trim()) return;
    onQuickCreate(newRowTitle.trim(), statuses[0]?.id);
    setNewRowTitle("");
    setAddingRow(false);
  };

  const handleExportExcel = async () => {
    if (!project) return;
    setExportingExcel(true);
    setExcelFeedback(null);
    try {
      // Inclut uniquement les tâches filtrées (dans l'ordre trié de la vue Tableur) + leurs sous-tâches juste en dessous
      const visibleParentIds = new Set(sortedTasks.map((tk) => tk.id));
      const pool: TaskSummary[] = [
        ...sortedTasks,
        ...(allTasks ?? []).filter(
          (tk) => tk.parentTaskId && visibleParentIds.has(tk.parentTaskId),
        ),
      ];
      const savedPath = await exportProjectToExcel(
        project,
        pool,
        statuses,
        customFields,
        users,
        sortedTasks.map((tk) => tk.id),
      );
      setExcelFeedback({
        kind: "success",
        message: t("export.exportSuccess", { path: savedPath }),
        path: savedPath,
      });
    } catch (err) {
      setExcelFeedback({
        kind: "error",
        message: extractErrorMessage(err),
      });
    } finally {
      setExportingExcel(false);
    }
  };

  const renderSortIcon = (col: SortColumn) => {
    if (sortBy !== col) return null;
    return sortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-brand-500" />
    ) : (
      <ArrowDown className="h-3 w-3 text-brand-500" />
    );
  };

  const renderTaskRow = (task: TaskSummary, rowIndexLabel: string, isSubtask: boolean) => {
    const statusObj = statuses.find((s) => s.id === task.statusId);
    const stColor = statusObj?.color ?? "#6366F1";
    const assignee = users.find((u) => u.id === task.assigneeId);
    const subs = isSubtask ? [] : (subtasksByParent.get(task.id) ?? []);
    const isExpanded = Boolean(expandedParents[task.id]);
    const isSelected = selectedIds.includes(task.id);

    return (
      <tr
        key={task.id}
        className={`group border-b border-border-default transition-colors hover:bg-bg-secondary/45 ${
          isSelected ? "bg-brand-50/40 dark:bg-brand-50/20" : isSubtask ? "bg-bg-primary/50" : ""
        }`}
      >
        {/* Numéro de ligne & case à cocher */}
        <td className="w-14 border-r border-border-default px-2.5 py-2 text-center font-mono text-[11px] text-text-muted">
          <div className="flex items-center justify-center gap-1.5">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => toggleSelectOne(task.id)}
              aria-label={task.title}
              className="h-3.5 w-3.5 rounded accent-brand-600 cursor-pointer"
            />
            <span>{rowIndexLabel}</span>
          </div>
        </td>

        {/* Colonne Nom (épinglable) */}
        <td
          className={`min-w-64 max-w-sm border-r border-border-default px-3 py-2 ${
            pinnedNameCol
              ? "sticky left-0 z-10 bg-bg-elevated group-hover:bg-bg-secondary/95"
              : ""
          }`}
        >
          <div className={`flex items-center justify-between gap-2 ${isSubtask ? "pl-6" : ""}`}>
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              {!isSubtask && subs.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setExpandedParents((prev) => ({ ...prev, [task.id]: !prev[task.id] }))
                  }
                  aria-label={isExpanded ? t("tasks.collapseSubtasks") : t("tasks.expandSubtasks")}
                  className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3 w-3" />
                  ) : (
                    <ChevronRight className="h-3 w-3" />
                  )}
                </button>
              ) : isSubtask ? (
                <span className="text-[11px] text-text-muted">↳</span>
              ) : (
                <span className="inline-block w-4 shrink-0" />
              )}
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full border-2"
                style={{
                  borderColor: stColor,
                  backgroundColor: statusObj?.category === "done" ? stColor : "transparent",
                }}
              />
              <button
                type="button"
                onClick={() => onSelectTask(task.id)}
                className="min-w-0 flex-1 truncate text-left text-xs font-medium text-text-primary hover:text-brand-600 cursor-pointer"
                title={task.title}
              >
                {task.title}
              </button>
              {!isSubtask && subs.length > 0 ? (
                <span className="shrink-0 rounded bg-bg-secondary px-1 py-0.5 font-mono text-[10px] text-text-muted">
                  {subs.length}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onSelectTask(task.id)}
              aria-label={t("mindmap.openDetail")}
              title={t("mindmap.openDetail")}
              className="shrink-0 rounded p-1 text-text-muted opacity-0 transition-opacity hover:bg-bg-secondary hover:text-text-primary group-hover:opacity-100 cursor-pointer"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>
        </td>

        {/* Colonne Assigné */}
        <td className="min-w-44 border-r border-border-default px-3 py-1.5">
          <div className="flex items-center gap-2">
            {assignee ? (
              <span
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                style={{ backgroundColor: assignee.avatarColor }}
              >
                {assignee.displayName.slice(0, 2).toUpperCase()}
              </span>
            ) : (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-dashed border-border-strong text-[10px] text-text-muted">
                —
              </span>
            )}
            <select
              disabled={!canWrite}
              aria-label={t("tasks.assignee")}
              value={task.assigneeId ?? ""}
              onChange={(e) => onInlineUpdate(task, { assigneeId: e.target.value || null })}
              className="h-7 min-w-0 flex-1 rounded bg-transparent text-xs text-text-primary focus:bg-bg-primary focus:outline-none cursor-pointer disabled:cursor-default"
            >
              <option value="">{t("tasks.unassigned")}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
            </select>
          </div>
        </td>

        {/* Colonne Statut (badge coloré style tableur ClickUp) */}
        <td className="min-w-36 border-r border-border-default px-3 py-1.5">
          <div className="relative inline-flex items-center">
            <span
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-white shadow-2xs"
              style={{ backgroundColor: stColor }}
            >
              <span className="h-2 w-2 rounded-full border border-white/80" />
              {statusObj?.name ?? "—"}
            </span>
            {canWrite ? (
              <select
                aria-label={t("tasks.status")}
                value={task.statusId}
                onChange={(e) => onInlineUpdate(task, { statusId: e.target.value })}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              >
                {statuses.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
        </td>

        {/* Colonne Date d'échéance */}
        <td className="min-w-36 border-r border-border-default px-3 py-1.5">
          <input
            type="date"
            disabled={!canWrite}
            aria-label={t("tasks.dueDate")}
            value={task.dueDate ?? ""}
            onChange={(e) => onInlineUpdate(task, { dueDate: e.target.value || null })}
            className="h-7 w-full rounded bg-transparent px-1 font-mono text-xs text-text-secondary focus:bg-bg-primary focus:outline-none"
          />
        </td>

        {/* Colonne Priorité (drapeau coloré + libellé) */}
        <td className="min-w-32 border-r border-border-default px-3 py-1.5">
          <div className="relative inline-flex items-center gap-1.5 text-xs font-medium">
            <Flag
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: PRIORITY_COLORS[task.priority], fill: PRIORITY_COLORS[task.priority] }}
            />
            <span className="text-text-primary">{t(`tasks.priorities.${task.priority}`)}</span>
            {canWrite ? (
              <select
                aria-label={t("tasks.priority")}
                value={task.priority}
                onChange={(e) =>
                  onInlineUpdate(task, { priority: e.target.value as TaskPriority })
                }
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              >
                <option value="urgent">{t("tasks.priorities.urgent")}</option>
                <option value="high">{t("tasks.priorities.high")}</option>
                <option value="normal">{t("tasks.priorities.normal")}</option>
                <option value="low">{t("tasks.priorities.low")}</option>
              </select>
            ) : null}
          </div>
        </td>

        {/* Colonnes optionnelles activées via "+" */}
        {visibleOptionalCols.includes("startDate") ? (
          <td className="min-w-36 border-r border-border-default px-3 py-1.5">
            <input
              type="date"
              disabled={!canWrite}
              value={task.startDate ?? ""}
              onChange={(e) => onInlineUpdate(task, { startDate: e.target.value || null })}
              className="h-7 w-full rounded bg-transparent px-1 font-mono text-xs text-text-secondary focus:bg-bg-primary focus:outline-none"
            />
          </td>
        ) : null}
        {visibleOptionalCols.includes("tracked") ? (
          <td className="min-w-28 border-r border-border-default px-3 py-1.5 font-mono text-xs text-text-secondary">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3 text-text-muted" />
              {formatDuration(task.trackedSeconds)}
            </span>
          </td>
        ) : null}
        {visibleOptionalCols.includes("estimated") ? (
          <td className="min-w-28 border-r border-border-default px-3 py-1.5 font-mono text-xs text-text-secondary">
            {task.estimatedMinutes ? `${task.estimatedMinutes} min` : "—"}
          </td>
        ) : null}
        {visibleOptionalCols.includes("tags") ? (
          <td className="min-w-36 border-r border-border-default px-3 py-1.5">
            <div className="flex flex-wrap gap-1">
              {task.tags.length === 0
                ? "—"
                : task.tags.map((tg) => (
                    <span
                      key={tg.id}
                      className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 dark:text-brand-500"
                    >
                      #{tg.name}
                    </span>
                  ))}
            </div>
          </td>
        ) : null}
        {visibleOptionalCols.includes("milestone") ? (
          <td className="min-w-24 border-r border-border-default px-3 py-1.5 text-center text-xs">
            {task.isMilestone ? (
              <Badge variant="brand" className="text-[10px]">
                <Flag className="h-2.5 w-2.5" />
                {t("tasks.milestone")}
              </Badge>
            ) : (
              "—"
            )}
          </td>
        ) : null}

        {/* Colonnes champs personnalisés activées via "+" */}
        {activeCustomFields.map((cf) => {
          const val = task.customFieldValues[cf.id];
          return (
            <td
              key={cf.id}
              className="min-w-32 border-r border-border-default px-3 py-1.5 text-xs text-text-secondary"
            >
              {val === true
                ? "✓"
                : val === false || val === undefined || val === null || val === ""
                  ? "—"
                  : String(val)}
            </td>
          );
        })}

        <td className="w-10" />
      </tr>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Barre d'actions groupées quand des lignes sont sélectionnées */}
      {selectedIds.length > 0 && canWrite ? (
        <div
          data-table-bulk-bar="true"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-500/40 bg-brand-50/60 px-4 py-2 text-xs dark:bg-brand-50/20"
        >
          <div className="flex items-center gap-2 font-semibold text-text-primary">
            <Badge variant="brand">{selectedIds.length}</Badge>
            <span>{t("tableView.selectedCount", { count: selectedIds.length })}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t("tableView.bulkStatus")}
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) applyBulkStatus(e.target.value);
                e.target.value = "";
              }}
              className="h-7 rounded-md border border-border-default bg-bg-elevated px-2 text-xs"
            >
              <option value="">{t("tableView.bulkStatus")}</option>
              {statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t("tableView.bulkPriority")}
              defaultValue=""
              onChange={(e) => {
                if (e.target.value) applyBulkPriority(e.target.value as TaskPriority);
                e.target.value = "";
              }}
              className="h-7 rounded-md border border-border-default bg-bg-elevated px-2 text-xs"
            >
              <option value="">{t("tableView.bulkPriority")}</option>
              <option value="urgent">{t("tasks.priorities.urgent")}</option>
              <option value="high">{t("tasks.priorities.high")}</option>
              <option value="normal">{t("tasks.priorities.normal")}</option>
              <option value="low">{t("tasks.priorities.low")}</option>
            </select>
            {onBulkDelete ? (
              <Button
                size="sm"
                variant="danger"
                onClick={handleBulkDelete}
                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
              >
                {t("tableView.bulkDelete")}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedIds([])}
              leftIcon={<X className="h-3.5 w-3.5" />}
            >
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Grille Tableur */}
      <div className="relative overflow-hidden rounded-xl border border-border-default bg-bg-elevated">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-border-default bg-bg-secondary/75 text-[11px] font-semibold text-text-muted">
              <tr>
                <th className="w-14 border-r border-border-default px-2.5 py-2.5 text-center">
                  <input
                    type="checkbox"
                    checked={sortedTasks.length > 0 && selectedIds.length === sortedTasks.length}
                    onChange={toggleSelectAll}
                    aria-label={t("tableView.selectAll")}
                    className="h-3.5 w-3.5 rounded accent-brand-600 cursor-pointer"
                  />
                </th>
                <th
                  className={`min-w-64 border-r border-border-default px-3 py-2.5 ${
                    pinnedNameCol ? "sticky left-0 z-20 bg-bg-secondary" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {parentIdsWithSubtasks.length > 0 ? (
                        <button
                          type="button"
                          onClick={handleToggleAllSubtasks}
                          aria-label={
                            allSubtasksExpanded ? t("gantt.collapseAll") : t("gantt.expandAll")
                          }
                          title={
                            allSubtasksExpanded ? t("gantt.collapseAll") : t("gantt.expandAll")
                          }
                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted transition-colors hover:bg-bg-elevated hover:text-text-primary cursor-pointer"
                        >
                          {allSubtasksExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => toggleSort("title")}
                        className="inline-flex items-center gap-1 hover:text-text-primary cursor-pointer"
                      >
                        <span>{t("common.name")}</span>
                        {renderSortIcon("title")}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPinnedNameCol((v) => !v)}
                      title={pinnedNameCol ? t("tableView.unpinColumn") : t("tableView.pinColumn")}
                      className={`rounded p-0.5 transition-colors cursor-pointer ${
                        pinnedNameCol
                          ? "text-brand-600 dark:text-brand-400"
                          : "text-text-muted hover:text-text-primary"
                      }`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </th>
                <th className="min-w-44 border-r border-border-default px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("assignee")}
                    className="inline-flex items-center gap-1 hover:text-text-primary cursor-pointer"
                  >
                    <span>{t("tasks.assignee")}</span>
                    {renderSortIcon("assignee")}
                  </button>
                </th>
                <th className="min-w-36 border-r border-border-default px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("status")}
                    className="inline-flex items-center gap-1 hover:text-text-primary cursor-pointer"
                  >
                    <span>{t("tasks.status")}</span>
                    {renderSortIcon("status")}
                  </button>
                </th>
                <th className="min-w-36 border-r border-border-default px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("dueDate")}
                    className="inline-flex items-center gap-1 hover:text-text-primary cursor-pointer"
                  >
                    <span>{t("tasks.dueDate")}</span>
                    {renderSortIcon("dueDate")}
                  </button>
                </th>
                <th className="min-w-32 border-r border-border-default px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort("priority")}
                    className="inline-flex items-center gap-1 hover:text-text-primary cursor-pointer"
                  >
                    <span>{t("tasks.priority")}</span>
                    {renderSortIcon("priority")}
                  </button>
                </th>
                {visibleOptionalCols.includes("startDate") ? (
                  <th className="min-w-36 border-r border-border-default px-3 py-2.5">
                    {t("tasks.startDate")}
                  </th>
                ) : null}
                {visibleOptionalCols.includes("tracked") ? (
                  <th className="min-w-28 border-r border-border-default px-3 py-2.5">
                    {t("tasks.timeTracking")}
                  </th>
                ) : null}
                {visibleOptionalCols.includes("estimated") ? (
                  <th className="min-w-28 border-r border-border-default px-3 py-2.5">
                    {t("tasks.estimatedMinutes")}
                  </th>
                ) : null}
                {visibleOptionalCols.includes("tags") ? (
                  <th className="min-w-36 border-r border-border-default px-3 py-2.5">
                    {t("tasks.tags")}
                  </th>
                ) : null}
                {visibleOptionalCols.includes("milestone") ? (
                  <th className="min-w-24 border-r border-border-default px-3 py-2.5 text-center">
                    {t("tasks.milestone")}
                  </th>
                ) : null}
                {activeCustomFields.map((cf) => (
                  <th key={cf.id} className="min-w-32 border-r border-border-default px-3 py-2.5">
                    {cf.name}
                  </th>
                ))}
                <th className="relative w-10 px-2 py-2 text-center">
                  <button
                    type="button"
                    onClick={() => setColumnMenuOpen((v) => !v)}
                    aria-label={t("tableView.toggleColumns")}
                    title={t("tableView.toggleColumns")}
                    className="inline-flex h-6 w-6 items-center justify-center rounded-md text-text-muted transition-colors hover:bg-bg-elevated hover:text-text-primary cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </th>
              </tr>
            </thead>

            <tbody>
              {sortedTasks.length === 0 ? (
                <tr>
                  <td
                    colSpan={7 + visibleOptionalCols.length + activeCustomFields.length}
                    className="px-4 py-8 text-center text-xs text-text-muted"
                  >
                    {t("tasks.noTasks")}
                  </td>
                </tr>
              ) : (
                sortedTasks.map((task, idx) => {
                  const subs = subtasksByParent.get(task.id) ?? [];
                  const isExpanded = Boolean(expandedParents[task.id]);
                  return (
                    <Fragment key={task.id}>
                      {renderTaskRow(task, String(idx + 1), false)}
                      {isExpanded
                        ? subs.map((sub, sIdx) =>
                            renderTaskRow(sub, `${idx + 1}.${sIdx + 1}`, true),
                          )
                        : null}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Menu déroulant des colonnes supplémentaires ("+") */}
        {columnMenuOpen ? (
          <div className="absolute right-3 top-10 z-30 w-60 rounded-xl border border-border-default bg-bg-elevated p-3 shadow-xl">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                {t("tableView.toggleColumns")}
              </span>
              <button
                type="button"
                onClick={() => setColumnMenuOpen(false)}
                className="rounded p-0.5 text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5 text-xs">
              {(
                [
                  ["startDate", "tasks.startDate"],
                  ["tracked", "tasks.timeTracking"],
                  ["estimated", "tasks.estimatedMinutes"],
                  ["tags", "tasks.tags"],
                  ["milestone", "tasks.milestone"],
                ] as [OptionalColumnKey, string][]
              ).map(([key, labelKey]) => (
                <label
                  key={key}
                  className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-bg-secondary cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={visibleOptionalCols.includes(key)}
                    onChange={() => toggleOptionalCol(key)}
                    className="h-3.5 w-3.5 rounded accent-brand-600"
                  />
                  <span>{t(labelKey)}</span>
                </label>
              ))}
              {customFields.length > 0 ? (
                <>
                  <div className="my-1 border-t border-border-default" />
                  <span className="text-[10px] font-semibold uppercase text-text-muted">
                    {t("tasks.customFields")}
                  </span>
                  {customFields.map((cf) => (
                    <label
                      key={cf.id}
                      className="flex items-center gap-2 rounded px-1.5 py-1 hover:bg-bg-secondary cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={visibleCustomFieldIds.includes(cf.id)}
                        onChange={() => toggleCustomFieldCol(cf.id)}
                        className="h-3.5 w-3.5 rounded accent-brand-600"
                      />
                      <span className="truncate">{cf.name}</span>
                    </label>
                  ))}
                </>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Pied de tableur : ajout rapide d'une ligne "+" et export Excel (.xlsx) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-default bg-bg-secondary/35 px-3 py-2">
          <div>
            {canWrite ? (
              addingRow ? (
                <form onSubmit={handleQuickAdd} className="flex items-center gap-2">
                  <Input
                    autoFocus
                    value={newRowTitle}
                    onChange={(e) => setNewRowTitle(e.target.value)}
                    placeholder={t("tasks.quickAddPlaceholder")}
                    className="h-8 max-w-md text-xs"
                  />
                  <Button size="sm" type="submit">
                    {t("common.create")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAddingRow(false)}>
                    {t("common.cancel")}
                  </Button>
                </form>
              ) : (
                <button
                  type="button"
                  onClick={() => setAddingRow(true)}
                  className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-text-muted transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {t("tableView.addRow")}
                </button>
              )
            ) : null}
          </div>

          {project ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={exportingExcel}
              onClick={() => void handleExportExcel()}
              leftIcon={<FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />}
            >
              {t("export.exportExcel")}
            </Button>
          ) : null}
        </div>
      </div>

      {excelFeedback ? (
        <div
          role={excelFeedback.kind === "error" ? "alert" : "status"}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            excelFeedback.kind === "error"
              ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {excelFeedback.kind === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span className="break-all">{excelFeedback.message}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {excelFeedback.path && isTauriRuntime() ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void ipcClient.revealExportedFile(excelFeedback.path!)}
                leftIcon={<FolderOpen className="h-3.5 w-3.5" />}
              >
                {t("export.revealFile")}
              </Button>
            ) : null}
            <button
              type="button"
              onClick={() => setExcelFeedback(null)}
              aria-label={t("common.close")}
              className="rounded p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
