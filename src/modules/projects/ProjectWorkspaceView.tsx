import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Bookmark,
  Calendar as CalendarIcon,
  Columns3,
  Copy,
  Download,
  GanttChartSquare,
  List,
  ListChecks,
  MapPin,
  MessageSquare,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  SlidersHorizontal,
  Table2,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type CustomField,
  type CustomFieldType,
  type ProjectStatus,
  type SavedView,
  type StatusCategory,
  type TaskPriority,
  type TaskSummary,
} from "@core/ipc/client";
import { useWorkspaceNavStore, type ProjectTab } from "@core/navigation/useWorkspaceNavStore";
import { ImportExportModal } from "@modules/audit-export";
import { ChatView } from "@modules/chat";
import { TaskDetailDrawer } from "@modules/tasks";
import {
  CalendarView,
  DashboardView,
  DEFAULT_TASK_FILTERS,
  filterAndSortTasks,
  GanttView,
  KanbanView,
  ListView,
  MindMapView,
  PlanView,
  TableView,
  TeamView,
  WorkloadView,
  type TaskFilterState,
} from "@modules/views";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ColorPicker,
  HelpTip,
  Input,
  Modal,
  Select,
  requestDeleteConfirmation,
} from "@shared/index";

const FIELD_TYPES: CustomFieldType[] = [
  "text",
  "number",
  "date",
  "select",
  "checkbox",
  "user",
  "url",
  "currency",
];

export function ProjectWorkspaceView({
  projectId,
  activeTab,
}: {
  projectId: string;
  activeTab: ProjectTab;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const setProjectTab = useWorkspaceNavStore((s) => s.setProjectTab);
  const openProject = useWorkspaceNavStore((s) => s.openProject);
  const activeTaskId = useWorkspaceNavStore((s) => s.activeTaskId);
  const openTask = useWorkspaceNavStore((s) => s.openTask);
  const goHome = useWorkspaceNavStore((s) => s.goHome);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filtres & Vues sauvegardées
  const [filters, setFilters] = useState<TaskFilterState>(DEFAULT_TASK_FILTERS);
  const [saveViewOpen, setSaveViewOpen] = useState(false);
  const [saveViewName, setSaveViewName] = useState("");
  const [saveViewShared, setSaveViewShared] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  // Modale Paramètres projet (roue crantée : Statuts / Champs custom — droits centralisés dans Admin)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<"statuses" | "fields">("statuses");

  // Modale Édition projet (nom, description, couleur, 3 dates)
  const [editProjectOpen, setEditProjectOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editColor, setEditColor] = useState("#6366F1");
  const [editStartDate, setEditStartDate] = useState("");
  const [editDueDate, setEditDueDate] = useState("");
  const [editEndDate, setEditEndDate] = useState("");
  const [editProjectError, setEditProjectError] = useState<string | null>(null);

  // Ajout / Édition statut
  const [editingStatus, setEditingStatus] = useState<ProjectStatus | null>(null);
  const [statusName, setStatusName] = useState("");
  const [statusColor, setStatusColor] = useState("#3B82F6");
  const [statusCategory, setStatusCategory] = useState<StatusCategory>("in_progress");

  // Ajout / Édition champ personnalisé
  const [editingField, setEditingField] = useState<CustomField | null>(null);
  const [fieldName, setFieldName] = useState("");
  const [fieldType, setFieldType] = useState<CustomFieldType>("text");
  const [fieldOptions, setFieldOptions] = useState("");
  const [fieldRequired, setFieldRequired] = useState(false);

  // Modal clone rapide si template
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneName, setCloneName] = useState("");
  const [cloneSpaceId, setCloneSpaceId] = useState("");
  const [cloneStartDate, setCloneStartDate] = useState("");

  const detailsQuery = useQuery({
    queryKey: ["project", projectId, "details"],
    queryFn: () => ipcClient.getProjectDetails(projectId),
  });

  const tasksQuery = useQuery({
    queryKey: ["project", projectId, "tasks"],
    queryFn: () => ipcClient.listProjectTasks(projectId),
  });

  const allTasksQuery = useQuery({
    queryKey: ["project", projectId, "allTasks"],
    queryFn: () => ipcClient.listProjectAllTasks(projectId),
  });

  const depsQuery = useQuery({
    queryKey: ["project", projectId, "dependencies"],
    queryFn: () => ipcClient.listProjectDependencies(projectId),
  });

  const savedViewsQuery = useQuery({
    queryKey: ["project", projectId, "savedViews"],
    queryFn: () => ipcClient.listSavedViews(projectId),
  });

  const spaceId = detailsQuery.data?.project.spaceId;

  const tagsQuery = useQuery({
    queryKey: ["space", spaceId, "tags"],
    queryFn: () => ipcClient.listSpaceTags(spaceId!),
    enabled: Boolean(spaceId),
  });

  const directoryQuery = useQuery({
    queryKey: ["directory", "users"],
    queryFn: () => ipcClient.listDirectoryUsers(),
  });

  const treeQuery = useQuery({
    queryKey: ["workspace", "tree"],
    queryFn: () => ipcClient.getWorkspaceTree(true),
  });

  const invalidateProject = () => {
    void qc.invalidateQueries({ queryKey: ["project", projectId, "details"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "tasks"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "allTasks"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "dependencies"] });
    void qc.invalidateQueries({ queryKey: ["project", projectId, "savedViews"] });
    void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
  };

  const createTaskMut = useMutation({
    mutationFn: (vars: {
      title: string;
      statusId?: string;
      dueDate?: string;
      parentTaskId?: string | null;
      assigneeId?: string | null;
    }) =>
      ipcClient.createTask({
        projectId,
        title: vars.title,
        statusId: vars.statusId,
        dueDate: vars.dueDate,
        parentTaskId: vars.parentTaskId ?? null,
        assigneeId: vars.assigneeId ?? null,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const reparentTaskMut = useMutation({
    mutationFn: (vars: { taskId: string; newParentId: string | null }) =>
      ipcClient.reparentTask(vars.taskId, vars.newParentId),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const addDependencyMut = useMutation({
    mutationFn: (vars: { taskId: string; dependsOnTaskId: string }) =>
      ipcClient.addTaskDependency(vars.taskId, vars.dependsOnTaskId),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteDependencyMut = useMutation({
    mutationFn: (dependencyId: string) => ipcClient.deleteTaskDependency(dependencyId),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const updateTaskMut = useMutation({
    mutationFn: (vars: {
      task: TaskSummary;
      patch: Partial<{
        title: string;
        statusId: string;
        priority: TaskPriority;
        assigneeId: string | null;
        startDate: string | null;
        dueDate: string | null;
      }>;
    }) =>
      ipcClient.updateTask({
        taskId: vars.task.id,
        statusId: vars.patch.statusId ?? vars.task.statusId,
        title: vars.patch.title ?? vars.task.title,
        description: vars.task.description,
        priority: vars.patch.priority ?? vars.task.priority,
        assigneeId:
          vars.patch.assigneeId !== undefined ? vars.patch.assigneeId : vars.task.assigneeId,
        startDate:
          vars.patch.startDate !== undefined ? vars.patch.startDate : vars.task.startDate,
        dueDate: vars.patch.dueDate !== undefined ? vars.patch.dueDate : vars.task.dueDate,
        estimatedMinutes: vars.task.estimatedMinutes,
        position: vars.task.position,
        isMilestone: vars.task.isMilestone,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const moveTaskMut = useMutation({
    mutationFn: (vars: { taskId: string; statusId: string; position: number }) =>
      ipcClient.moveTask(vars),
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: ["project", projectId, "tasks"] });
      await qc.cancelQueries({ queryKey: ["project", projectId, "allTasks"] });
      const applyOptimisticMove = (old: TaskSummary[] | undefined) => {
        if (!old) return old;
        const moving = old.find((tk) => tk.id === vars.taskId);
        if (!moving) return old;
        const othersInTarget = old
          .filter(
            (tk) =>
              tk.id !== vars.taskId &&
              tk.statusId === vars.statusId &&
              tk.parentTaskId === moving.parentTaskId,
          )
          .sort((a, b) => a.position - b.position);
        const insertIdx = Math.max(0, Math.min(vars.position, othersInTarget.length));
        const nextOrder = [...othersInTarget];
        nextOrder.splice(insertIdx, 0, { ...moving, statusId: vars.statusId });
        const posById = new Map(nextOrder.map((tk, idx) => [tk.id, idx]));
        return old.map((tk) => {
          if (tk.id === vars.taskId) {
            return { ...tk, statusId: vars.statusId, position: posById.get(tk.id) ?? insertIdx };
          }
          if (posById.has(tk.id)) {
            return { ...tk, position: posById.get(tk.id)! };
          }
          return tk;
        });
      };
      qc.setQueryData<TaskSummary[]>(["project", projectId, "tasks"], applyOptimisticMove);
      qc.setQueryData<TaskSummary[]>(["project", projectId, "allTasks"], applyOptimisticMove);
    },
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => {
      setErrorMsg(extractErrorMessage(err));
      invalidateProject();
    },
  });

  const bulkDeleteTasksMut = useMutation({
    mutationFn: async (taskIds: string[]) => {
      const selectedSet = new Set(taskIds);
      const pool = allTasksQuery.data ?? tasksQuery.data ?? [];
      // Si un parent et ses sous-tâches sont sélectionnés ensemble, supprimer le parent suffit (cascade SQL)
      const rootSelectedIds = taskIds.filter((id) => {
        const tk = pool.find((x) => x.id === id);
        return !tk?.parentTaskId || !selectedSet.has(tk.parentTaskId);
      });
      for (const id of rootSelectedIds) {
        await ipcClient.deleteTask(id);
      }
    },
    onSuccess: (_data, taskIds) => {
      setErrorMsg(null);
      if (activeTaskId && taskIds.includes(activeTaskId)) {
        openTask(null);
      }
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const reorderTasksMut = useMutation({
    mutationFn: async (orderedTasks: TaskSummary[]) => {
      for (let i = 0; i < orderedTasks.length; i += 1) {
        const tk = orderedTasks[i]!;
        if (tk.position !== i) {
          await ipcClient.updateTask({
            taskId: tk.id,
            statusId: tk.statusId,
            title: tk.title,
            description: tk.description,
            priority: tk.priority,
            assigneeId: tk.assigneeId,
            startDate: tk.startDate,
            dueDate: tk.dueDate,
            estimatedMinutes: tk.estimatedMinutes,
            position: i,
            isMilestone: tk.isMilestone,
          });
        }
      }
    },
    onMutate: async (orderedTasks) => {
      await qc.cancelQueries({ queryKey: ["project", projectId, "tasks"] });
      await qc.cancelQueries({ queryKey: ["project", projectId, "allTasks"] });
      const posMap = new Map(orderedTasks.map((tk, idx) => [tk.id, idx]));
      const patchList = (old: TaskSummary[] | undefined) =>
        old
          ? old
              .map((tk) => (posMap.has(tk.id) ? { ...tk, position: posMap.get(tk.id)! } : tk))
              .sort((a, b) => a.position - b.position)
          : old;
      qc.setQueryData<TaskSummary[]>(["project", projectId, "tasks"], patchList);
      qc.setQueryData<TaskSummary[]>(["project", projectId, "allTasks"], patchList);
    },
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => {
      setErrorMsg(extractErrorMessage(err));
      invalidateProject();
    },
  });

  const createSavedViewMut = useMutation({
    mutationFn: () =>
      ipcClient.createSavedView({
        projectId,
        name: saveViewName,
        viewType: activeTab === "kanban" ? "kanban" : "list",
        filtersJson: JSON.stringify(filters),
        isShared: saveViewShared,
      }),
    onSuccess: () => {
      setSaveViewOpen(false);
      setSaveViewName("");
      setSaveViewShared(false);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteSavedViewMut = useMutation({
    mutationFn: (viewId: string) => ipcClient.deleteSavedView(viewId),
    onSuccess: () => invalidateProject(),
  });

  const saveStatusMut = useMutation({
    mutationFn: () =>
      editingStatus
        ? ipcClient.updateProjectStatus({
            statusId: editingStatus.id,
            name: statusName,
            color: statusColor,
            category: statusCategory,
            position: editingStatus.position,
          })
        : ipcClient.createProjectStatus({
            projectId,
            name: statusName,
            color: statusColor,
            category: statusCategory,
          }),
    onSuccess: () => {
      setErrorMsg(null);
      setEditingStatus(null);
      setStatusName("");
      setStatusColor("#3B82F6");
      setStatusCategory("in_progress");
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const reorderStatusesMut = useMutation({
    mutationFn: (orderedIds: string[]) => ipcClient.reorderProjectStatuses(projectId, orderedIds),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteStatusMut = useMutation({
    mutationFn: (statusId: string) => ipcClient.deleteProjectStatus(statusId),
    onSuccess: () => {
      setErrorMsg(null);
      if (editingStatus && deleteStatusMut.variables === editingStatus.id) {
        setEditingStatus(null);
        setStatusName("");
      }
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const saveFieldMut = useMutation({
    mutationFn: () => {
      const parsedOptions = fieldOptions
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (editingField) {
        return ipcClient.updateCustomField({
          fieldId: editingField.id,
          name: fieldName,
          options: editingField.fieldType === "select" ? parsedOptions : editingField.options,
          isRequired: fieldRequired,
          position: editingField.position,
        });
      }
      return ipcClient.createCustomField({
        projectId,
        name: fieldName,
        fieldType,
        options: fieldType === "select" ? parsedOptions : [],
        isRequired: fieldRequired,
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      setEditingField(null);
      setFieldName("");
      setFieldType("text");
      setFieldOptions("");
      setFieldRequired(false);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteFieldMut = useMutation({
    mutationFn: (fieldId: string) => ipcClient.deleteCustomField(fieldId),
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteProjectMut = useMutation({
    mutationFn: () => ipcClient.deleteProject(projectId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      void qc.invalidateQueries({ queryKey: ["projects", "templates"] });
      goHome();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const moveProjectFolderMut = useMutation({
    mutationFn: (folderId: string | null) => {
      const p = detailsQuery.data!.project;
      return ipcClient.updateProject({
        projectId: p.id,
        folderId,
        name: p.name,
        description: p.description,
        color: p.color,
        icon: p.icon,
        isTemplate: p.isTemplate,
        startDate: p.startDate,
        dueDate: p.dueDate,
        endDate: p.endDate,
      });
    },
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const cloneMut = useMutation({
    mutationFn: () =>
      ipcClient.cloneTemplate({
        templateId: projectId,
        targetSpaceId: cloneSpaceId || detailsQuery.data!.project.spaceId,
        newName: cloneName,
        newStartDate: cloneStartDate || null,
      }),
    onSuccess: (created) => {
      setCloneOpen(false);
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      openProject(created.id, "list");
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const editProjectMut = useMutation({
    mutationFn: () => {
      const p = detailsQuery.data?.project;
      if (!p) throw new Error("Projet introuvable.");
      return ipcClient.updateProject({
        projectId: p.id,
        folderId: p.folderId,
        name: editName.trim(),
        description: editDesc,
        color: editColor,
        icon: p.icon,
        isTemplate: p.isTemplate,
        startDate: editStartDate || null,
        dueDate: editDueDate || null,
        endDate: editEndDate || null,
      });
    },
    onSuccess: () => {
      setEditProjectOpen(false);
      setEditProjectError(null);
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setEditProjectError(extractErrorMessage(err)),
  });

  const filteredTasks = useMemo(
    () => filterAndSortTasks(tasksQuery.data ?? [], filters),
    [tasksQuery.data, filters],
  );

  // Liste ordonnée des cartes pour les chevrons Précédente / Suivante dans TaskDetailDrawer
  const navigationTaskIds = useMemo(() => {
    if (!activeTaskId) return [];
    const allList = allTasksQuery.data ?? tasksQuery.data ?? [];
    const active = allList.find((tk) => tk.id === activeTaskId);
    if (!active) return filteredTasks.map((tk) => tk.id);
    if (active.parentTaskId) {
      return allList
        .filter((tk) => tk.parentTaskId === active.parentTaskId)
        .sort((a, b) => a.position - b.position)
        .map((tk) => tk.id);
    }
    if (activeTab === "kanban") {
      return filteredTasks
        .filter((tk) => tk.statusId === active.statusId)
        .sort((a, b) => a.position - b.position)
        .map((tk) => tk.id);
    }
    if (activeTab === "list") {
      if (filters.groupBy === "status") {
        return filteredTasks
          .filter((tk) => tk.statusId === active.statusId)
          .map((tk) => tk.id);
      }
      if (filters.groupBy === "priority") {
        return filteredTasks
          .filter((tk) => tk.priority === active.priority)
          .map((tk) => tk.id);
      }
    }
    return filteredTasks.map((tk) => tk.id);
  }, [activeTaskId, activeTab, allTasksQuery.data, tasksQuery.data, filteredTasks, filters.groupBy]);

  if (detailsQuery.isPending) {
    return <div className="p-6 text-sm text-text-secondary">{t("common.loading")}</div>;
  }

  if (!detailsQuery.data) {
    return (
      <div className="p-6 text-sm text-status-danger">
        {detailsQuery.error ? extractErrorMessage(detailsQuery.error) : t("common.empty")}
      </div>
    );
  }

  const { project, statuses, customFields } = detailsQuery.data;
  const allTasks = allTasksQuery.data ?? tasksQuery.data ?? [];
  const canManage = project.effectiveRole === "ADMIN";
  const canWrite = project.effectiveRole === "ADMIN" || project.effectiveRole === "CONTRIBUTOR";
  const adminSpaces = (treeQuery.data ?? []).filter((n) => n.space.effectiveRole === "ADMIN");
  const parentSpaceFolders =
    (treeQuery.data ?? []).find((n) => n.space.id === project.spaceId)?.folders ?? [];
  const users = directoryQuery.data ?? [];

  const moveStatus = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= statuses.length) return;
    const ids = statuses.map((s) => s.id);
    const current = ids[index]!;
    ids[index] = ids[target]!;
    ids[target] = current;
    reorderStatusesMut.mutate(ids);
  };

  const applySavedView = (view: SavedView) => {
    try {
      const parsed = JSON.parse(view.filtersJson) as Partial<TaskFilterState>;
      setFilters({ ...DEFAULT_TASK_FILTERS, ...parsed });
      if (view.viewType === "kanban" || view.viewType === "list") {
        setProjectTab(view.viewType);
      }
    } catch {
      // ignore invalid JSON
    }
  };

  const isTaskView =
    activeTab === "list" ||
    activeTab === "table" ||
    activeTab === "kanban" ||
    activeTab === "gantt" ||
    activeTab === "calendar" ||
    activeTab === "team" ||
    activeTab === "plan";

  const isListFrozenLayout = activeTab === "list";

  const projectTopChrome = (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span
            className="mt-1.5 h-4 w-4 shrink-0 rounded-full"
            style={{ backgroundColor: project.color }}
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">{project.name}</h1>
              {canManage ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditName(project.name);
                    setEditDesc(project.description);
                    setEditColor(project.color);
                    setEditStartDate(project.startDate ?? "");
                    setEditDueDate(project.dueDate ?? "");
                    setEditEndDate(project.endDate ?? "");
                    setEditProjectError(null);
                    setEditProjectOpen(true);
                  }}
                  aria-label={t("projects.editTitle")}
                  title={t("projects.editTitle")}
                  className="rounded-md p-1 text-text-muted transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              ) : null}
              {project.isTemplate ? (
                <Badge variant="brand">{t("projects.templateBadge")}</Badge>
              ) : null}
              <Badge variant="neutral">{t(`roles.${project.effectiveRole}`)}</Badge>
            </div>
            {project.description ? (
              <p className="mt-0.5 text-sm text-text-secondary">{project.description}</p>
            ) : null}
            {project.startDate || project.dueDate || project.endDate ? (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-text-muted">
                <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                {project.startDate ? (
                  <span>
                    {t("projects.startDate")} : <strong>{project.startDate}</strong>
                  </span>
                ) : null}
                {project.dueDate ? (
                  <span>
                    · {t("projects.dueDate")} : <strong>{project.dueDate}</strong>
                  </span>
                ) : null}
                {project.endDate ? (
                  <span
                    className={
                      project.dueDate && project.endDate > project.dueDate
                        ? "text-status-danger"
                        : project.dueDate && project.endDate <= project.dueDate
                          ? "text-status-success"
                          : ""
                    }
                  >
                    · {t("projects.endDate")} : <strong>{project.endDate}</strong>
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManage && parentSpaceFolders.length > 0 ? (
            <select
              aria-label={t("spaces.moveToFolder")}
              value={project.folderId ?? ""}
              onChange={(e) => moveProjectFolderMut.mutate(e.target.value || null)}
              className="h-8 rounded-lg border border-border-default bg-bg-elevated px-2.5 text-xs text-text-primary"
            >
              <option value="">{t("spaces.noFolder")}</option>
              {parentSpaceFolders.map((f) => (
                <option key={f.id} value={f.id}>
                  📁 {f.name}
                </option>
              ))}
            </select>
          ) : null}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setExportOpen(true)}
            leftIcon={<Download className="h-3.5 w-3.5" />}
          >
            {t("export.button")}
          </Button>
          {project.isTemplate && adminSpaces.length > 0 ? (
            <Button
              size="sm"
              onClick={() => {
                setCloneName(`${project.name} — Copie`);
                setCloneSpaceId(adminSpaces[0]?.space.id ?? project.spaceId);
                setCloneOpen(true);
              }}
              leftIcon={<Copy className="h-3.5 w-3.5" />}
            >
              {t("projects.useTemplate")}
            </Button>
          ) : null}
          {canManage ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                requestDeleteConfirmation({
                  itemLabel: project.name,
                  entityType: t("confirmDelete.types.project"),
                  details: t("confirmDelete.details.project"),
                  onConfirm: () => deleteProjectMut.mutate(),
                })
              }
              leftIcon={<Trash2 className="h-3.5 w-3.5 text-status-danger" />}
            >
              {t("common.delete")}
            </Button>
          ) : null}
        </div>
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-1 border-b border-border-default">
        {(
          [
            ["dashboard", BarChart3, "projects.tabs.dashboard"],
            ["list", List, "projects.tabs.list"],
            ["table", Table2, "projects.tabs.table"],
            ["kanban", Columns3, "projects.tabs.kanban"],
            ["gantt", GanttChartSquare, "projects.tabs.gantt"],
            ["calendar", CalendarIcon, "projects.tabs.calendar"],
            ["mindmap", Network, "projects.tabs.mindmap"],
            ["team", UserCheck, "projects.tabs.team"],
            ["plan", MapPin, "projects.tabs.plan"],
            ["workload", Users, "projects.tabs.workload"],
            ["chat", MessageSquare, "projects.tabs.chat"],
          ] as const
        ).map(([id, Icon, labelKey]) => (
          <button
            key={id}
            type="button"
            onClick={() => setProjectTab(id)}
            className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
              activeTab === id
                ? "border-brand-600 text-brand-600 dark:text-brand-500"
                : "border-transparent text-text-secondary hover:text-text-primary"
            }`}
          >
            <Icon className="h-4 w-4" />
            {t(labelKey)}
          </button>
        ))}

        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          aria-label={t("projects.settingsTitle")}
          title={t("projects.settingsTitle")}
          className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
        >
          <Settings className="h-4 w-4" />
          <span className="hidden sm:inline">{t("projects.settingsButton")}</span>
        </button>
      </div>

      {isTaskView ? (
        <div className="flex flex-col gap-3 rounded-xl border border-border-default bg-bg-elevated p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={filters.search}
              onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
              placeholder={t("tasks.filterSearch")}
              className="h-8 w-48 text-xs"
            />
            <select
              aria-label={t("tasks.status")}
              value={filters.statusId}
              onChange={(e) => setFilters((f) => ({ ...f, statusId: e.target.value }))}
              className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
            >
              <option value="">{t("tasks.allStatuses")}</option>
              {statuses.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select
              aria-label={t("tasks.priority")}
              value={filters.priority}
              onChange={(e) =>
                setFilters((f) => ({ ...f, priority: e.target.value as "" | TaskPriority }))
              }
              className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
            >
              <option value="">{t("tasks.allPriorities")}</option>
              <option value="urgent">{t("tasks.priorities.urgent")}</option>
              <option value="high">{t("tasks.priorities.high")}</option>
              <option value="normal">{t("tasks.priorities.normal")}</option>
              <option value="low">{t("tasks.priorities.low")}</option>
            </select>
            <select
              aria-label={t("tasks.assignee")}
              value={filters.assigneeId}
              onChange={(e) => setFilters((f) => ({ ...f, assigneeId: e.target.value }))}
              className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
            >
              <option value="">{t("tasks.allAssignees")}</option>
              <option value="__unassigned__">{t("tasks.unassigned")}</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.displayName}
                </option>
              ))}
            </select>
            {(tagsQuery.data ?? []).length > 0 ? (
              <select
                aria-label={t("tasks.tags")}
                value={filters.tagId}
                onChange={(e) => setFilters((f) => ({ ...f, tagId: e.target.value }))}
                className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
              >
                <option value="">{t("tasks.allTags")}</option>
                {(tagsQuery.data ?? []).map((tg) => (
                  <option key={tg.id} value={tg.id}>
                    #{tg.name}
                  </option>
                ))}
              </select>
            ) : null}

            {activeTab === "list" ? (
              <>
                <select
                  aria-label={t("tasks.groupBy")}
                  value={filters.groupBy}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      groupBy: e.target.value as TaskFilterState["groupBy"],
                    }))
                  }
                  className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
                >
                  <option value="status">
                    {t("tasks.groupBy")}: {t("tasks.groupStatus")}
                  </option>
                  <option value="priority">
                    {t("tasks.groupBy")}: {t("tasks.groupPriority")}
                  </option>
                  <option value="none">
                    {t("tasks.groupBy")}: {t("tasks.groupNone")}
                  </option>
                </select>
                <select
                  aria-label={t("tasks.sortBy")}
                  value={filters.sortBy}
                  onChange={(e) =>
                    setFilters((f) => ({
                      ...f,
                      sortBy: e.target.value as TaskFilterState["sortBy"],
                    }))
                  }
                  className="h-8 rounded-lg border border-border-default bg-bg-primary px-2 text-xs"
                >
                  <option value="position">
                    {t("tasks.sortBy")}: {t("tasks.sortPosition")}
                  </option>
                  <option value="dueDate">
                    {t("tasks.sortBy")}: {t("tasks.sortDueDate")}
                  </option>
                  <option value="priority">
                    {t("tasks.sortBy")}: {t("tasks.sortPriority")}
                  </option>
                  <option value="title">
                    {t("tasks.sortBy")}: {t("tasks.sortTitle")}
                  </option>
                </select>
              </>
            ) : null}

            <Button
              size="sm"
              variant="ghost"
              onClick={() => setFilters(DEFAULT_TASK_FILTERS)}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            >
              {t("tasks.resetFilters")}
            </Button>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => setSaveViewOpen(true)}
              leftIcon={<Bookmark className="h-3.5 w-3.5" />}
            >
              {t("tasks.saveView")}
            </Button>
          </div>

          {(savedViewsQuery.data ?? []).length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-border-default pt-2">
              <span className="text-[11px] font-medium text-text-muted">
                {t("tasks.savedViews")} :
              </span>
              {(savedViewsQuery.data ?? []).map((sv) => (
                <span
                  key={sv.id}
                  className="inline-flex items-center gap-1 rounded-full border border-border-default bg-bg-primary px-2.5 py-0.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => applySavedView(sv)}
                    className="font-medium hover:text-brand-600 cursor-pointer"
                  >
                    {sv.name}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      requestDeleteConfirmation({
                        itemLabel: sv.name,
                        entityType: t("confirmDelete.types.savedView"),
                        onConfirm: () => deleteSavedViewMut.mutate(sv.id),
                      })
                    }
                    aria-label={t("common.delete")}
                    className="text-text-muted hover:text-status-danger cursor-pointer"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );

  return (
    <div
      className={
        isListFrozenLayout
          ? "mx-auto flex w-full max-w-7xl flex-col px-6 pb-6"
          : "mx-auto flex w-full max-w-7xl flex-col gap-5 p-6"
      }
    >
      {!isListFrozenLayout ? projectTopChrome : null}

      {activeTab === "dashboard" ? (
        <DashboardView
          projectId={projectId}
          project={project}
          tasks={tasksQuery.data ?? []}
          allTasks={allTasks}
          statuses={statuses}
          users={users}
          onSelectTask={(id) => openTask(id)}
        />
      ) : null}

      {activeTab === "list" ? (
        <ListView
          tasks={filteredTasks}
          allTasks={allTasks}
          statuses={statuses}
          customFields={customFields}
          users={users}
          filters={filters}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onQuickCreate={(title, statusId) => createTaskMut.mutate({ title, statusId })}
          onInlineUpdate={(task, patch) => updateTaskMut.mutate({ task, patch })}
          frozenTopContent={projectTopChrome}
        />
      ) : null}

      {activeTab === "table" ? (
        <TableView
          project={project}
          tasks={filteredTasks}
          allTasks={allTasks}
          statuses={statuses}
          customFields={customFields}
          users={users}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onQuickCreate={(title, statusId) => createTaskMut.mutate({ title, statusId })}
          onInlineUpdate={(task, patch) => updateTaskMut.mutate({ task, patch })}
          onBulkDelete={(taskIds) => bulkDeleteTasksMut.mutateAsync(taskIds)}
        />
      ) : null}

      {activeTab === "kanban" ? (
        <KanbanView
          tasks={filteredTasks}
          allTasks={allTasks}
          statuses={statuses}
          users={users}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onQuickCreate={(title, statusId) => createTaskMut.mutate({ title, statusId })}
          onMoveTask={(taskId, statusId, position) =>
            moveTaskMut.mutate({ taskId, statusId, position })
          }
          onInlineUpdate={(task, patch) => updateTaskMut.mutate({ task, patch })}
        />
      ) : null}

      {activeTab === "gantt" ? (
        <GanttView
          tasks={filteredTasks}
          allTasks={allTasks}
          statuses={statuses}
          dependencies={depsQuery.data ?? []}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onUpdateDates={(task, startDate, dueDate) =>
            updateTaskMut.mutate({ task, patch: { startDate, dueDate } })
          }
          onAddDependency={(taskId, dependsOnTaskId) =>
            addDependencyMut.mutate({ taskId, dependsOnTaskId })
          }
          onDeleteDependency={(depId) => deleteDependencyMut.mutate(depId)}
          onReorderTasks={(orderedTasks) => reorderTasksMut.mutate(orderedTasks)}
        />
      ) : null}

      {activeTab === "calendar" ? (
        <CalendarView
          tasks={filteredTasks}
          allTasks={allTasks}
          statuses={statuses}
          users={users}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onRescheduleTask={(task, dueDate) =>
            updateTaskMut.mutate({ task, patch: { dueDate } })
          }
          onCreateTaskOnDate={(title, dueDate) =>
            createTaskMut.mutate({ title, dueDate })
          }
        />
      ) : null}

      {activeTab === "mindmap" ? (
        <MindMapView
          project={project}
          allTasks={allTasks}
          statuses={statuses}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onCreateTask={(title, parentTaskId) =>
            createTaskMut.mutate({ title, parentTaskId })
          }
          onReparentTask={(taskId, newParentId) =>
            reparentTaskMut.mutate({ taskId, newParentId })
          }
        />
      ) : null}

      {activeTab === "team" ? (
        <TeamView
          tasks={filteredTasks}
          allTasks={allTasks}
          statuses={statuses}
          users={users}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onReassignTask={(task, assigneeId) =>
            updateTaskMut.mutate({ task, patch: { assigneeId } })
          }
          onQuickCreateForUser={(title, assigneeId) =>
            createTaskMut.mutate({ title, assigneeId })
          }
        />
      ) : null}

      {activeTab === "plan" ? (
        <PlanView
          projectId={projectId}
          tasks={filteredTasks}
          allTasks={allTasks}
          statuses={statuses}
          customFields={customFields}
          users={users}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
        />
      ) : null}

      {activeTab === "workload" ? (
        <WorkloadView
          projectId={project.id}
          tasks={tasksQuery.data ?? []}
          allTasks={allTasks}
          users={users}
          canWrite={canWrite}
          canManage={canManage}
          onSelectTask={(id) => openTask(id)}
        />
      ) : null}

      {activeTab === "chat" ? (
        <ChatView
          spaceId={project.spaceId}
          projectId={project.id}
          users={users}
          canPost={canWrite}
          canManage={canManage}
        />
      ) : null}

      <Modal
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          setEditingStatus(null);
          setEditingField(null);
        }}
        title={`${t("projects.settingsTitle")} — ${project.name}`}
        description={t("projects.settingsSubtitle")}
        maxWidthClass="max-w-5xl"
        bodyClassName="p-0"
      >
        <div className="flex min-h-[460px] flex-col md:flex-row">
          <nav
            aria-label={t("projects.settingsTitle")}
            className="flex shrink-0 flex-row gap-1 border-b border-border-default bg-bg-primary/60 p-3 md:w-56 md:flex-col md:border-r md:border-b-0"
          >
            {(
              [
                ["statuses", ListChecks, "projects.tabs.statuses"],
                ["fields", SlidersHorizontal, "projects.tabs.fields"],
              ] as const
            ).map(([secId, Icon, labelKey]) => (
              <button
                key={secId}
                type="button"
                onClick={() => setSettingsSection(secId)}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors cursor-pointer ${
                  settingsSection === secId
                    ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                    : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{t(labelKey)}</span>
              </button>
            ))}
          </nav>

          <div className="min-w-0 flex-1 overflow-y-auto p-5">
            {settingsSection === "statuses" ? (
              <div className="grid gap-5 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-1.5 text-base">
                      {t("projects.statuses.title")}
                      <HelpTip
                        title={t("help.statuses.title")}
                        content={t("help.statuses.content")}
                        bullets={[t("help.statuses.bullet1"), t("help.statuses.bullet2")]}
                      />
                    </CardTitle>
                    <CardDescription>{t("projects.statuses.subtitle")}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <ul className="flex flex-col gap-2">
                      {statuses.map((st, idx) => {
                        const isEditing = editingStatus?.id === st.id;
                        return (
                          <li
                            key={st.id}
                            className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                              isEditing
                                ? "border-brand-500 bg-brand-50/40"
                                : "border-border-default bg-bg-primary"
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <span
                                className="h-3.5 w-3.5 rounded-full"
                                style={{ backgroundColor: st.color }}
                              />
                              <span className="text-sm font-medium">{st.name}</span>
                              <Badge variant="neutral">
                                {t(`projects.statuses.categories.${st.category}`)}
                              </Badge>
                            </div>
                            {canManage ? (
                              <div className="flex items-center gap-1">
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={t("common.edit")}
                                  onClick={() => {
                                    setEditingStatus(st);
                                    setStatusName(st.name);
                                    setStatusColor(st.color);
                                    setStatusCategory(st.category);
                                  }}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={t("projects.statuses.moveUp")}
                                  disabled={idx === 0}
                                  onClick={() => moveStatus(idx, -1)}
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={t("projects.statuses.moveDown")}
                                  disabled={idx === statuses.length - 1}
                                  onClick={() => moveStatus(idx, 1)}
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={statuses.length <= 1}
                                  onClick={() =>
                                    requestDeleteConfirmation({
                                      itemLabel: st.name,
                                      entityType: t("confirmDelete.types.status"),
                                      onConfirm: () => deleteStatusMut.mutate(st.id),
                                    })
                                  }
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                                </Button>
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </CardContent>
                </Card>

                {canManage ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">
                        {editingStatus
                          ? t("projects.statuses.editTitle")
                          : t("projects.statuses.addTitle")}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <form
                        onSubmit={(e: FormEvent) => {
                          e.preventDefault();
                          saveStatusMut.mutate();
                        }}
                        className="flex flex-col gap-4"
                      >
                        <Input
                          id="new-status-name"
                          label={t("common.name")}
                          placeholder={t("projects.statuses.namePlaceholder")}
                          value={statusName}
                          onChange={(e) => setStatusName(e.target.value)}
                          required
                        />
                        <Select
                          id="new-status-cat"
                          label={t("projects.statuses.category")}
                          value={statusCategory}
                          onChange={(e) => setStatusCategory(e.target.value as StatusCategory)}
                        >
                          <option value="todo">{t("projects.statuses.categories.todo")}</option>
                          <option value="in_progress">
                            {t("projects.statuses.categories.in_progress")}
                          </option>
                          <option value="done">{t("projects.statuses.categories.done")}</option>
                        </Select>
                        <ColorPicker
                          label={t("common.color")}
                          value={statusColor}
                          onChange={setStatusColor}
                          compact
                        />
                        <div className="flex items-center gap-2">
                          <Button
                            type="submit"
                            className="flex-1"
                            disabled={saveStatusMut.isPending}
                            leftIcon={
                              editingStatus ? (
                                <Pencil className="h-3.5 w-3.5" />
                              ) : (
                                <Plus className="h-4 w-4" />
                              )
                            }
                          >
                            {editingStatus ? t("common.save") : t("common.create")}
                          </Button>
                          {editingStatus ? (
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setEditingStatus(null);
                                setStatusName("");
                                setStatusColor("#3B82F6");
                                setStatusCategory("in_progress");
                              }}
                            >
                              {t("common.cancel")}
                            </Button>
                          ) : null}
                        </div>
                      </form>
                    </CardContent>
                  </Card>
                ) : null}
              </div>
            ) : null}

            {settingsSection === "fields" ? (
              <div className="grid gap-5 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-1.5 text-base">
                      {t("projects.fields.title")}
                      <HelpTip
                        title={t("help.customFields.title")}
                        content={t("help.customFields.content")}
                        bullets={[
                          t("help.customFields.bullet1"),
                          t("help.customFields.bullet2"),
                        ]}
                      />
                    </CardTitle>
                    <CardDescription>{t("projects.fields.subtitle")}</CardDescription>
                  </CardHeader>
                  <CardContent>
                    {customFields.length === 0 ? (
                      <p className="text-xs text-text-muted">{t("common.empty")}</p>
                    ) : (
                      <ul className="flex flex-col gap-2">
                        {customFields.map((field) => {
                          const isEditing = editingField?.id === field.id;
                          return (
                            <li
                              key={field.id}
                              className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 ${
                                isEditing
                                  ? "border-brand-500 bg-brand-50/40"
                                  : "border-border-default bg-bg-primary"
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium">{field.name}</span>
                                  <Badge variant="brand">
                                    {t(`projects.fields.types.${field.fieldType}`)}
                                  </Badge>
                                  {field.isRequired ? (
                                    <Badge variant="warning">{t("common.required")}</Badge>
                                  ) : null}
                                </div>
                                {field.options.length > 0 ? (
                                  <p className="mt-1 text-xs text-text-muted">
                                    {field.options.join(" · ")}
                                  </p>
                                ) : null}
                              </div>
                              {canManage ? (
                                <div className="flex items-center gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    aria-label={t("common.edit")}
                                    onClick={() => {
                                      setEditingField(field);
                                      setFieldName(field.name);
                                      setFieldType(field.fieldType);
                                      setFieldOptions(field.options.join(", "));
                                      setFieldRequired(field.isRequired);
                                    }}
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      requestDeleteConfirmation({
                                        itemLabel: field.name,
                                        entityType: t("confirmDelete.types.customField"),
                                        onConfirm: () => deleteFieldMut.mutate(field.id),
                                      })
                                    }
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                                  </Button>
                                </div>
                              ) : null}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                {canManage ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-sm">
                        {editingField
                          ? t("projects.fields.editTitle")
                          : t("projects.fields.addTitle")}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <form
                        onSubmit={(e: FormEvent) => {
                          e.preventDefault();
                          saveFieldMut.mutate();
                        }}
                        className="flex flex-col gap-4"
                      >
                        <Input
                          id="new-field-name"
                          label={t("common.name")}
                          placeholder={t("projects.fields.namePlaceholder")}
                          value={fieldName}
                          onChange={(e) => setFieldName(e.target.value)}
                          required
                        />
                        <Select
                          id="new-field-type"
                          label={t("projects.fields.type")}
                          value={editingField ? editingField.fieldType : fieldType}
                          disabled={Boolean(editingField)}
                          onChange={(e) => setFieldType(e.target.value as CustomFieldType)}
                        >
                          {FIELD_TYPES.map((ft) => (
                            <option key={ft} value={ft}>
                              {t(`projects.fields.types.${ft}`)}
                            </option>
                          ))}
                        </Select>
                        {(editingField ? editingField.fieldType : fieldType) === "select" ? (
                          <Input
                            id="new-field-options"
                            label={t("projects.fields.optionsLabel")}
                            placeholder={t("projects.fields.optionsPlaceholder")}
                            value={fieldOptions}
                            onChange={(e) => setFieldOptions(e.target.value)}
                          />
                        ) : null}
                        <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
                          <input
                            type="checkbox"
                            checked={fieldRequired}
                            onChange={(e) => setFieldRequired(e.target.checked)}
                          />
                          {t("projects.fields.requiredLabel")}
                        </label>
                        <div className="flex items-center gap-2">
                          <Button
                            type="submit"
                            className="flex-1"
                            disabled={saveFieldMut.isPending}
                            leftIcon={
                              editingField ? (
                                <Pencil className="h-3.5 w-3.5" />
                              ) : (
                                <Plus className="h-4 w-4" />
                              )
                            }
                          >
                            {editingField ? t("common.save") : t("common.create")}
                          </Button>
                          {editingField ? (
                            <Button
                              variant="secondary"
                              onClick={() => {
                                setEditingField(null);
                                setFieldName("");
                                setFieldType("text");
                                setFieldOptions("");
                                setFieldRequired(false);
                              }}
                            >
                              {t("common.cancel")}
                            </Button>
                          ) : null}
                        </div>
                      </form>
                    </CardContent>
                  </Card>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </Modal>

      <Modal
        open={editProjectOpen}
        onClose={() => setEditProjectOpen(false)}
        title={t("projects.editTitle")}
        description={t("projects.editSubtitle")}
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            editProjectMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          {editProjectError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{editProjectError}</span>
            </div>
          ) : null}
          <Input
            id="project-header-edit-name"
            label={t("common.name")}
            value={editName}
            onChange={(e) => setEditName(e.target.value)}
            required
            autoFocus
          />
          <Input
            id="project-header-edit-desc"
            label={t("common.description")}
            value={editDesc}
            onChange={(e) => setEditDesc(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-text-secondary">
                {t("projects.datesSection")}
              </span>
              <HelpTip
                title={t("help.projectDates.title")}
                content={t("help.projectDates.content")}
                bullets={[
                  t("help.projectDates.bullet1"),
                  t("help.projectDates.bullet2"),
                  t("help.projectDates.bullet3"),
                ]}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                id="project-header-edit-start"
                type="date"
                label={t("projects.startDate")}
                value={editStartDate}
                onChange={(e) => setEditStartDate(e.target.value)}
              />
              <Input
                id="project-header-edit-due"
                type="date"
                label={t("projects.dueDate")}
                value={editDueDate}
                onChange={(e) => setEditDueDate(e.target.value)}
              />
              <Input
                id="project-header-edit-end"
                type="date"
                label={t("projects.endDate")}
                value={editEndDate}
                onChange={(e) => setEditEndDate(e.target.value)}
              />
            </div>
          </div>
          <ColorPicker label={t("common.color")} value={editColor} onChange={setEditColor} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditProjectOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={editProjectMut.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      {activeTaskId ? (
        <TaskDetailDrawer
          taskId={activeTaskId}
          projectId={project.id}
          spaceId={project.spaceId}
          statuses={statuses}
          customFields={customFields}
          users={users}
          canWrite={canWrite}
          canManage={canManage}
          navigationTaskIds={navigationTaskIds}
          onClose={() => openTask(null)}
          onSelectTask={(id) => openTask(id)}
        />
      ) : null}

      <ImportExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        tasks={allTasks}
        statuses={statuses}
        customFields={customFields}
        users={users}
        canWrite={canWrite}
        canManage={canManage}
        includeDashboardCharts={activeTab === "dashboard"}
      />

      <Modal
        open={saveViewOpen}
        onClose={() => setSaveViewOpen(false)}
        title={t("tasks.saveView")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            createSavedViewMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Input
            id="save-view-name"
            label={t("tasks.savedViewName")}
            value={saveViewName}
            onChange={(e) => setSaveViewName(e.target.value)}
            required
          />
          {canManage ? (
            <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={saveViewShared}
                onChange={(e) => setSaveViewShared(e.target.checked)}
              />
              {t("tasks.shareView")}
            </label>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSaveViewOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={createSavedViewMut.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={cloneOpen}
        onClose={() => setCloneOpen(false)}
        title={t("templates.cloneTitle")}
        description={t("templates.cloneSubtitle")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            cloneMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Input
            id="quick-clone-name"
            label={t("templates.newProjectName")}
            value={cloneName}
            onChange={(e) => setCloneName(e.target.value)}
            required
          />
          <Select
            id="quick-clone-space"
            label={t("templates.targetSpace")}
            value={cloneSpaceId}
            onChange={(e) => setCloneSpaceId(e.target.value)}
          >
            {adminSpaces.map((n) => (
              <option key={n.space.id} value={n.space.id}>
                {n.space.name}
              </option>
            ))}
          </Select>
          <Input
            id="quick-clone-start"
            type="date"
            label={t("templates.newStartDate")}
            value={cloneStartDate}
            onChange={(e) => setCloneStartDate(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCloneOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={cloneMut.isPending}>
              {t("templates.cloneAction")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
