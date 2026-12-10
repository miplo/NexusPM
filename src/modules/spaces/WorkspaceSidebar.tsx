import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Folder as FolderIcon,
  GripVertical,
  Home,
  Layers,
  Lock,
  LogOut,
  Pencil,
  Plus,
  Power,
  ScrollText,
  Search,
  Settings,
  Shield,
} from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type Project,
  type Space,
  type SpaceTreeNode,
} from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { useSessionStore } from "@core/session/useSessionStore";
import { applyCustomOrder, useAppSettingsStore } from "@core/settings/useAppSettingsStore";
import { Badge, BrandLogo, Button, ColorPicker, Input, Modal } from "@shared/index";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NP";
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + second).toUpperCase();
}

interface SidebarProjectDragData {
  kind: "project";
  project: Project;
}

interface SidebarSpaceDragData {
  kind: "space";
  space: Space;
}

interface SidebarDropData {
  kind: "folder-drop";
  spaceId: string;
  folderId: string | null;
}

type SidebarDragData = SidebarProjectDragData | SidebarSpaceDragData | SidebarDropData;

const sidebarCollisionDetection: CollisionDetection = (args) => {
  const pointerHits = pointerWithin(args);
  if (pointerHits.length > 0) return pointerHits;
  return closestCenter(args);
};

function SortableSidebarProject({
  project,
  canDrag,
  canRename,
  isActive,
  onOpen,
  onRename,
}: {
  project: Project;
  canDrag: boolean;
  canRename: boolean;
  isActive: boolean;
  onOpen: () => void;
  onRename: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `sidebar-project:${project.id}`,
    disabled: !canDrag,
    data: { kind: "project", project } satisfies SidebarProjectDragData,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      {...(canDrag ? attributes : {})}
      {...(canDrag ? listeners : {})}
      onClick={onOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen();
        }
      }}
      title={project.isTemplate ? `${project.name} (Template)` : project.name}
      className={`group flex select-none items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs transition-colors ${
        canDrag ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${
        isActive
          ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
          : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
      } ${isDragging ? "opacity-35" : ""}`}
    >
      {canDrag ? (
        <GripVertical className="h-3 w-3 shrink-0 text-text-muted opacity-40 transition-opacity group-hover:opacity-100" />
      ) : null}
      {project.isTemplate ? (
        <Layers className="h-3.5 w-3.5 shrink-0" style={{ color: project.color }} />
      ) : (
        <Briefcase className="h-3.5 w-3.5 shrink-0" style={{ color: project.color }} />
      )}
      <span className="min-w-0 flex-1 truncate">{project.name}</span>
      {canRename ? (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onRename();
          }}
          aria-label={`Renommer ${project.name}`}
          title="Renommer le projet"
          className="shrink-0 rounded p-0.5 text-text-muted opacity-0 transition-opacity hover:bg-bg-primary hover:text-text-primary group-hover:opacity-100 cursor-pointer"
        >
          <Pencil className="h-3 w-3" />
        </button>
      ) : null}
    </div>
  );
}

function SortableSidebarSpace({
  space,
  children,
}: {
  space: Space;
  children: (dragHandleProps: {
    attributes: ReturnType<typeof useSortable>["attributes"];
    listeners: ReturnType<typeof useSortable>["listeners"];
  }) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: `sidebar-space:${space.id}`,
    data: { kind: "space", space } satisfies SidebarSpaceDragData,
  });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={`flex flex-col ${isDragging ? "opacity-40" : ""}`}
    >
      {children({ attributes, listeners })}
    </div>
  );
}

function DroppableZone({
  id,
  data,
  disabled,
  activeClassName,
  className,
  children,
}: {
  id: string;
  data: SidebarDropData;
  disabled?: boolean;
  activeClassName: string;
  className: string;
  children: ReactNode;
}) {
  const { isOver, setNodeRef } = useDroppable({
    id,
    disabled,
    data,
  });

  return (
    <div ref={setNodeRef} className={`${className} ${isOver && !disabled ? activeClassName : ""}`}>
      {children}
    </div>
  );
}

export function WorkspaceSidebar({ tree }: { tree: SpaceTreeNode[] }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const status = useSessionStore((s) => s.status);
  const logout = useSessionStore((s) => s.logout);
  const disconnect = useSessionStore((s) => s.disconnect);

  const route = useWorkspaceNavStore((s) => s.route);
  const goHome = useWorkspaceNavStore((s) => s.goHome);
  const openSpace = useWorkspaceNavStore((s) => s.openSpace);
  const openProject = useWorkspaceNavStore((s) => s.openProject);
  const openTemplates = useWorkspaceNavStore((s) => s.openTemplates);
  const openAudit = useWorkspaceNavStore((s) => s.openAudit);
  const openAdmin = useWorkspaceNavStore((s) => s.openAdmin);
  const openAppSettings = useWorkspaceNavStore((s) => s.openAppSettings);
  const setCommandPaletteOpen = useWorkspaceNavStore((s) => s.setCommandPaletteOpen);

  const spaceOrder = useAppSettingsStore((s) => s.spaceOrder);
  const projectOrderByScope = useAppSettingsStore((s) => s.projectOrderByScope);
  const setSpaceOrder = useAppSettingsStore((s) => s.setSpaceOrder);
  const setProjectOrder = useAppSettingsStore((s) => s.setProjectOrder);

  const [collapsedSpaces, setCollapsedSpaces] = useState<Record<string, boolean>>({});
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [spaceModalOpen, setSpaceModalOpen] = useState(false);
  const [spaceName, setSpaceName] = useState("");
  const [spaceDesc, setSpaceDesc] = useState("");
  const [spaceColor, setSpaceColor] = useState("#6366F1");
  const [draggingProject, setDraggingProject] = useState<Project | null>(null);
  const [draggingSpace, setDraggingSpace] = useState<Space | null>(null);
  const [renamingProject, setRenamingProject] = useState<Project | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [renameError, setRenameError] = useState<string | null>(null);
  const [renamingSpace, setRenamingSpace] = useState<Space | null>(null);
  const [renameSpaceValue, setRenameSpaceValue] = useState("");
  const [renameSpaceError, setRenameSpaceError] = useState<string | null>(null);

  const orderedTree = useMemo(
    () => applyCustomOrder(tree, (n) => n.space.id, spaceOrder),
    [tree, spaceOrder],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 5 },
    }),
  );

  const user = status?.currentUser;
  const isGlobalAdmin = user?.globalRole === "ADMIN";

  const createSpaceMut = useMutation({
    mutationFn: () =>
      ipcClient.createSpace({
        name: spaceName,
        description: spaceDesc,
        color: spaceColor,
      }),
    onSuccess: (created) => {
      setSpaceModalOpen(false);
      setSpaceName("");
      setSpaceDesc("");
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      openSpace(created.id);
    },
  });

  const moveProjectFolderMut = useMutation({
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
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      void qc.invalidateQueries({ queryKey: ["project", vars.project.id, "details"] });
    },
  });

  const renameProjectMut = useMutation({
    mutationFn: (vars: { project: Project; name: string }) =>
      ipcClient.updateProject({
        projectId: vars.project.id,
        folderId: vars.project.folderId,
        name: vars.name.trim(),
        description: vars.project.description,
        color: vars.project.color,
        icon: vars.project.icon,
        isTemplate: vars.project.isTemplate,
        startDate: vars.project.startDate,
        dueDate: vars.project.dueDate,
        endDate: vars.project.endDate,
      }),
    onSuccess: (_, vars) => {
      setRenamingProject(null);
      setRenameValue("");
      setRenameError(null);
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      void qc.invalidateQueries({ queryKey: ["project", vars.project.id, "details"] });
    },
    onError: (err) => setRenameError(extractErrorMessage(err)),
  });

  const openRenameProject = (project: Project) => {
    setRenamingProject(project);
    setRenameValue(project.name);
    setRenameError(null);
  };

  const renameSpaceMut = useMutation({
    mutationFn: (vars: { space: Space; name: string }) =>
      ipcClient.updateSpace({
        spaceId: vars.space.id,
        name: vars.name.trim(),
        description: vars.space.description,
        color: vars.space.color,
        icon: vars.space.icon,
      }),
    onSuccess: () => {
      setRenamingSpace(null);
      setRenameSpaceValue("");
      setRenameSpaceError(null);
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
    },
    onError: (err) => setRenameSpaceError(extractErrorMessage(err)),
  });

  const openRenameSpace = (space: Space) => {
    setRenamingSpace(space);
    setRenameSpaceValue(space.name);
    setRenameSpaceError(null);
  };

  if (!user) return null;

  const toggleSpace = (id: string) =>
    setCollapsedSpaces((prev) => ({ ...prev, [id]: !prev[id] }));
  const toggleFolder = (id: string) =>
    setCollapsedFolders((prev) => ({ ...prev, [id]: !prev[id] }));

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as SidebarDragData | undefined;
    if (data?.kind === "project") {
      setDraggingProject(data.project);
      setDraggingSpace(null);
    } else if (data?.kind === "space") {
      setDraggingSpace(data.space);
      setDraggingProject(null);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const activeData = event.active.data.current as SidebarDragData | undefined;
    const overData = event.over?.data.current as SidebarDragData | undefined;
    setDraggingProject(null);
    setDraggingSpace(null);

    if (!activeData || !overData) return;

    // 1. Réorganisation des espaces entre eux
    if (activeData.kind === "space" && overData.kind === "space") {
      if (activeData.space.id === overData.space.id) return;
      const currentIds = orderedTree.map((n) => n.space.id);
      const oldIdx = currentIds.indexOf(activeData.space.id);
      const newIdx = currentIds.indexOf(overData.space.id);
      if (oldIdx >= 0 && newIdx >= 0) {
        setSpaceOrder(arrayMove(currentIds, oldIdx, newIdx));
      }
      return;
    }

    if (activeData.kind !== "project") return;
    const project = activeData.project;
    const spaceNode = orderedTree.find((n) => n.space.id === project.spaceId);
    if (!spaceNode) return;

    // 2. Réorganisation entre projets d'un même espace (ou déplacement vers le dossier du projet cible)
    if (overData.kind === "project") {
      const targetProject = overData.project;
      if (project.id === targetProject.id || project.spaceId !== targetProject.spaceId) return;

      const targetFolderId = targetProject.folderId ?? null;
      const scopeKey = `${project.spaceId}:${targetFolderId ?? "root"}`;
      const scopeProjects = applyCustomOrder(
        spaceNode.projects.filter((p) => (p.folderId ?? null) === targetFolderId),
        (p) => p.id,
        projectOrderByScope[scopeKey],
      );
      const currentIds = scopeProjects.map((p) => p.id);

      if ((project.folderId ?? null) === targetFolderId) {
        const oldIdx = currentIds.indexOf(project.id);
        const newIdx = currentIds.indexOf(targetProject.id);
        if (oldIdx >= 0 && newIdx >= 0) {
          setProjectOrder(scopeKey, arrayMove(currentIds, oldIdx, newIdx));
        }
      } else {
        // Déplacement dans le dossier du projet cible + insertion à sa position
        const targetIdx = currentIds.indexOf(targetProject.id);
        const nextIds = currentIds.filter((id) => id !== project.id);
        nextIds.splice(targetIdx >= 0 ? targetIdx : nextIds.length, 0, project.id);
        setProjectOrder(scopeKey, nextIds);
        if (targetFolderId) {
          setCollapsedFolders((prev) => ({ ...prev, [targetFolderId]: false }));
        }
        moveProjectFolderMut.mutate({ project, folderId: targetFolderId });
      }
      return;
    }

    // 3. Dépôt d'un projet sur un dossier ou la racine de l'espace
    if (overData.kind === "folder-drop") {
      if (project.spaceId !== overData.spaceId) return;
      if ((project.folderId ?? null) === overData.folderId) return;
      if (overData.folderId) {
        setCollapsedFolders((prev) => ({ ...prev, [overData.folderId as string]: false }));
      }
      moveProjectFolderMut.mutate({ project, folderId: overData.folderId });
    }
  };

  return (
    <>
      <aside className="flex w-68 shrink-0 flex-col border-r border-border-default bg-bg-elevated">
        <div className="flex items-center gap-2.5 border-b border-border-default px-4 py-3.5">
          <BrandLogo className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight">{t("app.name")}</p>
            <Badge variant="success" className="mt-0.5 text-[10px]">
              <Lock className="h-2.5 w-2.5" />
              {status?.mode === "online_postgres"
                ? t("workspace.modeOnline")
                : t("workspace.modeLocal")}
            </Badge>
          </div>
        </div>

        <div className="p-3 pb-2">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            className="flex w-full items-center justify-between rounded-lg border border-border-default bg-bg-primary px-3 py-1.5 text-xs text-text-secondary transition-colors hover:border-brand-500/50 hover:text-text-primary cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              {t("workspace.searchShortcut")}
            </span>
            <kbd className="rounded border border-border-default bg-bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
              Ctrl+K
            </kbd>
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-1">
          <button
            type="button"
            onClick={goHome}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              route.kind === "home"
                ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
            }`}
          >
            <Home className="h-4 w-4" />
            <span>{t("workspace.nav.home")}</span>
          </button>

          <button
            type="button"
            onClick={openTemplates}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              route.kind === "templates"
                ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
            }`}
          >
            <Layers className="h-4 w-4" />
            <span>{t("workspace.nav.templates")}</span>
          </button>

          {isGlobalAdmin ? (
            <button
              type="button"
              onClick={openAdmin}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                route.kind === "admin"
                  ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                  : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
              }`}
            >
              <Shield className="h-4 w-4" />
              <span>{t("workspace.nav.admin")}</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => openAppSettings()}
            className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              route.kind === "app-settings"
                ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
            }`}
          >
            <Settings className="h-4 w-4" />
            <span>{t("workspace.nav.appSettings")}</span>
          </button>

          <div className="mt-4 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              {t("workspace.nav.spaces")}
            </span>
            {isGlobalAdmin ? (
              <button
                type="button"
                onClick={() => setSpaceModalOpen(true)}
                aria-label={t("workspace.nav.newSpace")}
                title={t("workspace.nav.newSpace")}
                className="rounded p-1 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          {tree.length === 0 ? (
            <p className="px-2 py-2 text-xs text-text-muted">{t("workspace.nav.noSpaces")}</p>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={sidebarCollisionDetection}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onDragCancel={() => {
                setDraggingProject(null);
                setDraggingSpace(null);
              }}
            >
              <SortableContext
                items={orderedTree.map((n) => `sidebar-space:${n.space.id}`)}
                strategy={verticalListSortingStrategy}
              >
                <div className="mt-1 flex flex-col gap-1">
                  {orderedTree.map((node) => {
                    const collapsed = Boolean(collapsedSpaces[node.space.id]);
                    const isSpaceActive =
                      route.kind === "space" && route.spaceId === node.space.id;
                    const rootScopeKey = `${node.space.id}:root`;
                    const rootProjects = applyCustomOrder(
                      node.projects.filter((p) => !p.folderId),
                      (p) => p.id,
                      projectOrderByScope[rootScopeKey],
                    );
                    const canDropOnSpaceRoot =
                      draggingProject?.spaceId === node.space.id &&
                      draggingProject.folderId !== null;

                    return (
                      <SortableSidebarSpace key={node.space.id} space={node.space}>
                        {({ attributes, listeners }) => (
                          <>
                            <DroppableZone
                              id={`sidebar-space-root:${node.space.id}`}
                              data={{ kind: "folder-drop", spaceId: node.space.id, folderId: null }}
                              disabled={!canDropOnSpaceRoot}
                              activeClassName="bg-brand-500/20 ring-1 ring-brand-500"
                              className={`group flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs transition-colors ${
                                isSpaceActive
                                  ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                                  : "text-text-primary hover:bg-bg-secondary"
                              }`}
                            >
                              <button
                                type="button"
                                {...attributes}
                                {...listeners}
                                aria-label={t("workspace.nav.reorderSpace")}
                                title={t("workspace.nav.reorderSpace")}
                                className="cursor-grab rounded p-0.5 text-text-muted opacity-40 transition-opacity hover:text-text-primary group-hover:opacity-100 active:cursor-grabbing"
                              >
                                <GripVertical className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSpace(node.space.id)}
                                className="p-0.5 text-text-muted cursor-pointer"
                                aria-label={node.space.name}
                              >
                                {collapsed ? (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => openSpace(node.space.id)}
                                className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
                              >
                                <span
                                  className="h-2.5 w-2.5 shrink-0 rounded-xs"
                                  style={{ backgroundColor: node.space.color }}
                                />
                                <span className="truncate font-medium">{node.space.name}</span>
                              </button>
                              {isGlobalAdmin || node.space.effectiveRole === "ADMIN" ? (
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openRenameSpace(node.space);
                                  }}
                                  aria-label={`Renommer l'espace ${node.space.name}`}
                                  title={t("spaces.renameTitle")}
                                  className="shrink-0 rounded p-0.5 text-text-muted opacity-0 transition-opacity hover:bg-bg-primary hover:text-text-primary group-hover:opacity-100 cursor-pointer"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                              ) : null}
                            </DroppableZone>

                            {!collapsed ? (
                              <div className="ml-4 flex flex-col gap-0.5 border-l border-border-default pl-2 pt-0.5">
                                {node.folders.map((folder) => {
                                  const folderCollapsed = Boolean(collapsedFolders[folder.id]);
                                  const folderScopeKey = `${node.space.id}:${folder.id}`;
                                  const folderProjects = applyCustomOrder(
                                    node.projects.filter((p) => p.folderId === folder.id),
                                    (p) => p.id,
                                    projectOrderByScope[folderScopeKey],
                                  );
                                  const canDropInFolder =
                                    draggingProject?.spaceId === node.space.id &&
                                    draggingProject.folderId !== folder.id;

                                  return (
                                    <DroppableZone
                                      key={folder.id}
                                      id={`sidebar-folder:${folder.id}`}
                                      data={{
                                        kind: "folder-drop",
                                        spaceId: node.space.id,
                                        folderId: folder.id,
                                      }}
                                      disabled={!canDropInFolder}
                                      activeClassName="bg-brand-500/20 ring-1 ring-brand-500"
                                      className="flex flex-col rounded-md transition-colors"
                                    >
                                      <div className="flex items-center justify-between gap-1 rounded-md px-1 py-1 text-[11px] font-medium text-text-secondary hover:bg-bg-secondary">
                                        <button
                                          type="button"
                                          onClick={() => toggleFolder(folder.id)}
                                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                                        >
                                          {folderCollapsed ? (
                                            <ChevronRight className="h-3 w-3 shrink-0 text-text-muted" />
                                          ) : (
                                            <ChevronDown className="h-3 w-3 shrink-0 text-text-muted" />
                                          )}
                                          <FolderIcon
                                            className="h-3.5 w-3.5 shrink-0"
                                            style={{ color: folder.color }}
                                          />
                                          <span className="truncate">{folder.name}</span>
                                        </button>
                                        <span className="px-1 font-mono text-[10px] text-text-muted">
                                          {folderProjects.length}
                                        </span>
                                      </div>
                                      {!folderCollapsed ? (
                                        <SortableContext
                                          items={folderProjects.map(
                                            (p) => `sidebar-project:${p.id}`,
                                          )}
                                          strategy={verticalListSortingStrategy}
                                        >
                                          <div className="ml-4 flex flex-col gap-0.5 pb-0.5">
                                            {folderProjects.map((project) => (
                                              <SortableSidebarProject
                                                key={project.id}
                                                project={project}
                                                canDrag
                                                canRename={
                                                  isGlobalAdmin ||
                                                  node.space.effectiveRole === "ADMIN" ||
                                                  project.effectiveRole === "ADMIN"
                                                }
                                                isActive={
                                                  route.kind === "project" &&
                                                  route.projectId === project.id
                                                }
                                                onOpen={() => openProject(project.id)}
                                                onRename={() => openRenameProject(project)}
                                              />
                                            ))}
                                          </div>
                                        </SortableContext>
                                      ) : null}
                                    </DroppableZone>
                                  );
                                })}

                                <SortableContext
                                  items={rootProjects.map((p) => `sidebar-project:${p.id}`)}
                                  strategy={verticalListSortingStrategy}
                                >
                                  {rootProjects.map((project) => (
                                    <SortableSidebarProject
                                      key={project.id}
                                      project={project}
                                      canDrag
                                      canRename={
                                        isGlobalAdmin ||
                                        node.space.effectiveRole === "ADMIN" ||
                                        project.effectiveRole === "ADMIN"
                                      }
                                      isActive={
                                        route.kind === "project" && route.projectId === project.id
                                      }
                                      onOpen={() => openProject(project.id)}
                                      onRename={() => openRenameProject(project)}
                                    />
                                  ))}
                                </SortableContext>
                              </div>
                            ) : null}
                          </>
                        )}
                      </SortableSidebarSpace>
                    );
                  })}
                </div>
              </SortableContext>

              <DragOverlay dropAnimation={null}>
                {draggingProject ? (
                  <div className="flex items-center gap-1.5 rounded-md border border-brand-500/60 bg-bg-elevated px-2.5 py-1.5 text-xs font-semibold text-text-primary shadow-lg">
                    {draggingProject.isTemplate ? (
                      <Layers
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: draggingProject.color }}
                      />
                    ) : (
                      <Briefcase
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: draggingProject.color }}
                      />
                    )}
                    <span className="max-w-44 truncate">{draggingProject.name}</span>
                  </div>
                ) : draggingSpace ? (
                  <div className="flex items-center gap-2 rounded-md border border-brand-500/60 bg-bg-elevated px-2.5 py-1.5 text-xs font-semibold text-text-primary shadow-lg">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-xs"
                      style={{ backgroundColor: draggingSpace.color }}
                    />
                    <span className="max-w-44 truncate">{draggingSpace.name}</span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          )}
        </nav>

        <div className="border-t border-border-default p-3">
          {isGlobalAdmin ? (
            <button
              type="button"
              onClick={openAudit}
              className={`mb-2.5 flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                route.kind === "audit"
                  ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                  : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
              }`}
            >
              <ScrollText className="h-4 w-4" />
              <span>{t("workspace.nav.audit")}</span>
            </button>
          ) : null}

          <div className="flex items-center gap-2.5 rounded-lg bg-bg-primary p-2.5">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
              style={{ backgroundColor: user.avatarColor }}
            >
              {getInitials(user.displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-text-primary">
                {user.displayName}
              </p>
              <p className="truncate text-[11px] text-text-muted">
                {isGlobalAdmin ? t("workspace.roleAdmin") : t("workspace.roleMember")}
              </p>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void logout()}
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
            >
              {t("workspace.logout")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void disconnect()}
              leftIcon={<Power className="h-3.5 w-3.5" />}
            >
              {t("workspace.switchMode")}
            </Button>
          </div>
        </div>
      </aside>

      <Modal
        open={spaceModalOpen}
        onClose={() => setSpaceModalOpen(false)}
        title={t("spaces.createTitle")}
        description={t("spaces.createSubtitle")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            createSpaceMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Input
            id="sidebar-new-space-name"
            label={t("common.name")}
            placeholder={t("spaces.namePlaceholder")}
            value={spaceName}
            onChange={(e) => setSpaceName(e.target.value)}
            required
          />
          <Input
            id="sidebar-new-space-desc"
            label={t("common.description")}
            placeholder={t("spaces.descPlaceholder")}
            value={spaceDesc}
            onChange={(e) => setSpaceDesc(e.target.value)}
          />
          <ColorPicker label={t("common.color")} value={spaceColor} onChange={setSpaceColor} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setSpaceModalOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={createSpaceMut.isPending}>
              {t("common.create")}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(renamingProject)}
        onClose={() => setRenamingProject(null)}
        title={t("projects.renameTitle")}
        description={t("projects.renameSubtitle")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!renamingProject) return;
            renameProjectMut.mutate({ project: renamingProject, name: renameValue });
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
            id="sidebar-rename-project-name"
            label={t("common.name")}
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            required
            autoFocus
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRenamingProject(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={renameProjectMut.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(renamingSpace)}
        onClose={() => setRenamingSpace(null)}
        title={t("spaces.renameTitle")}
        description={t("spaces.renameSubtitle")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (!renamingSpace) return;
            renameSpaceMut.mutate({ space: renamingSpace, name: renameSpaceValue });
          }}
          className="flex flex-col gap-4"
        >
          {renameSpaceError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{renameSpaceError}</span>
            </div>
          ) : null}
          <Input
            id="sidebar-rename-space-name"
            label={t("common.name")}
            value={renameSpaceValue}
            onChange={(e) => setRenameSpaceValue(e.target.value)}
            required
            autoFocus
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRenamingSpace(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={renameSpaceMut.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
