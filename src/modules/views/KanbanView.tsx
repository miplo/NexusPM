import {
  DndContext,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Flag,
  GripVertical,
  ListTree,
  MessageSquare,
  Paperclip,
  Plus,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type { ProjectStatus, TaskPriority, TaskSummary, UserProfile } from "@core/ipc/client";
import { Badge, Button, Input } from "@shared/index";
import { formatDuration, PRIORITY_COLORS } from "./filterUtils";

interface KanbanViewProps {
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  users: UserProfile[];
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
  onQuickCreate: (title: string, statusId: string) => void;
  onMoveTask: (taskId: string, targetStatusId: string, position: number) => void;
  onInlineUpdate?: (
    task: TaskSummary,
    patch: Partial<{
      statusId: string;
      priority: TaskPriority;
      assigneeId: string | null;
      dueDate: string | null;
    }>,
  ) => void;
}

function KanbanCard({
  task,
  subtasks,
  doneStatusIds,
  doneStatusId,
  todoStatusId,
  users,
  canWrite,
  onSelect,
  onSelectSubtask,
  onToggleSubtaskDone,
}: {
  task: TaskSummary;
  subtasks: TaskSummary[];
  doneStatusIds: Set<string>;
  doneStatusId?: string;
  todoStatusId?: string;
  users: UserProfile[];
  canWrite: boolean;
  onSelect: () => void;
  onSelectSubtask: (taskId: string) => void;
  onToggleSubtaskDone?: (subtask: TaskSummary, targetStatusId: string) => void;
}) {
  const { t } = useTranslation();
  const [subtasksExpanded, setSubtasksExpanded] = useState(false);
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id,
    disabled: !canWrite,
    data: { kind: "card", statusId: task.statusId },
  });

  const assignee = users.find((u) => u.id === task.assigneeId);
  const hasSubtasks = subtasks.length > 0;
  const doneSubCount = subtasks.filter((s) => doneStatusIds.has(s.statusId)).length;

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={`rounded-xl border border-border-default bg-bg-elevated p-3 shadow-xs transition-shadow ${
        isDragging ? "z-30 opacity-80 shadow-lg ring-2 ring-brand-500" : "hover:border-brand-500/40"
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={onSelect}
          className="flex-1 text-left text-sm font-medium text-text-primary hover:text-brand-600 cursor-pointer"
        >
          {task.title}
        </button>
        {canWrite ? (
          <button
            type="button"
            {...listeners}
            {...attributes}
            aria-label="Déplacer la tâche"
            className="mt-0.5 text-text-muted hover:text-text-primary cursor-grab active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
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
            {task.dueDate}
          </span>
        ) : null}
      </div>

      {task.tags.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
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

      <div className="mt-3 flex items-center justify-between border-t border-border-default pt-2 text-[11px] text-text-muted">
        <div className="flex items-center gap-2.5">
          {hasSubtasks ? (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setSubtasksExpanded((v) => !v)}
              aria-expanded={subtasksExpanded}
              aria-label={
                subtasksExpanded ? t("tasks.collapseSubtasks") : t("tasks.expandSubtasks")
              }
              title={subtasksExpanded ? t("tasks.collapseSubtasks") : t("tasks.expandSubtasks")}
              className="inline-flex items-center gap-1 rounded bg-bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-text-secondary transition-colors hover:bg-brand-50 hover:text-brand-600 cursor-pointer"
            >
              {subtasksExpanded ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              <ListTree className="h-3 w-3" />
              <span>
                {doneSubCount}/{subtasks.length}
              </span>
            </button>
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
            className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
            style={{ backgroundColor: assignee.avatarColor }}
          >
            {assignee.displayName.slice(0, 2).toUpperCase()}
          </span>
        ) : null}
      </div>

      {hasSubtasks && subtasksExpanded ? (
        <div className="mt-2.5 flex flex-col gap-1 border-t border-border-default pt-2">
          {subtasks.map((sub) => {
            const subDone = doneStatusIds.has(sub.statusId);
            return (
              <div
                key={sub.id}
                className="flex items-center gap-2 rounded-md bg-bg-primary/70 px-2 py-1 text-[11px] hover:bg-bg-secondary/70"
              >
                <input
                  type="checkbox"
                  disabled={!canWrite || !onToggleSubtaskDone}
                  checked={subDone}
                  onPointerDown={(e) => e.stopPropagation()}
                  aria-label={`${t("tasks.toggleSubtaskDone")} ${sub.title}`}
                  onChange={(e) => {
                    const target = e.target.checked ? doneStatusId : todoStatusId;
                    if (target && onToggleSubtaskDone) {
                      onToggleSubtaskDone(sub, target);
                    }
                  }}
                  className="h-3.5 w-3.5 shrink-0 rounded accent-emerald-600 cursor-pointer"
                />
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => onSelectSubtask(sub.id)}
                  className={`min-w-0 flex-1 truncate text-left hover:text-brand-600 cursor-pointer ${
                    subDone ? "line-through text-text-muted" : "text-text-primary"
                  }`}
                >
                  {sub.title}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function KanbanColumn({
  status,
  tasks,
  subtasksByParent,
  doneStatusIds,
  doneStatusId,
  todoStatusId,
  users,
  canWrite,
  onSelectTask,
  onQuickCreate,
  onToggleSubtaskDone,
}: {
  status: ProjectStatus;
  tasks: TaskSummary[];
  subtasksByParent: Map<string, TaskSummary[]>;
  doneStatusIds: Set<string>;
  doneStatusId?: string;
  todoStatusId?: string;
  users: UserProfile[];
  canWrite: boolean;
  onSelectTask: (id: string) => void;
  onQuickCreate: (title: string, statusId: string) => void;
  onToggleSubtaskDone?: (subtask: TaskSummary, targetStatusId: string) => void;
}) {
  const { t } = useTranslation();
  const { setNodeRef, isOver } = useDroppable({
    id: `kanban-col:${status.id}`,
    data: { kind: "column", statusId: status.id },
  });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState("");

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onQuickCreate(title.trim(), status.id);
    setTitle("");
    setAdding(false);
  };

  return (
    <div
      ref={setNodeRef}
      className={`flex w-72 shrink-0 flex-col rounded-xl border p-3 transition-colors ${
        isOver
          ? "border-brand-500 bg-brand-50/40 dark:bg-brand-50/15"
          : "border-border-default bg-bg-secondary/60"
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="h-3 w-3 rounded-full"
            style={{ backgroundColor: status.color }}
          />
          <h3 className="text-xs font-bold uppercase tracking-wider text-text-primary">
            {status.name}
          </h3>
          <Badge variant="neutral">{tasks.length}</Badge>
        </div>
        {canWrite ? (
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            aria-label={`${t("tasks.newTask")} ${status.name}`}
            className="rounded p-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      <SortableContext
        items={tasks.map((tk) => tk.id)}
        strategy={verticalListSortingStrategy}
      >
        <div className="flex flex-1 flex-col gap-2.5">
          {tasks.map((task) => (
            <KanbanCard
              key={task.id}
              task={task}
              subtasks={subtasksByParent.get(task.id) ?? []}
              doneStatusIds={doneStatusIds}
              doneStatusId={doneStatusId}
              todoStatusId={todoStatusId}
              users={users}
              canWrite={canWrite}
              onSelect={() => onSelectTask(task.id)}
              onSelectSubtask={onSelectTask}
              onToggleSubtaskDone={onToggleSubtaskDone}
            />
          ))}
        </div>
      </SortableContext>

      {adding ? (
        <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-2">
          <Input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("tasks.quickAddPlaceholder")}
            className="h-8 text-xs"
          />
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" type="submit">
              {t("common.create")}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function KanbanView({
  tasks,
  allTasks,
  statuses,
  users,
  canWrite,
  onSelectTask,
  onQuickCreate,
  onMoveTask,
  onInlineUpdate,
}: KanbanViewProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
  );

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

  const handleToggleSubtaskDone = onInlineUpdate
    ? (subtask: TaskSummary, targetStatusId: string) =>
        onInlineUpdate(subtask, { statusId: targetStatusId })
    : undefined;

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;
    const taskId = String(active.id);
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;

    const overData = over.data.current as
      | { kind: "card"; statusId: string }
      | { kind: "column"; statusId: string }
      | undefined;

    const overId = String(over.id);
    const targetStatusId =
      overData?.statusId ??
      (overId.startsWith("kanban-col:") ? overId.slice("kanban-col:".length) : null) ??
      tasks.find((t) => t.id === overId)?.statusId;

    if (!targetStatusId) return;

    const targetColTasks = tasks
      .filter((t) => t.statusId === targetStatusId)
      .sort((a, b) => a.position - b.position);

    if (overData?.kind === "card" && overId !== taskId) {
      const targetIndex = targetColTasks.findIndex((t) => t.id === overId);
      if (targetIndex < 0) return;
      if (task.statusId === targetStatusId) {
        const oldIndex = targetColTasks.findIndex((t) => t.id === taskId);
        if (oldIndex === targetIndex) return;
        onMoveTask(taskId, targetStatusId, targetIndex);
      } else {
        onMoveTask(taskId, targetStatusId, targetIndex);
      }
      return;
    }

    // Dépôt sur le fond d'une autre colonne
    if (task.statusId !== targetStatusId) {
      onMoveTask(taskId, targetStatusId, targetColTasks.length);
    }
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={handleDragEnd}>
      <div className="flex gap-4 overflow-x-auto pb-4">
        {statuses.map((st) => (
          <KanbanColumn
            key={st.id}
            status={st}
            tasks={tasks
              .filter((t) => t.statusId === st.id)
              .sort((a, b) => a.position - b.position)}
            subtasksByParent={subtasksByParent}
            doneStatusIds={doneStatusIds}
            doneStatusId={doneStatusId}
            todoStatusId={todoStatusId}
            users={users}
            canWrite={canWrite}
            onSelectTask={onSelectTask}
            onQuickCreate={onQuickCreate}
            onToggleSubtaskDone={handleToggleSubtaskDone}
          />
        ))}
      </div>
    </DndContext>
  );
}
