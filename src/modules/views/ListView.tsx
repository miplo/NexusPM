import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Flag,
  ListTree,
  MessageSquare,
  Paperclip,
  Plus,
} from "lucide-react";
import { Fragment, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type {
  CustomField,
  ProjectStatus,
  TaskPriority,
  TaskSummary,
  UserProfile,
} from "@core/ipc/client";
import { Badge, Button, Input } from "@shared/index";
import {
  formatDuration,
  PRIORITY_COLORS,
  type TaskFilterState,
} from "./filterUtils";

interface ListViewProps {
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  customFields: CustomField[];
  users: UserProfile[];
  filters: TaskFilterState;
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
  onQuickCreate: (title: string, statusId?: string) => void;
  onInlineUpdate: (
    task: TaskSummary,
    patch: Partial<{
      statusId: string;
      priority: TaskPriority;
      assigneeId: string | null;
      dueDate: string | null;
    }>,
  ) => void;
  frozenTopContent?: ReactNode;
}

export function ListView({
  tasks,
  allTasks,
  statuses,
  customFields,
  users,
  filters,
  canWrite,
  onSelectTask,
  onQuickCreate,
  onInlineUpdate,
  frozenTopContent,
}: ListViewProps) {
  const { t } = useTranslation();
  const [quickTitle, setQuickTitle] = useState("");
  const [quickStatusId, setQuickStatusId] = useState(statuses[0]?.id ?? "");
  const [expandedParents, setExpandedParents] = useState<Record<string, boolean>>({});
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const visibleCustomFields = customFields.slice(0, 3);
  const doneStatusIds = useMemo(
    () => new Set(statuses.filter((s) => s.category === "done").map((s) => s.id)),
    [statuses],
  );
  const doneStatusId = statuses.find((s) => s.category === "done")?.id ?? statuses[statuses.length - 1]?.id;
  const todoStatusId = statuses.find((s) => s.category === "todo")?.id ?? statuses[0]?.id;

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

  const toggleExpand = (taskId: string) => {
    setExpandedParents((prev) => ({ ...prev, [taskId]: !prev[taskId] }));
  };

  const toggleGroup = (groupKey: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const groups: { key: string; label: string; color: string; statusId?: string; items: TaskSummary[] }[] =
    filters.groupBy === "status"
      ? statuses.map((st) => ({
          key: st.id,
          label: st.name,
          color: st.color,
          statusId: st.id,
          items: tasks.filter((x) => x.statusId === st.id),
        }))
      : filters.groupBy === "priority"
        ? (["urgent", "high", "normal", "low"] as TaskPriority[]).map((p) => ({
            key: p,
            label: t(`tasks.priorities.${p}`),
            color: PRIORITY_COLORS[p],
            items: tasks.filter((x) => x.priority === p),
          }))
        : [
            {
              key: "all",
              label: t("workspace.nav.rootProjects"),
              color: "#6366F1",
              items: tasks,
            },
          ];

  const handleAdd = (e: FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    onQuickCreate(quickTitle.trim(), quickStatusId || statuses[0]?.id);
    setQuickTitle("");
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        data-list-frozen-top="true"
        className="sticky top-0 z-20 -mx-6 flex flex-col gap-3 border-b border-border-default bg-bg-primary/95 px-6 pt-5 pb-3 shadow-xs backdrop-blur-sm"
      >
        {frozenTopContent}
        {canWrite ? (
          <form
            onSubmit={handleAdd}
            data-list-frozen-quick-add="true"
            className="flex flex-wrap items-center gap-2 rounded-xl border border-border-default bg-bg-elevated p-3 shadow-xs"
          >
            <Input
              id="list-quick-add-task"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={t("tasks.quickAddPlaceholder")}
              className="h-9 flex-1 min-w-[220px]"
            />
            <select
              aria-label={t("tasks.status")}
              value={quickStatusId || statuses[0]?.id || ""}
              onChange={(e) => setQuickStatusId(e.target.value)}
              className="h-9 rounded-lg border border-border-default bg-bg-primary px-2.5 text-xs"
            >
              {statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Button type="submit" size="md" leftIcon={<Plus className="h-4 w-4" />}>
              {t("tasks.newTask")}
            </Button>
          </form>
        ) : null}
      </div>

      <div data-list-scroll-body="true" className="flex flex-col gap-4 pb-6">
      {groups.map((group) => {
        const isGroupCollapsed = Boolean(collapsedGroups[group.key]);
        return (
        <div
          key={group.key}
          className="shrink-0 overflow-hidden rounded-xl border border-border-default bg-bg-elevated"
        >
          <div
            className={`flex items-center justify-between bg-bg-secondary/60 px-4 py-2.5 ${
              isGroupCollapsed ? "" : "border-b border-border-default"
            }`}
          >
            <button
              type="button"
              onClick={() => toggleGroup(group.key)}
              aria-expanded={!isGroupCollapsed}
              aria-label={
                isGroupCollapsed
                  ? `${t("list.expandGroup")} ${group.label}`
                  : `${t("list.collapseGroup")} ${group.label}`
              }
              title={isGroupCollapsed ? t("list.expandGroup") : t("list.collapseGroup")}
              className="flex items-center gap-2 text-left transition-colors hover:text-brand-600 cursor-pointer"
            >
              <span className="inline-flex h-5 w-5 items-center justify-center rounded text-text-muted hover:bg-bg-elevated hover:text-text-primary">
                {isGroupCollapsed ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </span>
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: group.color }}
              />
              <span className="text-xs font-bold uppercase tracking-wider text-text-primary">
                {group.label}
              </span>
              <Badge variant="neutral">{group.items.length}</Badge>
            </button>
          </div>

          {isGroupCollapsed ? null : group.items.length === 0 ? (
            <div className="px-4 py-3 text-xs text-text-muted">{t("common.empty")}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border-default text-[11px] uppercase text-text-muted">
                  <tr>
                    <th className="px-4 py-2">{t("tasks.title")}</th>
                    <th className="px-3 py-2">{t("tasks.status")}</th>
                    <th className="px-3 py-2">{t("tasks.priority")}</th>
                    <th className="px-3 py-2">{t("tasks.assignee")}</th>
                    <th className="px-3 py-2">{t("tasks.dueDate")}</th>
                    <th className="px-3 py-2">{t("tasks.timeTracking")}</th>
                    {visibleCustomFields.map((cf) => (
                      <th key={cf.id} className="px-3 py-2">
                        {cf.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {group.items.map((task) => {
                    const subtasks = subtasksByParent.get(task.id) ?? [];
                    const hasSubtasks = subtasks.length > 0;
                    const isExpanded = Boolean(expandedParents[task.id]);
                    const doneSubCount = subtasks.filter((s) => doneStatusIds.has(s.statusId)).length;

                    return (
                      <Fragment key={task.id}>
                        <tr className="hover:bg-bg-secondary/40">
                          <td className="px-4 py-2.5">
                            <div className="flex items-start gap-1.5">
                              {hasSubtasks ? (
                                <button
                                  type="button"
                                  onClick={() => toggleExpand(task.id)}
                                  aria-label={
                                    isExpanded ? t("tasks.collapseSubtasks") : t("tasks.expandSubtasks")
                                  }
                                  title={
                                    isExpanded ? t("tasks.collapseSubtasks") : t("tasks.expandSubtasks")
                                  }
                                  className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-text-muted transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                                >
                                  {isExpanded ? (
                                    <ChevronDown className="h-3.5 w-3.5" />
                                  ) : (
                                    <ChevronRight className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              ) : (
                                <span className="inline-block w-5 shrink-0" />
                              )}

                              <div className="flex flex-col gap-1">
                                <button
                                  type="button"
                                  onClick={() => onSelectTask(task.id)}
                                  className="flex items-center gap-1.5 text-left text-sm font-medium text-text-primary hover:text-brand-600 cursor-pointer"
                                >
                                  {task.isMilestone ? (
                                    <Flag className="h-3.5 w-3.5 shrink-0 text-brand-600" />
                                  ) : null}
                                  <span>{task.title}</span>
                                </button>
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
                                  {hasSubtasks ? (
                                    <button
                                      type="button"
                                      onClick={() => toggleExpand(task.id)}
                                      className="inline-flex items-center gap-1 rounded bg-bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-text-secondary hover:text-brand-600 cursor-pointer"
                                    >
                                      <ListTree className="h-3 w-3" />
                                      {doneSubCount}/{subtasks.length}
                                    </button>
                                  ) : null}
                                  {task.tags.map((tg) => (
                                    <span
                                      key={tg.id}
                                      className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-medium text-brand-700 dark:text-brand-500"
                                    >
                                      #{tg.name}
                                    </span>
                                  ))}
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
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              disabled={!canWrite}
                              value={task.statusId}
                              onChange={(e) => onInlineUpdate(task, { statusId: e.target.value })}
                              className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                            >
                              {statuses.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              disabled={!canWrite}
                              value={task.priority}
                              onChange={(e) =>
                                onInlineUpdate(task, { priority: e.target.value as TaskPriority })
                              }
                              className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                              style={{ color: PRIORITY_COLORS[task.priority] }}
                            >
                              <option value="urgent">{t("tasks.priorities.urgent")}</option>
                              <option value="high">{t("tasks.priorities.high")}</option>
                              <option value="normal">{t("tasks.priorities.normal")}</option>
                              <option value="low">{t("tasks.priorities.low")}</option>
                            </select>
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              disabled={!canWrite}
                              value={task.assigneeId ?? ""}
                              onChange={(e) =>
                                onInlineUpdate(task, { assigneeId: e.target.value || null })
                              }
                              className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                            >
                              <option value="">{t("tasks.unassigned")}</option>
                              {users.map((u) => (
                                <option key={u.id} value={u.id}>
                                  {u.displayName}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2.5">
                            <input
                              type="date"
                              disabled={!canWrite}
                              value={task.dueDate ?? ""}
                              onChange={(e) =>
                                onInlineUpdate(task, { dueDate: e.target.value || null })
                              }
                              className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-text-secondary">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Clock className="h-3 w-3" />
                              {formatDuration(task.trackedSeconds)}
                            </span>
                          </td>
                          {visibleCustomFields.map((cf) => {
                            const val = task.customFieldValues[cf.id];
                            return (
                              <td key={cf.id} className="px-3 py-2.5 text-text-secondary">
                                {val === true
                                  ? "✓"
                                  : val === false || val === undefined || val === null
                                    ? "—"
                                    : String(val)}
                              </td>
                            );
                          })}
                        </tr>

                        {/* Lignes de sous-tâches dépliées */}
                        {hasSubtasks && isExpanded
                          ? subtasks.map((sub) => {
                              const subDone = doneStatusIds.has(sub.statusId);
                              return (
                                <tr
                                  key={sub.id}
                                  className="bg-bg-primary/50 hover:bg-bg-secondary/40"
                                >
                                  <td className="py-2 pl-10 pr-4">
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="checkbox"
                                        disabled={!canWrite}
                                        checked={subDone}
                                        aria-label={`${t("tasks.toggleSubtaskDone")} ${sub.title}`}
                                        onChange={(e) => {
                                          const targetStatus = e.target.checked
                                            ? doneStatusId
                                            : todoStatusId;
                                          if (targetStatus) {
                                            onInlineUpdate(sub, { statusId: targetStatus });
                                          }
                                        }}
                                        className="h-3.5 w-3.5 shrink-0 rounded accent-emerald-600 cursor-pointer"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => onSelectTask(sub.id)}
                                        className={`truncate text-left text-xs font-medium hover:text-brand-600 cursor-pointer ${
                                          subDone
                                            ? "line-through text-text-muted"
                                            : "text-text-primary"
                                        }`}
                                      >
                                        {sub.title}
                                      </button>
                                    </div>
                                  </td>
                                  <td className="px-3 py-2">
                                    <select
                                      disabled={!canWrite}
                                      value={sub.statusId}
                                      onChange={(e) =>
                                        onInlineUpdate(sub, { statusId: e.target.value })
                                      }
                                      className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                                    >
                                      {statuses.map((s) => (
                                        <option key={s.id} value={s.id}>
                                          {s.name}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-3 py-2">
                                    <select
                                      disabled={!canWrite}
                                      value={sub.priority}
                                      onChange={(e) =>
                                        onInlineUpdate(sub, {
                                          priority: e.target.value as TaskPriority,
                                        })
                                      }
                                      className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                                      style={{ color: PRIORITY_COLORS[sub.priority] }}
                                    >
                                      <option value="urgent">{t("tasks.priorities.urgent")}</option>
                                      <option value="high">{t("tasks.priorities.high")}</option>
                                      <option value="normal">{t("tasks.priorities.normal")}</option>
                                      <option value="low">{t("tasks.priorities.low")}</option>
                                    </select>
                                  </td>
                                  <td className="px-3 py-2">
                                    <select
                                      disabled={!canWrite}
                                      value={sub.assigneeId ?? ""}
                                      onChange={(e) =>
                                        onInlineUpdate(sub, {
                                          assigneeId: e.target.value || null,
                                        })
                                      }
                                      className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                                    >
                                      <option value="">{t("tasks.unassigned")}</option>
                                      {users.map((u) => (
                                        <option key={u.id} value={u.id}>
                                          {u.displayName}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-3 py-2">
                                    <input
                                      type="date"
                                      disabled={!canWrite}
                                      value={sub.dueDate ?? ""}
                                      onChange={(e) =>
                                        onInlineUpdate(sub, { dueDate: e.target.value || null })
                                      }
                                      className="h-7 rounded border border-border-default bg-bg-primary px-2 text-xs"
                                    />
                                  </td>
                                  <td className="px-3 py-2 text-text-secondary">
                                    <span className="inline-flex items-center gap-1 font-mono">
                                      <Clock className="h-3 w-3" />
                                      {formatDuration(sub.trackedSeconds)}
                                    </span>
                                  </td>
                                  {visibleCustomFields.map((cf) => {
                                    const val = sub.customFieldValues[cf.id];
                                    return (
                                      <td key={cf.id} className="px-3 py-2 text-text-secondary">
                                        {val === true
                                          ? "✓"
                                          : val === false || val === undefined || val === null
                                            ? "—"
                                            : String(val)}
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })
                          : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
        );
      })}
      </div>
    </div>
  );
}
