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
  MessageSquare,
  Network,
  Pencil,
  Plus,
  RotateCcw,
  Settings,
  Shield,
  SlidersHorizontal,
  Trash2,
  Users,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type CustomFieldType,
  type SavedView,
  type ScopeRole,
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
  Input,
  Modal,
  Select,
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

  // Modale Paramètres projet (roue crantée : Statuts / Champs custom / Droits RBAC)
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<"statuses" | "fields" | "members">(
    "statuses",
  );

  // Modale Renommage projet
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);

  // Ajout statut
  const [statusName, setStatusName] = useState("");
  const [statusColor, setStatusColor] = useState("#3B82F6");
  const [statusCategory, setStatusCategory] = useState<StatusCategory>("in_progress");

  // Ajout champ personnalisé
  const [fieldName, setFieldName] = useState("");
  const [fieldType, setFieldType] = useState<CustomFieldType>("text");
  const [fieldOptions, setFieldOptions] = useState("");
  const [fieldRequired, setFieldRequired] = useState(false);

  // Surcharge membre projet
  const [memberUserId, setMemberUserId] = useState("");
  const [memberRole, setMemberRole] = useState<ScopeRole>("CONTRIBUTOR");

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
    enabled: activeTab === "mindmap",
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
    }) =>
      ipcClient.createTask({
        projectId,
        title: vars.title,
        statusId: vars.statusId,
        dueDate: vars.dueDate,
        parentTaskId: vars.parentTaskId ?? null,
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
        title: vars.task.title,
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
    onSuccess: () => {
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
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

  const createStatusMut = useMutation({
    mutationFn: () =>
      ipcClient.createProjectStatus({
        projectId,
        name: statusName,
        color: statusColor,
        category: statusCategory,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setStatusName("");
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
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const createFieldMut = useMutation({
    mutationFn: () =>
      ipcClient.createCustomField({
        projectId,
        name: fieldName,
        fieldType,
        options:
          fieldType === "select"
            ? fieldOptions
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
        isRequired: fieldRequired,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFieldName("");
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

  const upsertMemberMut = useMutation({
    mutationFn: (vars: { userId: string; role: ScopeRole }) =>
      ipcClient.upsertProjectMember(projectId, vars.userId, vars.role),
    onSuccess: () => {
      setErrorMsg(null);
      setMemberUserId("");
      invalidateProject();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const removeMemberMut = useMutation({
    mutationFn: (userId: string) => ipcClient.removeProjectMember(projectId, userId),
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

  const renameProjectMut = useMutation({
    mutationFn: (newName: string) => {
      const p = detailsQuery.data?.project;
      if (!p) throw new Error("Projet introuvable.");
      return ipcClient.updateProject({
        projectId: p.id,
        folderId: p.folderId,
        name: newName.trim(),
        description: p.description,
        color: p.color,
        icon: p.icon,
        isTemplate: p.isTemplate,
        startDate: p.startDate,
        dueDate: p.dueDate,
      });
    },
    onSuccess: () => {
      setRenameOpen(false);
      setRenameError(null);
      setErrorMsg(null);
      invalidateProject();
    },
    onError: (err) => setRenameError(extractErrorMessage(err)),
  });

  const filteredTasks = useMemo(
    () => filterAndSortTasks(tasksQuery.data ?? [], filters),
    [tasksQuery.data, filters],
  );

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

  const { project, statuses, customFields, members } = detailsQuery.data;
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
    activeTab === "kanban" ||
    activeTab === "gantt" ||
    activeTab === "calendar";

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-6">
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
                    setRenameValue(project.name);
                    setRenameError(null);
                    setRenameOpen(true);
                  }}
                  aria-label={t("projects.renameTitle")}
                  title={t("projects.renameTitle")}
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
              onClick={() => deleteProjectMut.mutate()}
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
            ["kanban", Columns3, "projects.tabs.kanban"],
            ["gantt", GanttChartSquare, "projects.tabs.gantt"],
            ["calendar", CalendarIcon, "projects.tabs.calendar"],
            ["mindmap", Network, "projects.tabs.mindmap"],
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
                    onClick={() => deleteSavedViewMut.mutate(sv.id)}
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

      {activeTab === "dashboard" ? (
        <DashboardView tasks={tasksQuery.data ?? []} statuses={statuses} users={users} />
      ) : null}

      {activeTab === "list" ? (
        <ListView
          tasks={filteredTasks}
          statuses={statuses}
          customFields={customFields}
          users={users}
          filters={filters}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onQuickCreate={(title, statusId) => createTaskMut.mutate({ title, statusId })}
          onInlineUpdate={(task, patch) => updateTaskMut.mutate({ task, patch })}
        />
      ) : null}

      {activeTab === "kanban" ? (
        <KanbanView
          tasks={filteredTasks}
          statuses={statuses}
          users={users}
          canWrite={canWrite}
          onSelectTask={(id) => openTask(id)}
          onQuickCreate={(title, statusId) => createTaskMut.mutate({ title, statusId })}
          onMoveTask={(taskId, statusId, position) =>
            moveTaskMut.mutate({ taskId, statusId, position })
          }
        />
      ) : null}

      {activeTab === "gantt" ? (
        <GanttView
          tasks={filteredTasks}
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
        />
      ) : null}

      {activeTab === "calendar" ? (
        <CalendarView
          tasks={filteredTasks}
          statuses={statuses}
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
          allTasks={allTasksQuery.data ?? tasksQuery.data ?? []}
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

      {activeTab === "workload" ? (
        <WorkloadView
          tasks={tasksQuery.data ?? []}
          users={users}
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
        onClose={() => setSettingsOpen(false)}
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
                ["members", Shield, "projects.tabs.members"],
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
              <CardTitle className="text-base">{t("projects.statuses.title")}</CardTitle>
              <CardDescription>{t("projects.statuses.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2">
                {statuses.map((st, idx) => (
                  <li
                    key={st.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-primary px-3 py-2.5"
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
                          onClick={() => deleteStatusMut.mutate(st.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{t("projects.statuses.addTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    createStatusMut.mutate();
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
                  />
                  <Button
                    type="submit"
                    disabled={createStatusMut.isPending}
                    leftIcon={<Plus className="h-4 w-4" />}
                  >
                    {t("common.create")}
                  </Button>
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
              <CardTitle className="text-base">{t("projects.fields.title")}</CardTitle>
              <CardDescription>{t("projects.fields.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent>
              {customFields.length === 0 ? (
                <p className="text-xs text-text-muted">{t("common.empty")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {customFields.map((field) => (
                    <li
                      key={field.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-primary px-3 py-2.5"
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
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => deleteFieldMut.mutate(field.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{t("projects.fields.addTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    createFieldMut.mutate();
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
                    value={fieldType}
                    onChange={(e) => setFieldType(e.target.value as CustomFieldType)}
                  >
                    {FIELD_TYPES.map((ft) => (
                      <option key={ft} value={ft}>
                        {t(`projects.fields.types.${ft}`)}
                      </option>
                    ))}
                  </Select>
                  {fieldType === "select" ? (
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
                  <Button
                    type="submit"
                    disabled={createFieldMut.isPending}
                    leftIcon={<Plus className="h-4 w-4" />}
                  >
                    {t("common.create")}
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

            {settingsSection === "members" ? (
              <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-base">{t("projects.members.title")}</CardTitle>
              <CardDescription>{t("projects.members.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent>
              {members.length === 0 ? (
                <p className="text-xs text-text-muted">{t("common.empty")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {members.map((m) => (
                    <li
                      key={m.userId}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-primary px-3 py-2"
                    >
                      <div>
                        <p className="text-sm font-medium">{m.displayName}</p>
                        <p className="text-xs text-text-muted">{m.email}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="brand">{t(`roles.${m.role}`)}</Badge>
                        {canManage ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => removeMemberMut.mutate(m.userId)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">{t("spaces.addMember")}</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault();
                    if (!memberUserId) return;
                    upsertMemberMut.mutate({ userId: memberUserId, role: memberRole });
                  }}
                  className="flex flex-col gap-4"
                >
                  <Select
                    id="proj-member-user"
                    label={t("spaces.selectUser")}
                    value={memberUserId}
                    onChange={(e) => setMemberUserId(e.target.value)}
                  >
                    <option value="">— {t("spaces.selectUser")} —</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName} ({u.email})
                      </option>
                    ))}
                  </Select>
                  <Select
                    id="proj-member-role"
                    label={t("spaces.addMember")}
                    value={memberRole}
                    onChange={(e) => setMemberRole(e.target.value as ScopeRole)}
                  >
                    <option value="ADMIN">{t("roles.ADMIN")}</option>
                    <option value="CONTRIBUTOR">{t("roles.CONTRIBUTOR")}</option>
                    <option value="READER">{t("roles.READER")}</option>
                  </Select>
                  <Button type="submit" disabled={!memberUserId}>
                    {t("common.save")}
                  </Button>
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
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t("projects.renameTitle")}
        description={t("projects.renameSubtitle")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            renameProjectMut.mutate(renameValue);
          }}
          className="flex flex-col gap-4"
        >
          {renameError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{renameError}</span>
            </div>
          ) : null}
          <Input
            id="project-header-rename-name"
            label={t("common.name")}
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            required
            autoFocus
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRenameOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={renameProjectMut.isPending}>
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
          onClose={() => openTask(null)}
          onSelectTask={(id) => openTask(id)}
        />
      ) : null}

      <ImportExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        tasks={tasksQuery.data ?? []}
        statuses={statuses}
        customFields={customFields}
        users={users}
        canWrite={canWrite}
        canManage={canManage}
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
