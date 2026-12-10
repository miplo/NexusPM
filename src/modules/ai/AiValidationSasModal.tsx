import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  AlertCircle,
  Briefcase,
  Check,
  CheckSquare,
  Flag,
  GripVertical,
  Link2,
  ListTree,
  Loader2,
  Pencil,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import type {
  AiActionPlan,
  AiPriority,
  AiProposedAction,
  UserProfile,
} from "@core/ipc/client";
import { Badge, Button, Modal } from "@shared/index";

const AI_PRIORITY_OPTIONS: AiPriority[] = ["Low", "Medium", "High", "Critical"];

const AI_PRIORITY_COLORS: Record<AiPriority, string> = {
  Low: "#64748B",
  Medium: "#3B82F6",
  High: "#F59E0B",
  Critical: "#EF4444",
};

interface AiValidationSasModalProps {
  open: boolean;
  plan: AiActionPlan | null;
  users: UserProfile[];
  applying: boolean;
  refining: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onApply: (filteredPlan: AiActionPlan) => void;
  onRefine: (currentPlan: AiActionPlan, instruction: string) => void;
}

function getActionTitle(action: AiProposedAction): string {
  switch (action.type) {
    case "CreateProject":
      return action.name;
    case "CreateMilestone":
    case "CreateTask":
    case "CreateSubtask":
      return action.title;
    case "UpdateTask":
      return action.changes.title ?? `Mise à jour (${action.taskId.slice(0, 8)})`;
  }
}

function reindexActions(list: AiProposedAction[]): AiProposedAction[] {
  return list.map((action, idx) => ({ ...action, order: idx }));
}

interface SortableSubtaskRowProps {
  sub: Extract<AiProposedAction, { type: "CreateSubtask" }>;
  checked: boolean;
  parentDisabled: boolean;
  users: UserProfile[];
  onToggle: (tempId: string) => void;
  onPatch: (tempId: string, updater: (a: AiProposedAction) => AiProposedAction) => void;
}

function SortableSubtaskRow({
  sub,
  checked,
  parentDisabled,
  users,
  onToggle,
  onPatch,
}: SortableSubtaskRowProps) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: sub.tempId,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const effectiveChecked = checked && !parentDisabled;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
        isDragging
          ? "z-20 border-brand-500 bg-brand-50/70 shadow-md dark:bg-brand-50/25"
          : effectiveChecked
            ? "border-border-default bg-bg-primary/90"
            : "border-border-default/60 bg-bg-secondary/40 opacity-55"
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={t("ai.sas.dragHandle")}
        title={t("ai.sas.dragHandle")}
        className="inline-flex h-6 w-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>

      <input
        type="checkbox"
        checked={effectiveChecked}
        disabled={parentDisabled}
        onChange={() => onToggle(sub.tempId)}
        aria-label={sub.title}
        className="h-3.5 w-3.5 shrink-0 rounded accent-brand-600 cursor-pointer disabled:cursor-not-allowed"
      />

      <span className="shrink-0 text-text-muted">↳</span>

      <Badge variant="neutral" className="shrink-0 text-[10px]">
        {t("ai.sas.types.subtask")}
      </Badge>

      <input
        type="text"
        value={sub.title}
        disabled={!effectiveChecked}
        aria-label={t("ai.sas.editTitle")}
        onChange={(e) =>
          onPatch(sub.tempId, (a) =>
            a.type === "CreateSubtask" ? { ...a, title: e.target.value } : a,
          )
        }
        className="h-7 min-w-44 flex-1 rounded border border-transparent bg-transparent px-1.5 text-xs font-medium text-text-primary hover:border-border-default focus:border-brand-500 focus:bg-bg-elevated focus:outline-none"
      />

      <select
        aria-label={t("tasks.assignee")}
        disabled={!effectiveChecked}
        value={sub.assigneeId ?? ""}
        onChange={(e) =>
          onPatch(sub.tempId, (a) =>
            a.type === "CreateSubtask"
              ? { ...a, assigneeId: e.target.value || null }
              : a,
          )
        }
        className="h-7 max-w-36 rounded border border-border-default bg-bg-elevated px-1.5 text-[11px] text-text-primary"
      >
        <option value="">{t("tasks.unassigned")}</option>
        {users.map((u) => (
          <option key={u.id} value={u.id}>
            {u.displayName}
          </option>
        ))}
      </select>

      <input
        type="date"
        aria-label={t("tasks.dueDate")}
        disabled={!effectiveChecked}
        value={sub.dueDate ?? ""}
        onChange={(e) =>
          onPatch(sub.tempId, (a) =>
            a.type === "CreateSubtask" ? { ...a, dueDate: e.target.value || null } : a,
          )
        }
        className="h-7 rounded border border-border-default bg-bg-elevated px-1.5 font-mono text-[11px] text-text-secondary"
      />

      {sub.estimatedHours ? (
        <span className="shrink-0 font-mono text-[10px] text-text-muted">
          {sub.estimatedHours}h
        </span>
      ) : null}
    </div>
  );
}

interface SortableTopActionCardProps {
  action: AiProposedAction;
  subtasks: Extract<AiProposedAction, { type: "CreateSubtask" }>[];
  milestones: Extract<AiProposedAction, { type: "CreateMilestone" }>[];
  checkedMap: Record<string, boolean>;
  disabledByParent: boolean;
  users: UserProfile[];
  titleByTempId: Map<string, string>;
  onToggle: (tempId: string) => void;
  onPatch: (tempId: string, updater: (a: AiProposedAction) => AiProposedAction) => void;
  onReorderSubtasks: (parentTempId: string, activeId: string, overId: string) => void;
}

function SortableTopActionCard({
  action,
  subtasks,
  milestones,
  checkedMap,
  disabledByParent,
  users,
  titleByTempId,
  onToggle,
  onPatch,
  onReorderSubtasks,
}: SortableTopActionCardProps) {
  const { t } = useTranslation();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: action.tempId,
  });

  const subSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const isChecked = Boolean(checkedMap[action.tempId]) && !disabledByParent;

  const badgeMeta =
    action.type === "CreateProject"
      ? { icon: Briefcase, label: t("ai.sas.types.project"), variant: "brand" as const }
      : action.type === "CreateMilestone"
        ? { icon: Flag, label: t("ai.sas.types.milestone"), variant: "warning" as const }
        : action.type === "CreateTask"
          ? { icon: CheckSquare, label: t("ai.sas.types.task"), variant: "neutral" as const }
          : { icon: Pencil, label: t("ai.sas.types.update"), variant: "success" as const };

  const TypeIcon = badgeMeta.icon;

  const handleSubDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    onReorderSubtasks(action.tempId, String(active.id), String(over.id));
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-sas-action-id={action.tempId}
      className={`rounded-xl border p-3 transition-all ${
        isDragging
          ? "z-30 border-brand-500 bg-brand-50/70 shadow-lg dark:bg-brand-50/25"
          : isChecked
            ? action.type === "CreateProject"
              ? "border-brand-500/40 bg-brand-50/25 dark:bg-brand-50/10"
              : action.type === "CreateMilestone"
                ? "border-amber-500/40 bg-amber-500/5"
                : "border-border-default bg-bg-elevated"
            : "border-border-default/60 bg-bg-secondary/40 opacity-55"
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t("ai.sas.dragHandle")}
          title={t("ai.sas.dragHandle")}
          className="inline-flex h-7 w-5 shrink-0 items-center justify-center rounded text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-grab active:cursor-grabbing"
        >
          <GripVertical className="h-4 w-4" />
        </button>

        <input
          type="checkbox"
          checked={isChecked}
          disabled={disabledByParent}
          onChange={() => onToggle(action.tempId)}
          aria-label={getActionTitle(action)}
          className="h-4 w-4 shrink-0 rounded accent-brand-600 cursor-pointer disabled:cursor-not-allowed"
        />

        <span className="shrink-0 font-mono text-[10px] text-text-muted">
          #{action.order + 1}
        </span>

        <Badge variant={badgeMeta.variant} className="shrink-0 text-[10px]">
          <TypeIcon className="h-3 w-3" />
          {badgeMeta.label}
        </Badge>

        {/* Édition inline du titre / nom */}
        {action.type === "CreateProject" ? (
          <input
            type="text"
            value={action.name}
            disabled={!isChecked}
            aria-label={t("ai.sas.editTitle")}
            onChange={(e) =>
              onPatch(action.tempId, (a) =>
                a.type === "CreateProject" ? { ...a, name: e.target.value } : a,
              )
            }
            className="h-7 min-w-48 flex-1 rounded border border-transparent bg-transparent px-1.5 text-sm font-semibold text-text-primary hover:border-border-default focus:border-brand-500 focus:bg-bg-primary focus:outline-none"
          />
        ) : action.type === "CreateMilestone" || action.type === "CreateTask" ? (
          <input
            type="text"
            value={action.title}
            disabled={!isChecked}
            aria-label={t("ai.sas.editTitle")}
            onChange={(e) =>
              onPatch(action.tempId, (a) =>
                a.type === "CreateMilestone" || a.type === "CreateTask"
                  ? { ...a, title: e.target.value }
                  : a,
              )
            }
            className="h-7 min-w-48 flex-1 rounded border border-transparent bg-transparent px-1.5 text-xs font-semibold text-text-primary hover:border-border-default focus:border-brand-500 focus:bg-bg-primary focus:outline-none"
          />
        ) : action.type === "UpdateTask" ? (
          <input
            type="text"
            value={action.changes.title ?? ""}
            placeholder={t("ai.sas.updateTaskTitlePlaceholder", {
              id: action.taskId.slice(0, 8),
            })}
            disabled={!isChecked}
            aria-label={t("ai.sas.editTitle")}
            onChange={(e) =>
              onPatch(action.tempId, (a) =>
                a.type === "UpdateTask"
                  ? { ...a, changes: { ...a.changes, title: e.target.value || undefined } }
                  : a,
              )
            }
            className="h-7 min-w-48 flex-1 rounded border border-transparent bg-transparent px-1.5 text-xs font-semibold text-text-primary hover:border-border-default focus:border-brand-500 focus:bg-bg-primary focus:outline-none"
          />
        ) : null}

        {/* Contrôles inline : Priorité, Assigné, Échéance, Jalon */}
        {action.type === "CreateTask" ? (
          <>
            <select
              aria-label={t("tasks.priority")}
              disabled={!isChecked}
              value={action.priority}
              onChange={(e) =>
                onPatch(action.tempId, (a) =>
                  a.type === "CreateTask"
                    ? { ...a, priority: e.target.value as AiPriority }
                    : a,
                )
              }
              style={{ color: AI_PRIORITY_COLORS[action.priority] }}
              className="h-7 rounded border border-border-default bg-bg-primary px-1.5 text-[11px] font-semibold"
            >
              {AI_PRIORITY_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {t(`ai.sas.priorities.${p}`)}
                </option>
              ))}
            </select>

            <select
              aria-label={t("tasks.assignee")}
              disabled={!isChecked}
              value={action.assigneeIds[0] ?? ""}
              onChange={(e) =>
                onPatch(action.tempId, (a) =>
                  a.type === "CreateTask"
                    ? { ...a, assigneeIds: e.target.value ? [e.target.value] : [] }
                    : a,
                )
              }
              className="h-7 max-w-36 rounded border border-border-default bg-bg-primary px-1.5 text-[11px] text-text-primary"
            >
              <option value="">{t("tasks.unassigned")}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
            </select>

            <input
              type="date"
              aria-label={t("tasks.dueDate")}
              disabled={!isChecked}
              value={action.dueDate ?? ""}
              onChange={(e) =>
                onPatch(action.tempId, (a) =>
                  a.type === "CreateTask" ? { ...a, dueDate: e.target.value || null } : a,
                )
              }
              className="h-7 rounded border border-border-default bg-bg-primary px-1.5 font-mono text-[11px] text-text-secondary"
            />

            {milestones.length > 0 ? (
              <select
                aria-label={t("ai.sas.milestoneGroup")}
                disabled={!isChecked}
                value={action.milestoneRef ?? ""}
                onChange={(e) =>
                  onPatch(action.tempId, (a) =>
                    a.type === "CreateTask"
                      ? { ...a, milestoneRef: e.target.value || null }
                      : a,
                  )
                }
                className="h-7 max-w-40 rounded border border-border-default bg-bg-primary px-1.5 text-[11px] text-text-secondary"
              >
                <option value="">{t("ai.sas.noMilestoneGroup")}</option>
                {milestones.map((m) => (
                  <option key={m.tempId} value={m.tempId}>
                    🚩 {m.title}
                  </option>
                ))}
              </select>
            ) : null}
          </>
        ) : null}

        {action.type === "CreateMilestone" ? (
          <input
            type="date"
            aria-label={t("tasks.dueDate")}
            disabled={!isChecked}
            value={action.dueDate ?? ""}
            onChange={(e) =>
              onPatch(action.tempId, (a) =>
                a.type === "CreateMilestone" ? { ...a, dueDate: e.target.value || null } : a,
              )
            }
            className="h-7 rounded border border-border-default bg-bg-primary px-1.5 font-mono text-[11px] text-text-secondary"
          />
        ) : null}

        {action.type === "CreateProject" ? (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label={t("projects.startDate")}
              disabled={!isChecked}
              value={action.startDate ?? ""}
              onChange={(e) =>
                onPatch(action.tempId, (a) =>
                  a.type === "CreateProject" ? { ...a, startDate: e.target.value || null } : a,
                )
              }
              className="h-7 rounded border border-border-default bg-bg-primary px-1.5 font-mono text-[11px] text-text-secondary"
            />
            <span className="text-[11px] text-text-muted">→</span>
            <input
              type="date"
              aria-label={t("projects.dueDate")}
              disabled={!isChecked}
              value={action.endDate ?? ""}
              onChange={(e) =>
                onPatch(action.tempId, (a) =>
                  a.type === "CreateProject" ? { ...a, endDate: e.target.value || null } : a,
                )
              }
              className="h-7 rounded border border-border-default bg-bg-primary px-1.5 font-mono text-[11px] text-text-secondary"
            />
          </div>
        ) : null}

        {action.type === "UpdateTask" ? (
          <>
            <select
              aria-label={t("tasks.priority")}
              disabled={!isChecked}
              value={action.changes.priority ?? "Medium"}
              onChange={(e) =>
                onPatch(action.tempId, (a) =>
                  a.type === "UpdateTask"
                    ? { ...a, changes: { ...a.changes, priority: e.target.value as AiPriority } }
                    : a,
                )
              }
              className="h-7 rounded border border-border-default bg-bg-primary px-1.5 text-[11px]"
            >
              {AI_PRIORITY_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {t(`ai.sas.priorities.${p}`)}
                </option>
              ))}
            </select>
            <input
              type="date"
              aria-label={t("tasks.dueDate")}
              disabled={!isChecked}
              value={action.changes.dueDate ?? ""}
              onChange={(e) =>
                onPatch(action.tempId, (a) =>
                  a.type === "UpdateTask"
                    ? { ...a, changes: { ...a.changes, dueDate: e.target.value || null } }
                    : a,
                )
              }
              className="h-7 rounded border border-border-default bg-bg-primary px-1.5 font-mono text-[11px] text-text-secondary"
            />
          </>
        ) : null}
      </div>

      {/* Métadonnées secondaires (description, estimation, dépendances Gantt) */}
      {action.type === "CreateTask" &&
      (action.description || action.estimatedHours || action.dependencies.length > 0) ? (
        <div className="mt-1.5 flex flex-wrap items-center gap-2 pl-12 text-[11px] text-text-muted">
          {action.status ? (
            <span className="rounded bg-bg-secondary px-1.5 py-0.5 text-[10px]">
              {action.status}
            </span>
          ) : null}
          {action.estimatedHours ? (
            <span className="font-mono">{action.estimatedHours}h</span>
          ) : null}
          {action.dependencies.length > 0 ? (
            <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400">
              <Link2 className="h-3 w-3" />
              {t("gantt.dependsOn")} :{" "}
              {action.dependencies.map((d) => titleByTempId.get(d) ?? d).join(", ")}
            </span>
          ) : null}
          {action.description ? <span className="truncate">{action.description}</span> : null}
        </div>
      ) : null}

      {/* Sous-tâches imbriquées (glisser-déposer indépendant au sein de la tâche parente) */}
      {subtasks.length > 0 ? (
        <div className="mt-2.5 flex flex-col gap-1.5 border-l-2 border-border-default pl-4 ml-7">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            <ListTree className="h-3 w-3" />
            {t("tasks.subtasks")} ({subtasks.length})
          </div>
          <DndContext
            sensors={subSensors}
            collisionDetection={closestCenter}
            onDragEnd={handleSubDragEnd}
          >
            <SortableContext
              items={subtasks.map((s) => s.tempId)}
              strategy={verticalListSortingStrategy}
            >
              {subtasks.map((sub) => (
                <SortableSubtaskRow
                  key={sub.tempId}
                  sub={sub}
                  checked={Boolean(checkedMap[sub.tempId])}
                  parentDisabled={!isChecked}
                  users={users}
                  onToggle={onToggle}
                  onPatch={onPatch}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>
      ) : null}
    </div>
  );
}

export function AiValidationSasModal({
  open,
  plan,
  users,
  applying,
  refining,
  errorMsg,
  onClose,
  onApply,
  onRefine,
}: AiValidationSasModalProps) {
  const { t } = useTranslation();
  const [actions, setActions] = useState<AiProposedAction[]>([]);
  const [checkedMap, setCheckedMap] = useState<Record<string, boolean>>({});
  const [refineOpen, setRefineOpen] = useState(false);
  const [refineInput, setRefineInput] = useState("");

  useEffect(() => {
    if (!plan) {
      setActions([]);
      setCheckedMap({});
      return;
    }
    const sorted = reindexActions([...plan.actions].sort((a, b) => a.order - b.order));
    setActions(sorted);
    const initialChecked: Record<string, boolean> = {};
    for (const a of sorted) {
      initialChecked[a.tempId] = true;
    }
    setCheckedMap(initialChecked);
    setRefineOpen(false);
    setRefineInput("");
  }, [plan]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const topActions = useMemo(
    () => actions.filter((a) => a.type !== "CreateSubtask"),
    [actions],
  );

  const subtasksByParent = useMemo(() => {
    const map = new Map<string, Extract<AiProposedAction, { type: "CreateSubtask" }>[]>();
    for (const a of actions) {
      if (a.type !== "CreateSubtask") continue;
      const arr = map.get(a.parentTaskRef) ?? [];
      arr.push(a);
      map.set(a.parentTaskRef, arr);
    }
    return map;
  }, [actions]);

  const milestones = useMemo(
    () =>
      actions.filter(
        (a): a is Extract<AiProposedAction, { type: "CreateMilestone" }> =>
          a.type === "CreateMilestone",
      ),
    [actions],
  );

  const projectTempIds = useMemo(
    () =>
      new Set(
        actions.filter((a) => a.type === "CreateProject").map((a) => a.tempId),
      ),
    [actions],
  );

  const titleByTempId = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of actions) {
      m.set(a.tempId, getActionTitle(a));
    }
    return m;
  }, [actions]);

  const isDisabledByParent = (action: AiProposedAction): boolean => {
    if (action.type === "CreateMilestone" || action.type === "CreateTask") {
      if (projectTempIds.has(action.projectRef) && !checkedMap[action.projectRef]) {
        return true;
      }
    }
    if (action.type === "CreateSubtask") {
      const parent = actions.find((a) => a.tempId === action.parentTaskRef);
      if (parent && (!checkedMap[parent.tempId] || isDisabledByParent(parent))) {
        return true;
      }
    }
    return false;
  };

  const effectiveSelectedActions = useMemo(
    () =>
      actions.filter(
        (a) => Boolean(checkedMap[a.tempId]) && !isDisabledByParent(a),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [actions, checkedMap, projectTempIds],
  );

  const allSelected = actions.length > 0 && effectiveSelectedActions.length === actions.length;

  const toggleAll = () => {
    const nextVal = !allSelected;
    const next: Record<string, boolean> = {};
    for (const a of actions) next[a.tempId] = nextVal;
    setCheckedMap(next);
  };

  const toggleOne = (tempId: string) => {
    setCheckedMap((prev) => ({ ...prev, [tempId]: !prev[tempId] }));
  };

  const patchAction = (
    tempId: string,
    updater: (a: AiProposedAction) => AiProposedAction,
  ) => {
    setActions((prev) => prev.map((a) => (a.tempId === tempId ? updater(a) : a)));
  };

  const rebuildFlatFromTopOrder = (
    orderedTop: AiProposedAction[],
    currentAll: AiProposedAction[],
  ): AiProposedAction[] => {
    const flat: AiProposedAction[] = [];
    const placedSubs = new Set<string>();
    for (const top of orderedTop) {
      flat.push(top);
      for (const a of currentAll) {
        if (a.type === "CreateSubtask" && a.parentTaskRef === top.tempId) {
          flat.push(a);
          placedSubs.add(a.tempId);
        }
      }
    }
    // Conserve d'éventuelles sous-tâches rattachées à une tâche existante hors plan
    for (const a of currentAll) {
      if (a.type === "CreateSubtask" && !placedSubs.has(a.tempId)) {
        flat.push(a);
      }
    }
    return reindexActions(flat);
  };

  const handleTopDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = topActions.findIndex((a) => a.tempId === String(active.id));
    const newIdx = topActions.findIndex((a) => a.tempId === String(over.id));
    if (oldIdx < 0 || newIdx < 0) return;

    const movedTop = arrayMove(topActions, oldIdx, newIdx);

    // Si une tâche est déposée juste après un jalon, rattache automatiquement son milestoneRef
    const draggedItem = movedTop[newIdx];
    if (draggedItem && draggedItem.type === "CreateTask") {
      let nearestMilestone: string | null = null;
      for (let i = newIdx - 1; i >= 0; i -= 1) {
        const candidate = movedTop[i];
        if (candidate?.type === "CreateMilestone") {
          nearestMilestone = candidate.tempId;
          break;
        }
      }
      if (nearestMilestone !== null) {
        movedTop[newIdx] = { ...draggedItem, milestoneRef: nearestMilestone };
      }
    }

    setActions((prev) => rebuildFlatFromTopOrder(movedTop, prev));
  };

  const handleReorderSubtasks = (parentTempId: string, activeId: string, overId: string) => {
    setActions((prev) => {
      const siblings = prev.filter(
        (a) => a.type === "CreateSubtask" && a.parentTaskRef === parentTempId,
      );
      const oldIdx = siblings.findIndex((s) => s.tempId === activeId);
      const newIdx = siblings.findIndex((s) => s.tempId === overId);
      if (oldIdx < 0 || newIdx < 0) return prev;
      const reordered = arrayMove(siblings, oldIdx, newIdx);

      let cursor = 0;
      const next = prev.map((item) => {
        if (item.type === "CreateSubtask" && item.parentTaskRef === parentTempId) {
          return reordered[cursor++]!;
        }
        return item;
      });
      return reindexActions(next);
    });
  };

  const handleApplyClick = () => {
    if (!plan || effectiveSelectedActions.length === 0) return;
    const finalPlan: AiActionPlan = {
      summary: plan.summary,
      actions: reindexActions(effectiveSelectedActions),
    };
    onApply(finalPlan);
  };

  const handleRefineSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!plan || !refineInput.trim()) return;
    onRefine({ summary: plan.summary, actions: reindexActions(actions) }, refineInput.trim());
  };

  if (!plan) return null;

  return (
    <Modal
      open={open}
      onClose={applying || refining ? () => undefined : onClose}
      title={t("ai.sas.title")}
      description={plan.summary}
      maxWidthClass="max-w-5xl"
    >
      <div className="flex flex-col gap-4">
        {/* Bandeau de sécurité zéro écriture + Tout sélectionner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-500/30 bg-brand-50/40 px-3.5 py-2.5 text-xs dark:bg-brand-50/15">
          <label className="inline-flex items-center gap-2 font-semibold text-text-primary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleAll}
              className="h-4 w-4 rounded accent-brand-600 cursor-pointer"
            />
            <span>
              {allSelected ? t("ai.sas.deselectAll") : t("ai.sas.selectAll")}
            </span>
            <Badge variant="brand">
              {effectiveSelectedActions.length} / {actions.length}
            </Badge>
          </label>
          <span className="text-[11px] text-text-secondary">{t("ai.sas.dragHint")}</span>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {/* Liste arborescente interactive avec @dnd-kit */}
        <div className="flex max-h-[52vh] flex-col gap-2.5 overflow-y-auto pr-1">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleTopDragEnd}
          >
            <SortableContext
              items={topActions.map((a) => a.tempId)}
              strategy={verticalListSortingStrategy}
            >
              {topActions.map((action) => (
                <SortableTopActionCard
                  key={action.tempId}
                  action={action}
                  subtasks={subtasksByParent.get(action.tempId) ?? []}
                  milestones={milestones}
                  checkedMap={checkedMap}
                  disabledByParent={isDisabledByParent(action)}
                  users={users}
                  titleByTempId={titleByTempId}
                  onToggle={toggleOne}
                  onPatch={patchAction}
                  onReorderSubtasks={handleReorderSubtasks}
                />
              ))}
            </SortableContext>
          </DndContext>
        </div>

        {/* Zone d'affinement itératif ("Affiner le plan") */}
        {refineOpen ? (
          <form
            onSubmit={handleRefineSubmit}
            className="flex flex-wrap items-center gap-2 rounded-xl border border-border-default bg-bg-secondary/50 p-3"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-brand-500" />
            <input
              type="text"
              autoFocus
              value={refineInput}
              onChange={(e) => setRefineInput(e.target.value)}
              placeholder={t("ai.sas.refinePlaceholder")}
              className="h-9 min-w-60 flex-1 rounded-lg border border-border-default bg-bg-primary px-3 text-xs text-text-primary focus:border-brand-500 focus:outline-none"
            />
            <Button
              type="submit"
              size="sm"
              disabled={refining || !refineInput.trim()}
              leftIcon={
                refining ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )
              }
            >
              {refining ? t("ai.drawer.generating") : t("ai.sas.sendRefine")}
            </Button>
            <button
              type="button"
              onClick={() => setRefineOpen(false)}
              aria-label={t("common.cancel")}
              className="rounded p-1.5 text-text-muted hover:text-text-primary cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </form>
        ) : null}

        {/* Pied de modale : Annuler / Affiner / Appliquer la sélection */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-4">
          <Button
            type="button"
            variant="secondary"
            disabled={applying || refining}
            onClick={() => setRefineOpen((v) => !v)}
            leftIcon={<RefreshCw className="h-4 w-4 text-brand-500" />}
          >
            {t("ai.sas.refineButton")}
          </Button>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={applying || refining}
              onClick={onClose}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              disabled={applying || refining || effectiveSelectedActions.length === 0}
              onClick={handleApplyClick}
              leftIcon={
                applying ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )
              }
            >
              {applying
                ? t("ai.sas.applying")
                : t("ai.sas.applySelection", { count: effectiveSelectedActions.length })}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
