import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Flag,
  MessageSquare,
  Paperclip,
  Pencil,
  Play,
  Plus,
  Send,
  Square,
  Tag as TagIcon,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type CustomField,
  type ProjectStatus,
  type TaskPriority,
  type TaskSummary,
  type TimeEntry,
  type UserProfile,
} from "@core/ipc/client";
import { useSessionStore } from "@core/session/useSessionStore";
import {
  Badge,
  Button,
  HelpTip,
  Input,
  NEXUS_COLORS,
  RichTextEditor,
  Select,
  requestDeleteConfirmation,
} from "@shared/index";
import { formatDuration } from "@modules/views/filterUtils";

interface TaskDetailDrawerProps {
  taskId: string;
  projectId: string;
  spaceId: string;
  statuses: ProjectStatus[];
  customFields: CustomField[];
  users: UserProfile[];
  canWrite: boolean;
  canManage?: boolean;
  navigationTaskIds?: string[];
  onClose: () => void;
  onSelectTask: (taskId: string) => void;
}

export function TaskDetailDrawer({
  taskId,
  projectId,
  spaceId,
  statuses,
  customFields,
  users,
  canWrite,
  canManage = false,
  navigationTaskIds = [],
  onClose,
  onSelectTask,
}: TaskDetailDrawerProps) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const currentUser = useSessionStore((s) => s.status?.currentUser);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [subtaskTitle, setSubtaskTitle] = useState("");
  const [checkTitle, setCheckTitle] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState<string>(NEXUS_COLORS[0]);

  // Suivi du temps manuel (heures + minutes explicites)
  const [manualHours, setManualHours] = useState("0");
  const [manualMinutes, setManualMinutes] = useState("15");
  const [manualNote, setManualNote] = useState("");

  // Édition inline d'une entrée de temps existante
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);
  const [editEntryHours, setEditEntryHours] = useState("0");
  const [editEntryMinutes, setEditEntryMinutes] = useState("0");
  const [editEntryNote, setEditEntryNote] = useState("");

  const [nowTick, setNowTick] = useState(() => Date.now());
  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  // Fermeture sur la touche Échap (Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const detailQuery = useQuery({
    queryKey: ["task", taskId, "detail"],
    queryFn: () => ipcClient.getTaskDetail(taskId),
  });

  const tagsQuery = useQuery({
    queryKey: ["space", spaceId, "tags"],
    queryFn: () => ipcClient.listSpaceTags(spaceId),
  });

  const task = detailQuery.data?.task;

  useEffect(() => {
    if (task) {
      setTitle(task.title);
      setDescription(task.description);
    }
    setEditingEntryId(null);
  }, [task]);

  useEffect(() => {
    if (!task?.activeTimerStartedAt) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [task?.activeTimerStartedAt]);

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["task", taskId, "detail"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "tasks"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "allTasks"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "timeEntries"] });
    void qc.invalidateQueries({ queryKey: ["space", spaceId, "tags"] });
  };

  const updateTaskMut = useMutation({
    mutationFn: (patch: Partial<{
      title: string;
      description: string;
      statusId: string;
      priority: TaskPriority;
      assigneeId: string | null;
      startDate: string | null;
      dueDate: string | null;
      estimatedMinutes: number | null;
      isMilestone: boolean;
    }>) => {
      if (!task) throw new Error("Tâche non chargée");
      return ipcClient.updateTask({
        taskId: task.id,
        statusId: patch.statusId ?? task.statusId,
        title: patch.title ?? title,
        description: patch.description ?? description,
        priority: patch.priority ?? task.priority,
        assigneeId: patch.assigneeId !== undefined ? patch.assigneeId : task.assigneeId,
        startDate: patch.startDate !== undefined ? patch.startDate : task.startDate,
        dueDate: patch.dueDate !== undefined ? patch.dueDate : task.dueDate,
        estimatedMinutes:
          patch.estimatedMinutes !== undefined ? patch.estimatedMinutes : task.estimatedMinutes,
        position: task.position,
        isMilestone: patch.isMilestone !== undefined ? patch.isMilestone : task.isMilestone,
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const toggleSubtaskDoneMut = useMutation({
    mutationFn: (vars: { sub: TaskSummary; done: boolean }) => {
      const doneStatus =
        statuses.find((s) => s.category === "done") ?? statuses[statuses.length - 1];
      const todoStatus = statuses.find((s) => s.category === "todo") ?? statuses[0];
      const targetStatusId = vars.done
        ? (doneStatus?.id ?? vars.sub.statusId)
        : (todoStatus?.id ?? vars.sub.statusId);
      return ipcClient.updateTask({
        taskId: vars.sub.id,
        statusId: targetStatusId,
        title: vars.sub.title,
        description: vars.sub.description,
        priority: vars.sub.priority,
        assigneeId: vars.sub.assigneeId,
        startDate: vars.sub.startDate,
        dueDate: vars.sub.dueDate,
        estimatedMinutes: vars.sub.estimatedMinutes,
        position: vars.sub.position,
        isMilestone: vars.sub.isMilestone,
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteTaskMut = useMutation({
    mutationFn: () => ipcClient.deleteTask(taskId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["project", projectId, "tasks"] });
      void qc.invalidateQueries({ queryKey: ["project", projectId, "allTasks"] });
      onClose();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const addSubtaskMut = useMutation({
    mutationFn: () =>
      ipcClient.createTask({
        projectId,
        parentTaskId: taskId,
        statusId: statuses[0]?.id,
        title: subtaskTitle,
        assigneeId: task?.assigneeId ?? null,
        startDate: task?.startDate ?? null,
        dueDate: task?.dueDate ?? null,
      }),
    onSuccess: () => {
      setSubtaskTitle("");
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const addChecklistMut = useMutation({
    mutationFn: () => ipcClient.addChecklistItem(taskId, checkTitle),
    onSuccess: () => {
      setCheckTitle("");
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const toggleChecklistMut = useMutation({
    mutationFn: (vars: { itemId: string; isDone: boolean }) =>
      ipcClient.toggleChecklistItem(vars.itemId, vars.isDone),
    onSuccess: () => invalidateAll(),
  });

  const deleteChecklistMut = useMutation({
    mutationFn: (itemId: string) => ipcClient.deleteChecklistItem(itemId),
    onSuccess: () => invalidateAll(),
  });

  const createAndAttachTagMut = useMutation({
    mutationFn: async () => {
      const created = await ipcClient.createTag(spaceId, newTagName, newTagColor);
      await ipcClient.attachTag(taskId, created.id);
    },
    onSuccess: () => {
      setNewTagName("");
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const toggleTagMut = useMutation({
    mutationFn: (vars: { tagId: string; attached: boolean }) =>
      vars.attached
        ? ipcClient.detachTag(taskId, vars.tagId)
        : ipcClient.attachTag(taskId, vars.tagId),
    onSuccess: () => invalidateAll(),
  });

  const setCustomFieldMut = useMutation({
    mutationFn: (vars: { fieldId: string; value: unknown | null }) =>
      ipcClient.setCustomFieldValue(taskId, vars.fieldId, vars.value),
    onSuccess: () => invalidateAll(),
  });

  const addCommentMut = useMutation({
    mutationFn: () => ipcClient.addComment(taskId, commentBody),
    onSuccess: () => {
      setCommentBody("");
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteCommentMut = useMutation({
    mutationFn: (commentId: string) => ipcClient.deleteComment(commentId),
    onSuccess: () => invalidateAll(),
  });

  const uploadAttachmentMut = useMutation({
    mutationFn: async (file: File) => {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]!);
      }
      const dataBase64 = btoa(binary);
      return ipcClient.addAttachment({
        taskId,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        dataBase64,
      });
    },
    onSuccess: () => invalidateAll(),
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteAttachmentMut = useMutation({
    mutationFn: (id: string) => ipcClient.deleteAttachment(id),
    onSuccess: () => invalidateAll(),
  });

  const startTimerMut = useMutation({
    mutationFn: () => ipcClient.startTimer(taskId),
    onSuccess: () => invalidateAll(),
  });

  const stopTimerMut = useMutation({
    mutationFn: () => ipcClient.stopTimer(taskId),
    onSuccess: () => invalidateAll(),
  });

  const addManualTimeMut = useMutation({
    mutationFn: () => {
      const totalMins = Math.max(0, Number(manualHours) || 0) * 60 + Math.max(0, Number(manualMinutes) || 0);
      if (totalMins <= 0) {
        throw new Error(t("tasks.timePositiveError"));
      }
      return ipcClient.addManualTime(taskId, totalMins, manualNote || undefined);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setManualHours("0");
      setManualMinutes("15");
      setManualNote("");
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const updateTimeEntryMut = useMutation({
    mutationFn: (entryId: string) => {
      const totalMins =
        Math.max(0, Number(editEntryHours) || 0) * 60 + Math.max(0, Number(editEntryMinutes) || 0);
      if (totalMins <= 0) {
        throw new Error(t("tasks.timePositiveError"));
      }
      return ipcClient.updateTimeEntry(entryId, totalMins, editEntryNote);
    },
    onSuccess: () => {
      setErrorMsg(null);
      setEditingEntryId(null);
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteTimeEntryMut = useMutation({
    mutationFn: (entryId: string) => ipcClient.deleteTimeEntry(entryId),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateAll();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      uploadAttachmentMut.mutate(file);
      e.target.value = "";
    }
  };

  const handleDownloadAttachment = async (attachmentId: string) => {
    try {
      const payload = await ipcClient.readAttachment(attachmentId);
      const bin = atob(payload.dataBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      const savedPath = await ipcClient.saveExportFile(payload.fileName, arr, payload.mimeType);
      await ipcClient.revealExportedFile(savedPath);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const startEditingEntry = (te: TimeEntry) => {
    const totalMins = Math.max(1, Math.round(te.durationSeconds / 60));
    setEditingEntryId(te.id);
    setEditEntryHours(String(Math.floor(totalMins / 60)));
    setEditEntryMinutes(String(totalMins % 60));
    setEditEntryNote(te.note);
  };

  const detail = detailQuery.data;
  const liveElapsed =
    task?.activeTimerStartedAt
      ? Math.max(0, Math.floor((nowTick - Date.parse(task.activeTimerStartedAt)) / 1000))
      : 0;

  // Navigation Précédente / Suivante dans la même colonne / liste
  const currentIdx = navigationTaskIds.indexOf(taskId);
  const prevTaskId = currentIdx > 0 ? navigationTaskIds[currentIdx - 1] : null;
  const nextTaskId =
    currentIdx >= 0 && currentIdx < navigationTaskIds.length - 1
      ? navigationTaskIds[currentIdx + 1]
      : null;

  const doneStatusIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/45 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label={task?.title ?? t("tasks.title")}
        className="flex h-full w-full max-w-2xl flex-col border-l border-border-default bg-bg-elevated shadow-2xl"
      >
        {/* Bandeau supérieur : Chevrons Précédente / Suivante à gauche, Supprimer + X à droite */}
        <div className="flex items-center justify-between gap-3 border-b border-border-default px-5 py-3">
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-0.5 rounded-lg border border-border-default bg-bg-primary p-0.5">
              <button
                type="button"
                disabled={!prevTaskId}
                onClick={() => prevTaskId && onSelectTask(prevTaskId)}
                title={t("tasks.prevCard")}
                aria-label={t("tasks.prevCard")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!nextTaskId}
                onClick={() => nextTaskId && onSelectTask(nextTaskId)}
                title={t("tasks.nextCard")}
                aria-label={t("tasks.nextCard")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            {currentIdx >= 0 && navigationTaskIds.length > 1 ? (
              <span className="text-[11px] font-medium text-text-muted">
                {currentIdx + 1} / {navigationTaskIds.length}
              </span>
            ) : null}

            {task?.isMilestone ? (
              <Badge variant="brand">
                <Flag className="h-3 w-3" />
                {t("tasks.milestone")}
              </Badge>
            ) : null}
            {task?.parentTaskId ? (
              <button
                type="button"
                onClick={() => onSelectTask(task.parentTaskId!)}
                className="text-xs font-medium text-brand-600 hover:underline cursor-pointer"
              >
                ← {t("tasks.parentTask")}
              </button>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {canWrite ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  requestDeleteConfirmation({
                    itemLabel: task?.title ?? title,
                    entityType: t("confirmDelete.types.task"),
                    details: t("confirmDelete.details.task"),
                    onConfirm: () => deleteTaskMut.mutate(),
                  })
                }
                leftIcon={<Trash2 className="h-3.5 w-3.5 text-status-danger" />}
              >
                {t("common.delete")}
              </Button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              title={`${t("common.close")} (Esc)`}
              className="rounded-lg p-1.5 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-6 overflow-y-auto p-5">
          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {!detail || !task ? (
            <p className="text-sm text-text-secondary">{t("common.loading")}</p>
          ) : (
            <>
              <div className="flex flex-col gap-3">
                <input
                  value={title}
                  disabled={!canWrite}
                  onChange={(e) => setTitle(e.target.value)}
                  onBlur={() => {
                    if (canWrite && title.trim() && title.trim() !== task.title) {
                      updateTaskMut.mutate({ title });
                    }
                  }}
                  aria-label={t("tasks.title")}
                  className="w-full rounded-lg border border-transparent bg-transparent px-1 py-1 text-lg font-bold text-text-primary focus:border-border-default focus:bg-bg-primary focus:outline-none"
                />

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  <Select
                    id="drawer-status"
                    label={t("tasks.status")}
                    disabled={!canWrite}
                    value={task.statusId}
                    onChange={(e) => updateTaskMut.mutate({ statusId: e.target.value })}
                  >
                    {statuses.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>

                  <Select
                    id="drawer-priority"
                    label={t("tasks.priority")}
                    disabled={!canWrite}
                    value={task.priority}
                    onChange={(e) =>
                      updateTaskMut.mutate({ priority: e.target.value as TaskPriority })
                    }
                  >
                    <option value="urgent">{t("tasks.priorities.urgent")}</option>
                    <option value="high">{t("tasks.priorities.high")}</option>
                    <option value="normal">{t("tasks.priorities.normal")}</option>
                    <option value="low">{t("tasks.priorities.low")}</option>
                  </Select>

                  <Select
                    id="drawer-assignee"
                    label={t("tasks.assignee")}
                    disabled={!canWrite}
                    value={task.assigneeId ?? ""}
                    onChange={(e) =>
                      updateTaskMut.mutate({ assigneeId: e.target.value || null })
                    }
                  >
                    <option value="">{t("tasks.unassigned")}</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName}
                      </option>
                    ))}
                  </Select>

                  <Input
                    id="drawer-start"
                    type="date"
                    label={t("tasks.startDate")}
                    disabled={!canWrite}
                    value={task.startDate ?? ""}
                    onChange={(e) => updateTaskMut.mutate({ startDate: e.target.value || null })}
                  />

                  <Input
                    id="drawer-due"
                    type="date"
                    label={t("tasks.dueDate")}
                    disabled={!canWrite}
                    value={task.dueDate ?? ""}
                    onChange={(e) => updateTaskMut.mutate({ dueDate: e.target.value || null })}
                  />

                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-text-secondary">
                      {t("tasks.estimatedDuration")}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Input
                        id="drawer-est-hours"
                        type="number"
                        min={0}
                        max={9999}
                        disabled={!canWrite}
                        aria-label={`${t("tasks.estimatedDuration")} — ${t("tasks.hoursLabel")}`}
                        placeholder="0"
                        value={
                          task.estimatedMinutes !== null
                            ? String(Math.floor(task.estimatedMinutes / 60))
                            : ""
                        }
                        onChange={(e) => {
                          const h = Math.max(0, Number(e.target.value) || 0);
                          const m =
                            task.estimatedMinutes !== null ? task.estimatedMinutes % 60 : 0;
                          const total = h * 60 + m;
                          updateTaskMut.mutate({
                            estimatedMinutes:
                              e.target.value === "" && m === 0 ? null : total,
                          });
                        }}
                        className="h-9 w-20 text-xs"
                      />
                      <span className="text-xs text-text-muted">h</span>
                      <Input
                        id="drawer-est-minutes"
                        type="number"
                        min={0}
                        max={59}
                        disabled={!canWrite}
                        aria-label={`${t("tasks.estimatedDuration")} — ${t("tasks.minutesLabel")}`}
                        placeholder="0"
                        value={
                          task.estimatedMinutes !== null
                            ? String(task.estimatedMinutes % 60)
                            : ""
                        }
                        onChange={(e) => {
                          const h =
                            task.estimatedMinutes !== null
                              ? Math.floor(task.estimatedMinutes / 60)
                              : 0;
                          const m = Math.max(0, Math.min(59, Number(e.target.value) || 0));
                          const total = h * 60 + m;
                          updateTaskMut.mutate({
                            estimatedMinutes:
                              e.target.value === "" && h === 0 ? null : total,
                          });
                        }}
                        className="h-9 w-20 text-xs"
                      />
                      <span className="text-xs text-text-muted">min</span>
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!canWrite}
                    checked={task.isMilestone}
                    onChange={(e) => updateTaskMut.mutate({ isMilestone: e.target.checked })}
                  />
                  {t("tasks.milestone")}
                </label>

                <div className="flex flex-col gap-1.5">
                  <label className="text-xs font-medium text-text-secondary">
                    {t("tasks.descriptionRich")}
                  </label>
                  <RichTextEditor
                    value={description}
                    disabled={!canWrite}
                    placeholder={t("richText.placeholder")}
                    onChange={(html) => setDescription(html)}
                    onBlur={(html) => {
                      if (canWrite && html !== task.description) {
                        updateTaskMut.mutate({ description: html });
                      }
                    }}
                  />
                </div>
              </div>

              {/* Tags */}
              <section className="flex flex-col gap-2 border-t border-border-default pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                  <TagIcon className="h-3.5 w-3.5" />
                  {t("tasks.tags")}
                  <HelpTip
                    title={t("help.tags.title")}
                    content={t("help.tags.content")}
                    bullets={[t("help.tags.bullet1"), t("help.tags.bullet2")]}
                  />
                </h3>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(tagsQuery.data ?? []).map((tag) => {
                    const attached = task.tags.some((x) => x.id === tag.id);
                    return (
                      <button
                        key={tag.id}
                        type="button"
                        disabled={!canWrite}
                        onClick={() => toggleTagMut.mutate({ tagId: tag.id, attached })}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium transition-opacity cursor-pointer ${
                          attached
                            ? "border-brand-500 bg-brand-50 text-brand-700 dark:text-brand-500"
                            : "border-border-default bg-bg-primary text-text-muted opacity-65 hover:opacity-100"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: tag.color }}
                        />
                        #{tag.name}
                      </button>
                    );
                  })}
                </div>
                {canWrite ? (
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      if (!newTagName.trim()) return;
                      createAndAttachTagMut.mutate();
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <Input
                      value={newTagName}
                      onChange={(e) => setNewTagName(e.target.value)}
                      placeholder={t("tasks.addTagPlaceholder")}
                      className="h-8 flex-1 min-w-40 text-xs"
                    />
                    <select
                      aria-label={t("common.color")}
                      value={newTagColor}
                      onChange={(e) => setNewTagColor(e.target.value)}
                      className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
                      style={{ color: newTagColor }}
                    >
                      {NEXUS_COLORS.map((c) => (
                        <option key={c} value={c} style={{ color: c }}>
                          ● {c}
                        </option>
                      ))}
                    </select>
                    <Button size="sm" variant="secondary" type="submit">
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                ) : null}
              </section>

              {/* Champs personnalisés */}
              {customFields.length > 0 ? (
                <section className="flex flex-col gap-3 border-t border-border-default pt-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                    {t("tasks.customFields")}
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {customFields.map((field) => {
                      const rawVal = task.customFieldValues[field.id];
                      const strVal = rawVal !== undefined && rawVal !== null ? String(rawVal) : "";

                      if (field.fieldType === "checkbox") {
                        return (
                          <label
                            key={field.id}
                            className="flex items-center gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              disabled={!canWrite}
                              checked={Boolean(rawVal)}
                              onChange={(e) =>
                                setCustomFieldMut.mutate({
                                  fieldId: field.id,
                                  value: e.target.checked,
                                })
                              }
                            />
                            <span>{field.name}</span>
                          </label>
                        );
                      }

                      if (field.fieldType === "select") {
                        return (
                          <Select
                            key={field.id}
                            label={field.name}
                            disabled={!canWrite}
                            value={strVal}
                            onChange={(e) =>
                              setCustomFieldMut.mutate({
                                fieldId: field.id,
                                value: e.target.value || null,
                              })
                            }
                          >
                            <option value="">—</option>
                            {field.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </Select>
                        );
                      }

                      if (field.fieldType === "user") {
                        return (
                          <Select
                            key={field.id}
                            label={field.name}
                            disabled={!canWrite}
                            value={strVal}
                            onChange={(e) =>
                              setCustomFieldMut.mutate({
                                fieldId: field.id,
                                value: e.target.value || null,
                              })
                            }
                          >
                            <option value="">—</option>
                            {users.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.displayName}
                              </option>
                            ))}
                          </Select>
                        );
                      }

                      return (
                        <Input
                          key={field.id}
                          label={field.name}
                          disabled={!canWrite}
                          type={
                            field.fieldType === "number" || field.fieldType === "currency"
                              ? "number"
                              : field.fieldType === "date"
                                ? "date"
                                : field.fieldType === "url"
                                  ? "url"
                                  : "text"
                          }
                          defaultValue={strVal}
                          onBlur={(e) =>
                            setCustomFieldMut.mutate({
                              fieldId: field.id,
                              value: e.target.value || null,
                            })
                          }
                        />
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* Sous-tâches avec case à cocher de validation rapide */}
              <section className="flex flex-col gap-2 border-t border-border-default pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                  {t("tasks.subtasks")} ({detail.subtasks.filter((s) => doneStatusIds.has(s.statusId)).length}/{detail.subtasks.length})
                </h3>
                <ul className="flex flex-col gap-1.5">
                  {detail.subtasks.map((sub) => {
                    const isDone = doneStatusIds.has(sub.statusId);
                    const subStatus = statuses.find((s) => s.id === sub.statusId);
                    return (
                      <li
                        key={sub.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <input
                            type="checkbox"
                            disabled={!canWrite}
                            checked={isDone}
                            aria-label={`${t("tasks.toggleSubtaskDone")} ${sub.title}`}
                            onChange={(e) =>
                              toggleSubtaskDoneMut.mutate({ sub, done: e.target.checked })
                            }
                            className="h-4 w-4 shrink-0 rounded accent-emerald-600 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() => onSelectTask(sub.id)}
                            className={`truncate text-left font-medium hover:text-brand-600 cursor-pointer ${
                              isDone ? "line-through text-text-muted" : "text-text-primary"
                            }`}
                          >
                            {sub.title}
                          </button>
                        </div>
                        <Badge variant={isDone ? "success" : "neutral"}>
                          {isDone ? t("tasks.subtaskDoneLabel") : (subStatus?.name ?? "")}
                        </Badge>
                      </li>
                    );
                  })}
                </ul>
                {canWrite ? (
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      if (!subtaskTitle.trim()) return;
                      addSubtaskMut.mutate();
                    }}
                    className="flex gap-2"
                  >
                    <Input
                      value={subtaskTitle}
                      onChange={(e) => setSubtaskTitle(e.target.value)}
                      placeholder={t("tasks.addSubtaskPlaceholder")}
                      className="h-8 text-xs"
                    />
                    <Button size="sm" variant="secondary" type="submit">
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                ) : null}
              </section>

              {/* Checklist */}
              <section className="flex flex-col gap-2 border-t border-border-default pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                    <CheckSquare className="h-3.5 w-3.5" />
                    {t("tasks.checklist")} ({task.checklistDone}/{task.checklistTotal})
                  </h3>
                </div>
                <ul className="flex flex-col gap-1.5">
                  {detail.checklist.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-1.5 text-xs"
                    >
                      <label className="flex flex-1 items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canWrite}
                          checked={item.isDone}
                          onChange={(e) =>
                            toggleChecklistMut.mutate({
                              itemId: item.id,
                              isDone: e.target.checked,
                            })
                          }
                        />
                        <span className={item.isDone ? "line-through text-text-muted" : ""}>
                          {item.title}
                        </span>
                      </label>
                      {canWrite ? (
                        <button
                          type="button"
                          onClick={() =>
                            requestDeleteConfirmation({
                              itemLabel: item.title,
                              entityType: t("confirmDelete.types.checklistItem"),
                              onConfirm: () => deleteChecklistMut.mutate(item.id),
                            })
                          }
                          className="text-text-muted hover:text-status-danger cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {canWrite ? (
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      if (!checkTitle.trim()) return;
                      addChecklistMut.mutate();
                    }}
                    className="flex gap-2"
                  >
                    <Input
                      value={checkTitle}
                      onChange={(e) => setCheckTitle(e.target.value)}
                      placeholder={t("tasks.addChecklistPlaceholder")}
                      className="h-8 text-xs"
                    />
                    <Button size="sm" variant="secondary" type="submit">
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </form>
                ) : null}
              </section>

              {/* Suivi du temps clarifié (Total cumulé + Chrono + Saisie Heures/Minutes + Édition/Suppression) */}
              <section className="flex flex-col gap-3 border-t border-border-default pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                      <Clock className="h-3.5 w-3.5" />
                      {t("tasks.timeTracking")}
                    </h3>
                    <HelpTip
                      title={t("help.timeTracking.title")}
                      content={t("help.timeTracking.content")}
                      bullets={[
                        t("help.timeTracking.bullet1"),
                        t("help.timeTracking.bullet2"),
                        t("help.timeTracking.bullet3"),
                      ]}
                    />
                    <Badge variant="brand" className="font-mono text-[11px]">
                      {t("tasks.timeTotalLabel")} : {formatDuration(task.trackedSeconds + liveElapsed)}
                    </Badge>
                  </div>
                  {canWrite ? (
                    task.activeTimerStartedAt ? (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => stopTimerMut.mutate()}
                        leftIcon={<Square className="h-3 w-3" />}
                      >
                        {t("tasks.stopTimer")} ({formatDuration(liveElapsed)})
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => startTimerMut.mutate()}
                        leftIcon={<Play className="h-3 w-3" />}
                      >
                        {t("tasks.startTimer")}
                      </Button>
                    )
                  ) : null}
                </div>

                {canWrite ? (
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      addManualTimeMut.mutate();
                    }}
                    className="flex flex-wrap items-end gap-2 rounded-lg border border-border-default bg-bg-primary p-2.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor="manual-time-hours"
                          className="text-[11px] font-medium text-text-secondary"
                        >
                          {t("tasks.hoursLabel")}
                        </label>
                        <div className="flex items-center gap-1">
                          <Input
                            id="manual-time-hours"
                            type="number"
                            min={0}
                            max={999}
                            value={manualHours}
                            onChange={(e) => setManualHours(e.target.value)}
                            className="h-8 w-16 text-xs"
                          />
                          <span className="text-xs text-text-muted">h</span>
                        </div>
                      </div>
                      <div className="flex flex-col gap-1">
                        <label
                          htmlFor="manual-time-minutes"
                          className="text-[11px] font-medium text-text-secondary"
                        >
                          {t("tasks.minutesLabel")}
                        </label>
                        <div className="flex items-center gap-1">
                          <Input
                            id="manual-time-minutes"
                            type="number"
                            min={0}
                            max={59}
                            value={manualMinutes}
                            onChange={(e) => setManualMinutes(e.target.value)}
                            className="h-8 w-16 text-xs"
                          />
                          <span className="text-xs text-text-muted">min</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex min-w-36 flex-1 flex-col gap-1">
                      <label
                        htmlFor="manual-time-note"
                        className="text-[11px] font-medium text-text-secondary"
                      >
                        {t("tasks.manualNote")}
                      </label>
                      <Input
                        id="manual-time-note"
                        value={manualNote}
                        onChange={(e) => setManualNote(e.target.value)}
                        placeholder={t("tasks.manualNotePlaceholder")}
                        className="h-8 text-xs"
                      />
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      type="submit"
                      disabled={addManualTimeMut.isPending}
                      leftIcon={<Plus className="h-3.5 w-3.5" />}
                    >
                      {t("tasks.addTime")}
                    </Button>
                  </form>
                ) : null}

                {detail.timeEntries.length > 0 ? (
                  <ul className="flex flex-col gap-1.5">
                    {detail.timeEntries.map((te) => {
                      const canModifyEntry =
                        canWrite &&
                        Boolean(te.endedAt) &&
                        (canManage || (currentUser && te.userId === currentUser.id));
                      const isEditing = editingEntryId === te.id;

                      if (isEditing) {
                        return (
                          <li
                            key={te.id}
                            className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-500/50 bg-brand-50/30 p-2 text-xs"
                          >
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                min={0}
                                max={999}
                                value={editEntryHours}
                                onChange={(e) => setEditEntryHours(e.target.value)}
                                className="h-7 w-14 text-xs"
                              />
                              <span className="text-text-muted">h</span>
                              <Input
                                type="number"
                                min={0}
                                max={59}
                                value={editEntryMinutes}
                                onChange={(e) => setEditEntryMinutes(e.target.value)}
                                className="h-7 w-14 text-xs"
                              />
                              <span className="text-text-muted">min</span>
                            </div>
                            <Input
                              value={editEntryNote}
                              onChange={(e) => setEditEntryNote(e.target.value)}
                              placeholder={t("tasks.manualNotePlaceholder")}
                              className="h-7 flex-1 min-w-28 text-xs"
                            />
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() => updateTimeEntryMut.mutate(te.id)}
                              disabled={updateTimeEntryMut.isPending}
                              aria-label={t("common.save")}
                            >
                              <Check className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingEntryId(null)}
                              aria-label={t("common.cancel")}
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </li>
                        );
                      }

                      return (
                        <li
                          key={te.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <strong>{te.userName}</strong>
                              <span className="font-mono font-semibold text-brand-600 dark:text-brand-400">
                                {te.endedAt
                                  ? formatDuration(te.durationSeconds)
                                  : t("tasks.timerRunning")}
                              </span>
                              <span className="text-[11px] text-text-muted">
                                ·{" "}
                                {new Date(te.startedAt).toLocaleDateString(locale, {
                                  day: "2-digit",
                                  month: "short",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                            </div>
                            {te.note ? (
                              <p className="mt-0.5 truncate text-[11px] text-text-secondary">
                                {te.note}
                              </p>
                            ) : null}
                          </div>
                          {canModifyEntry ? (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditingEntry(te)}
                                aria-label={t("common.edit")}
                                title={t("common.edit")}
                                className="rounded p-1 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  requestDeleteConfirmation({
                                    itemLabel: `${formatDuration(te.durationSeconds)}${te.note ? ` — ${te.note}` : ""}`,
                                    entityType: t("confirmDelete.types.timeEntry"),
                                    onConfirm: () => deleteTimeEntryMut.mutate(te.id),
                                  })
                                }
                                aria-label={t("common.delete")}
                                title={t("common.delete")}
                                className="rounded p-1 text-text-muted hover:bg-bg-secondary hover:text-status-danger cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </section>

              {/* Pièces jointes chiffrées */}
              <section className="flex flex-col gap-2 border-t border-border-default pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                    <Paperclip className="h-3.5 w-3.5" />
                    {t("tasks.attachments")} ({detail.attachments.length})
                  </h3>
                  {canWrite ? (
                    <label className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-default bg-bg-primary px-2.5 text-xs font-medium hover:bg-bg-secondary cursor-pointer">
                      <Plus className="h-3.5 w-3.5" />
                      {t("tasks.uploadAttachment")}
                      <input type="file" className="hidden" onChange={handleFileChange} />
                    </label>
                  ) : null}
                </div>
                {detail.attachments.length > 0 ? (
                  <ul className="flex flex-col gap-1.5">
                    {detail.attachments.map((att) => (
                      <li
                        key={att.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-1.5 text-xs"
                      >
                        <span className="truncate font-medium">
                          {att.fileName} ({Math.max(1, Math.round(att.sizeBytes / 1024))} Ko)
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void handleDownloadAttachment(att.id)}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                          {canWrite ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                requestDeleteConfirmation({
                                  itemLabel: att.fileName,
                                  entityType: t("confirmDelete.types.attachment"),
                                  onConfirm: () => deleteAttachmentMut.mutate(att.id),
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                            </Button>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>

              {/* Commentaires @mentions */}
              <section className="flex flex-col gap-3 border-t border-border-default pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-text-muted">
                  <MessageSquare className="h-3.5 w-3.5" />
                  {t("tasks.comments")} ({detail.comments.length})
                </h3>
                <ul className="flex flex-col gap-2">
                  {detail.comments.map((c) => (
                    <li
                      key={c.id}
                      className="rounded-lg border border-border-default bg-bg-primary p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{c.authorName}</span>
                        {canWrite ? (
                          <button
                            type="button"
                            onClick={() =>
                              requestDeleteConfirmation({
                                itemLabel: c.bodyMd.trim().slice(0, 80) || c.authorName,
                                entityType: t("confirmDelete.types.comment"),
                                onConfirm: () => deleteCommentMut.mutate(c.id),
                              })
                            }
                            className="text-text-muted hover:text-status-danger cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-text-secondary">{c.bodyMd}</p>
                    </li>
                  ))}
                </ul>

                {canWrite ? (
                  <form
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      if (!commentBody.trim()) return;
                      addCommentMut.mutate();
                    }}
                    className="flex flex-col gap-2"
                  >
                    <textarea
                      rows={2}
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      placeholder={t("tasks.commentPlaceholder")}
                      className="w-full rounded-lg border border-border-default bg-bg-primary p-2.5 text-xs text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1">
                        {users.slice(0, 4).map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setCommentBody((prev) => `${prev}${prev ? " " : ""}@${u.email} `)
                            }
                            className="rounded bg-bg-secondary px-1.5 py-0.5 text-[11px] text-text-secondary hover:text-brand-600 cursor-pointer"
                          >
                            @{u.displayName}
                          </button>
                        ))}
                      </div>
                      <Button
                        size="sm"
                        type="submit"
                        disabled={!commentBody.trim()}
                        leftIcon={<Send className="h-3.5 w-3.5" />}
                      >
                        {t("tasks.postComment")}
                      </Button>
                    </div>
                  </form>
                ) : null}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
