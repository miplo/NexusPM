import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Briefcase,
  Calendar,
  Folder as FolderIcon,
  FolderPlus,
  Layers,
  MessageSquare,
  Pencil,
  Plus,
  Shield,
  Trash2,
} from "lucide-react";
import { useState, type DragEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type Folder,
  type Project,
  type SpaceTreeNode,
} from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { useSessionStore } from "@core/session/useSessionStore";
import { ChatView } from "@modules/chat";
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

export function SpaceOverviewView({ node }: { node: SpaceTreeNode }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const currentUser = useSessionStore((s) => s.status?.currentUser);
  const openProject = useWorkspaceNavStore((s) => s.openProject);
  const openAdmin = useWorkspaceNavStore((s) => s.openAdmin);
  const goHome = useWorkspaceNavStore((s) => s.goHome);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  // Modal nouveau / éditer dossier
  const [folderOpen, setFolderOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [folderName, setFolderName] = useState("");
  const [folderColor, setFolderColor] = useState("#64748B");

  // Modal nouveau projet / template
  const [projectOpen, setProjectOpen] = useState(false);
  const [projectName, setProjectName] = useState("");
  const [projectDesc, setProjectDesc] = useState("");
  const [projectFolderId, setProjectFolderId] = useState("");
  const [projectColor, setProjectColor] = useState("#6366F1");
  const [projectIsTemplate, setProjectIsTemplate] = useState(false);
  const [projectStartDate, setProjectStartDate] = useState("");
  const [projectDueDate, setProjectDueDate] = useState("");
  const [projectEndDate, setProjectEndDate] = useState("");

  // Modal édition complète projet (nom, description, dossier, couleur, 3 dates)
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [editProjectName, setEditProjectName] = useState("");
  const [editProjectDesc, setEditProjectDesc] = useState("");
  const [editProjectFolderId, setEditProjectFolderId] = useState("");
  const [editProjectColor, setEditProjectColor] = useState("#6366F1");
  const [editProjectStartDate, setEditProjectStartDate] = useState("");
  const [editProjectDueDate, setEditProjectDueDate] = useState("");
  const [editProjectEndDate, setEditProjectEndDate] = useState("");
  const [editProjectError, setEditProjectError] = useState<string | null>(null);

  // Modal édition de l'espace (nom, description, couleur)
  const [editSpaceOpen, setEditSpaceOpen] = useState(false);
  const [editSpaceName, setEditSpaceName] = useState("");
  const [editSpaceDesc, setEditSpaceDesc] = useState("");
  const [editSpaceColor, setEditSpaceColor] = useState("#6366F1");
  const [editSpaceError, setEditSpaceError] = useState<string | null>(null);

  const isSpaceAdmin = node.space.effectiveRole === "ADMIN";
  const canPostChat =
    node.space.effectiveRole === "ADMIN" || node.space.effectiveRole === "CONTRIBUTOR";
  const isGlobalAdmin = currentUser?.globalRole === "ADMIN";

  const membersQuery = useQuery({
    queryKey: ["space", node.space.id, "members"],
    queryFn: () => ipcClient.listSpaceMembers(node.space.id),
  });

  const directoryQuery = useQuery({
    queryKey: ["directory", "users"],
    queryFn: () => ipcClient.listDirectoryUsers(),
  });

  const refreshTree = () => {
    void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
    void qc.invalidateQueries({ queryKey: ["projects", "templates"] });
    void qc.invalidateQueries({ queryKey: ["space", node.space.id, "members"] });
  };

  const saveFolderMut = useMutation({
    mutationFn: () =>
      editingFolder
        ? ipcClient.updateFolder({
            folderId: editingFolder.id,
            name: folderName,
            color: folderColor,
            position: editingFolder.position,
          })
        : ipcClient.createFolder({
            spaceId: node.space.id,
            name: folderName,
            color: folderColor,
          }),
    onSuccess: () => {
      setErrorMsg(null);
      setFolderOpen(false);
      setEditingFolder(null);
      setFolderName("");
      refreshTree();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteFolderMut = useMutation({
    mutationFn: (folderId: string) => ipcClient.deleteFolder(folderId),
    onSuccess: () => {
      setErrorMsg(null);
      refreshTree();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const createProjectMut = useMutation({
    mutationFn: () =>
      ipcClient.createProject({
        spaceId: node.space.id,
        folderId: projectFolderId || null,
        name: projectName,
        description: projectDesc,
        color: projectColor,
        isTemplate: projectIsTemplate,
        startDate: projectStartDate || null,
        dueDate: projectDueDate || null,
        endDate: projectEndDate || null,
      }),
    onSuccess: (created) => {
      setErrorMsg(null);
      setProjectOpen(false);
      setProjectName("");
      setProjectDesc("");
      setProjectFolderId("");
      setProjectIsTemplate(false);
      setProjectStartDate("");
      setProjectDueDate("");
      setProjectEndDate("");
      refreshTree();
      openProject(created.id, "list");
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const moveProjectToFolderMut = useMutation({
    mutationFn: (vars: { project: Project; folderId: string | null }) =>
      ipcClient.updateProject({
        projectId: vars.project.id,
        folderId: vars.folderId,
        name: vars.project.name,
        description: vars.project.description,
        color: vars.project.color,
        icon: vars.project.icon,
        isTemplate: vars.project.isTemplate,
        startDate: vars.project.startDate,
        dueDate: vars.project.dueDate,
        endDate: vars.project.endDate,
      }),
    onSuccess: (_, vars) => {
      setErrorMsg(null);
      refreshTree();
      void qc.invalidateQueries({ queryKey: ["project", vars.project.id, "details"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const editProjectMut = useMutation({
    mutationFn: (project: Project) =>
      ipcClient.updateProject({
        projectId: project.id,
        folderId: editProjectFolderId || null,
        name: editProjectName.trim(),
        description: editProjectDesc,
        color: editProjectColor,
        icon: project.icon,
        isTemplate: project.isTemplate,
        startDate: editProjectStartDate || null,
        dueDate: editProjectDueDate || null,
        endDate: editProjectEndDate || null,
      }),
    onSuccess: (_, project) => {
      setEditingProject(null);
      setEditProjectError(null);
      refreshTree();
      void qc.invalidateQueries({ queryKey: ["project", project.id, "details"] });
    },
    onError: (err) => setEditProjectError(extractErrorMessage(err)),
  });

  const deleteSpaceMut = useMutation({
    mutationFn: () => ipcClient.deleteSpace(node.space.id),
    onSuccess: () => {
      refreshTree();
      goHome();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const editSpaceMut = useMutation({
    mutationFn: () =>
      ipcClient.updateSpace({
        spaceId: node.space.id,
        name: editSpaceName.trim(),
        description: editSpaceDesc,
        color: editSpaceColor,
        icon: node.space.icon,
      }),
    onSuccess: () => {
      setEditSpaceOpen(false);
      setEditSpaceError(null);
      refreshTree();
    },
    onError: (err) => setEditSpaceError(extractErrorMessage(err)),
  });

  const openEditSpace = () => {
    setEditSpaceName(node.space.name);
    setEditSpaceDesc(node.space.description);
    setEditSpaceColor(node.space.color);
    setEditSpaceError(null);
    setEditSpaceOpen(true);
  };

  const openCreateFolder = () => {
    setEditingFolder(null);
    setFolderName("");
    setFolderColor("#64748B");
    setFolderOpen(true);
  };

  const openEditFolder = (folder: Folder) => {
    setEditingFolder(folder);
    setFolderName(folder.name);
    setFolderColor(folder.color);
    setFolderOpen(true);
  };

  const openCreateProjectInFolder = (folderId: string) => {
    setProjectFolderId(folderId);
    setProjectIsTemplate(false);
    setProjectName("");
    setProjectDesc("");
    setProjectStartDate("");
    setProjectDueDate("");
    setProjectEndDate("");
    setProjectOpen(true);
  };

  const openEditProject = (project: Project) => {
    setEditingProject(project);
    setEditProjectName(project.name);
    setEditProjectDesc(project.description);
    setEditProjectFolderId(project.folderId ?? "");
    setEditProjectColor(project.color);
    setEditProjectStartDate(project.startDate ?? "");
    setEditProjectDueDate(project.dueDate ?? "");
    setEditProjectEndDate(project.endDate ?? "");
    setEditProjectError(null);
  };

  const handleProjectDragStart = (e: DragEvent, projectId: string) => {
    e.dataTransfer.setData("text/nexuspm-project-id", projectId);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDropOnFolder = (e: DragEvent, targetFolderId: string | null) => {
    e.preventDefault();
    setDragOverTarget(null);
    if (!isSpaceAdmin) return;
    const projectId = e.dataTransfer.getData("text/nexuspm-project-id");
    const project = node.projects.find((p) => p.id === projectId);
    if (project && project.folderId !== targetFolderId) {
      moveProjectToFolderMut.mutate({ project, folderId: targetFolderId });
    }
  };

  const renderProjectCard = (project: Project) => {
    const hasDates = Boolean(project.startDate || project.dueDate || project.endDate);
    const endLate =
      Boolean(project.endDate && project.dueDate) &&
      (project.endDate as string) > (project.dueDate as string);
    const endEarlyOrOnTime =
      Boolean(project.endDate && project.dueDate) &&
      (project.endDate as string) <= (project.dueDate as string);

    return (
      <div
        key={project.id}
        draggable={isSpaceAdmin}
        onDragStart={(e) => handleProjectDragStart(e, project.id)}
        className="flex flex-col justify-between gap-2.5 rounded-xl border border-border-default bg-bg-primary p-3.5 transition-colors hover:border-brand-500/50"
      >
        <div className="flex items-start justify-between gap-2">
          <button
            type="button"
            onClick={() => openProject(project.id, "list")}
            className="flex min-w-0 flex-1 flex-col items-start gap-1.5 text-left cursor-pointer"
          >
            <div className="flex w-full items-center gap-2">
              <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-text-primary">
                {project.isTemplate ? (
                  <Layers className="h-4 w-4 shrink-0" style={{ color: project.color }} />
                ) : (
                  <Briefcase className="h-4 w-4 shrink-0" style={{ color: project.color }} />
                )}
                <span className="truncate">{project.name}</span>
              </span>
              {project.isTemplate ? (
                <Badge variant="brand">{t("projects.templateBadge")}</Badge>
              ) : null}
            </div>
            {project.description ? (
              <p className="line-clamp-2 text-xs text-text-secondary">{project.description}</p>
            ) : null}
            {hasDates ? (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px] text-text-muted">
                <Calendar className="h-3 w-3 shrink-0" />
                {project.startDate ? (
                  <span>
                    {t("projects.startDateShort")} {project.startDate}
                  </span>
                ) : null}
                {project.dueDate ? (
                  <span>
                    · {t("projects.dueDateShort")} {project.dueDate}
                  </span>
                ) : null}
                {project.endDate ? (
                  <span
                    className={
                      endLate
                        ? "font-medium text-status-danger"
                        : endEarlyOrOnTime
                          ? "font-medium text-status-success"
                          : ""
                    }
                  >
                    · {t("projects.endDateShort")} {project.endDate}
                  </span>
                ) : null}
              </div>
            ) : null}
          </button>
          {isSpaceAdmin || project.effectiveRole === "ADMIN" ? (
            <button
              type="button"
              onClick={() => openEditProject(project)}
              aria-label={t("projects.editTitle")}
              title={t("projects.editTitle")}
              className="shrink-0 rounded-md p-1 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {isSpaceAdmin && node.folders.length > 0 ? (
          <div className="flex items-center justify-between gap-2 border-t border-border-default pt-2">
            <span className="text-[11px] text-text-muted">{t("spaces.moveToFolder")}</span>
            <select
              aria-label={`${t("spaces.moveToFolder")} ${project.name}`}
              value={project.folderId ?? ""}
              onChange={(e) =>
                moveProjectToFolderMut.mutate({
                  project,
                  folderId: e.target.value || null,
                })
              }
              className="h-7 max-w-40 rounded-md border border-border-default bg-bg-elevated px-2 text-[11px] text-text-primary"
            >
              <option value="">{t("spaces.noFolder")}</option>
              {node.folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
    );
  };

  const rootProjects = node.projects.filter((p) => !p.folderId);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <span
            className="mt-1.5 h-4 w-4 shrink-0 rounded-md"
            style={{ backgroundColor: node.space.color }}
          />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight">{node.space.name}</h1>
              {isSpaceAdmin ? (
                <button
                  type="button"
                  onClick={openEditSpace}
                  aria-label={t("spaces.editTitle")}
                  title={t("spaces.editTitle")}
                  className="rounded-md p-1 text-text-muted transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              ) : null}
              <Badge variant="neutral">{t(`roles.${node.space.effectiveRole}`)}</Badge>
            </div>
            {node.space.description ? (
              <p className="mt-0.5 text-sm text-text-secondary">{node.space.description}</p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSpaceAdmin ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={openCreateFolder}
                leftIcon={<FolderPlus className="h-3.5 w-3.5" />}
              >
                {t("spaces.newFolder")}
              </Button>
              <Button
                size="sm"
                onClick={() => openCreateProjectInFolder("")}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
              >
                {t("spaces.newProject")}
              </Button>
            </>
          ) : null}
          {isGlobalAdmin ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                requestDeleteConfirmation({
                  itemLabel: node.space.name,
                  entityType: t("confirmDelete.types.space"),
                  details: t("confirmDelete.details.space"),
                  onConfirm: () => deleteSpaceMut.mutate(),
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

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          {node.folders.length > 0 && isSpaceAdmin ? (
            <p className="text-xs text-text-muted">{t("spaces.dragProjectHint")}</p>
          ) : null}

          {/* Sections par Dossier */}
          {node.folders.map((folder) => {
            const folderProjects = node.projects.filter((p) => p.folderId === folder.id);
            const isOver = dragOverTarget === folder.id;
            return (
              <Card
                key={folder.id}
                onDragOver={(e) => {
                  if (!isSpaceAdmin) return;
                  e.preventDefault();
                  setDragOverTarget(folder.id);
                }}
                onDragLeave={() => setDragOverTarget((cur) => (cur === folder.id ? null : cur))}
                onDrop={(e) => handleDropOnFolder(e, folder.id)}
                className={isOver ? "border-brand-500 ring-2 ring-brand-500/25" : undefined}
              >
                <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
                  <div className="flex items-center gap-2">
                    <FolderIcon className="h-4 w-4" style={{ color: folder.color }} />
                    <CardTitle className="text-sm">{folder.name}</CardTitle>
                    <Badge variant="neutral">{folderProjects.length}</Badge>
                  </div>
                  {isSpaceAdmin ? (
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openCreateProjectInFolder(folder.id)}
                        leftIcon={<Plus className="h-3.5 w-3.5" />}
                      >
                        {t("spaces.newProject")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditFolder(folder)}
                        aria-label={t("spaces.editFolderTitle")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          requestDeleteConfirmation({
                            itemLabel: folder.name,
                            entityType: t("confirmDelete.types.folder"),
                            onConfirm: () => deleteFolderMut.mutate(folder.id),
                          })
                        }
                        aria-label={t("common.delete")}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                      </Button>
                    </div>
                  ) : null}
                </CardHeader>
                <CardContent>
                  {folderProjects.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border-default px-3 py-4 text-center text-xs text-text-muted">
                      {t("spaces.emptyFolder")}
                    </p>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      {folderProjects.map(renderProjectCard)}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}

          {/* Section Projets hors dossier (racine de l'espace) */}
          <Card
            onDragOver={(e) => {
              if (!isSpaceAdmin) return;
              e.preventDefault();
              setDragOverTarget("__root__");
            }}
            onDragLeave={() => setDragOverTarget((cur) => (cur === "__root__" ? null : cur))}
            onDrop={(e) => handleDropOnFolder(e, null)}
            className={
              dragOverTarget === "__root__" ? "border-brand-500 ring-2 ring-brand-500/25" : undefined
            }
          >
            <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <CardTitle className="text-sm">
                  {node.folders.length > 0
                    ? t("spaces.rootProjectsTitle")
                    : t("spaces.projectsTitle")}
                </CardTitle>
                <Badge variant="neutral">{rootProjects.length}</Badge>
              </div>
            </CardHeader>
            <CardContent>
              {rootProjects.length === 0 ? (
                <p className="text-xs text-text-muted">{t("common.empty")}</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {rootProjects.map(renderProjectCard)}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Membres de l'espace : lecture seule ici, gestion centralisée dans Administration & Droits */}
        <Card className="self-start">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Shield className="h-4 w-4 text-brand-600 dark:text-brand-500" />
              {t("spaces.membersTitle")}
              <HelpTip
                title={t("help.rbac.title")}
                content={t("help.rbac.content")}
                bullets={[
                  t("help.rbac.bullet1"),
                  t("help.rbac.bullet2"),
                  t("help.rbac.bullet3"),
                ]}
              />
            </CardTitle>
            <CardDescription>{t("spaces.membersReadOnlyHint")}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <ul className="flex flex-col gap-2">
              {(membersQuery.data ?? []).map((m) => (
                <li
                  key={m.userId}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-2.5 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                      style={{ backgroundColor: m.avatarColor }}
                    >
                      {m.displayName.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{m.displayName}</p>
                      <p className="truncate text-[11px] text-text-muted">
                        {m.globalRole === "ADMIN" ? t("roles.globalAdmin") : t(`roles.${m.role}`)}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>

            {isGlobalAdmin ? (
              <div className="border-t border-border-default pt-3">
                <Button
                  size="sm"
                  variant="secondary"
                  className="w-full"
                  onClick={() => openAdmin()}
                  leftIcon={<Shield className="h-3.5 w-3.5" />}
                >
                  {t("spaces.manageInAdmin")}
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-col gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-text-secondary">
          <MessageSquare className="h-4 w-4 text-brand-600 dark:text-brand-500" />
          {t("chat.spaceChatTitle")} — {node.space.name}
        </h2>
        <ChatView
          spaceId={node.space.id}
          projectId={null}
          users={directoryQuery.data ?? []}
          canPost={canPostChat}
          canManage={isSpaceAdmin}
        />
      </div>

      <Modal
        open={folderOpen}
        onClose={() => {
          setFolderOpen(false);
          setEditingFolder(null);
        }}
        title={editingFolder ? t("spaces.editFolderTitle") : t("spaces.newFolder")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            saveFolderMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Input
            id="new-folder-name"
            label={t("common.name")}
            placeholder={t("spaces.folderNamePlaceholder")}
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            required
          />
          <ColorPicker label={t("common.color")} value={folderColor} onChange={setFolderColor} />
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                setFolderOpen(false);
                setEditingFolder(null);
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={saveFolderMut.isPending}>
              {editingFolder ? t("common.save") : t("common.create")}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={projectOpen}
        onClose={() => setProjectOpen(false)}
        title={projectIsTemplate ? t("spaces.newTemplate") : t("spaces.newProject")}
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            createProjectMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Input
            id="new-project-name"
            label={t("common.name")}
            placeholder={t("spaces.projectNamePlaceholder")}
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            required
          />
          <Input
            id="new-project-desc"
            label={t("common.description")}
            value={projectDesc}
            onChange={(e) => setProjectDesc(e.target.value)}
          />
          <Select
            id="new-project-folder"
            label={t("spaces.folderOptional")}
            value={projectFolderId}
            onChange={(e) => setProjectFolderId(e.target.value)}
          >
            <option value="">{t("spaces.noFolder")}</option>
            {node.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>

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
                id="new-project-start"
                type="date"
                label={t("projects.startDate")}
                value={projectStartDate}
                onChange={(e) => setProjectStartDate(e.target.value)}
              />
              <Input
                id="new-project-due"
                type="date"
                label={t("projects.dueDate")}
                value={projectDueDate}
                onChange={(e) => setProjectDueDate(e.target.value)}
              />
              <Input
                id="new-project-end"
                type="date"
                label={t("projects.endDate")}
                value={projectEndDate}
                onChange={(e) => setProjectEndDate(e.target.value)}
              />
            </div>
          </div>

          <ColorPicker label={t("common.color")} value={projectColor} onChange={setProjectColor} />
          <label className="flex items-center gap-2 text-xs text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={projectIsTemplate}
              onChange={(e) => setProjectIsTemplate(e.target.checked)}
            />
            {t("spaces.markAsTemplate")}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setProjectOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={createProjectMut.isPending}>
              {t("common.create")}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingProject)}
        onClose={() => setEditingProject(null)}
        title={t("projects.editTitle")}
        description={t("projects.editSubtitle")}
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!editingProject) return;
            editProjectMut.mutate(editingProject);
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
            id="space-edit-project-name"
            label={t("common.name")}
            value={editProjectName}
            onChange={(e) => setEditProjectName(e.target.value)}
            required
            autoFocus
          />
          <Input
            id="space-edit-project-desc"
            label={t("common.description")}
            value={editProjectDesc}
            onChange={(e) => setEditProjectDesc(e.target.value)}
          />
          <Select
            id="space-edit-project-folder"
            label={t("spaces.folderOptional")}
            value={editProjectFolderId}
            onChange={(e) => setEditProjectFolderId(e.target.value)}
          >
            <option value="">{t("spaces.noFolder")}</option>
            {node.folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>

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
                id="space-edit-project-start"
                type="date"
                label={t("projects.startDate")}
                value={editProjectStartDate}
                onChange={(e) => setEditProjectStartDate(e.target.value)}
              />
              <Input
                id="space-edit-project-due"
                type="date"
                label={t("projects.dueDate")}
                value={editProjectDueDate}
                onChange={(e) => setEditProjectDueDate(e.target.value)}
              />
              <Input
                id="space-edit-project-end"
                type="date"
                label={t("projects.endDate")}
                value={editProjectEndDate}
                onChange={(e) => setEditProjectEndDate(e.target.value)}
              />
            </div>
          </div>

          <ColorPicker
            label={t("common.color")}
            value={editProjectColor}
            onChange={setEditProjectColor}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditingProject(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={editProjectMut.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal édition de l'espace */}
      <Modal
        open={editSpaceOpen}
        onClose={() => setEditSpaceOpen(false)}
        title={t("spaces.editTitle")}
        description={t("spaces.editSubtitle")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            editSpaceMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          {editSpaceError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{editSpaceError}</span>
            </div>
          ) : null}
          <Input
            id="space-edit-name"
            label={t("common.name")}
            value={editSpaceName}
            onChange={(e) => setEditSpaceName(e.target.value)}
            required
            autoFocus
          />
          <Input
            id="space-edit-desc"
            label={t("common.description")}
            value={editSpaceDesc}
            onChange={(e) => setEditSpaceDesc(e.target.value)}
          />
          <ColorPicker
            label={t("common.color")}
            value={editSpaceColor}
            onChange={setEditSpaceColor}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditSpaceOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={editSpaceMut.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
