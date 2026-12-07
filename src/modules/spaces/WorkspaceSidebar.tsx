import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Briefcase,
  ChevronDown,
  ChevronRight,
  Folder as FolderIcon,
  Home,
  Layers,
  Lock,
  LogOut,
  Plus,
  Power,
  ScrollText,
  Search,
  Shield,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ipcClient, type SpaceTreeNode } from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { useSessionStore } from "@core/session/useSessionStore";
import { Badge, BrandLogo, Button, ColorPicker, Input, Modal } from "@shared/index";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NP";
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + second).toUpperCase();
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
  const setCommandPaletteOpen = useWorkspaceNavStore((s) => s.setCommandPaletteOpen);

  const [collapsedSpaces, setCollapsedSpaces] = useState<Record<string, boolean>>({});
  const [collapsedFolders, setCollapsedFolders] = useState<Record<string, boolean>>({});
  const [spaceModalOpen, setSpaceModalOpen] = useState(false);
  const [spaceName, setSpaceName] = useState("");
  const [spaceDesc, setSpaceDesc] = useState("");
  const [spaceColor, setSpaceColor] = useState("#6366F1");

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

  if (!user) return null;

  const toggleSpace = (id: string) =>
    setCollapsedSpaces((prev) => ({ ...prev, [id]: !prev[id] }));
  const toggleFolder = (id: string) =>
    setCollapsedFolders((prev) => ({ ...prev, [id]: !prev[id] }));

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
            <>
              <button
                type="button"
                onClick={openAudit}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  route.kind === "audit"
                    ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                    : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
                }`}
              >
                <ScrollText className="h-4 w-4" />
                <span>{t("workspace.nav.audit")}</span>
              </button>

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
            </>
          ) : null}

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
            <div className="mt-1 flex flex-col gap-1">
              {tree.map((node) => {
                const collapsed = Boolean(collapsedSpaces[node.space.id]);
                const isSpaceActive =
                  route.kind === "space" && route.spaceId === node.space.id;
                const rootProjects = node.projects.filter((p) => !p.folderId);

                return (
                  <div key={node.space.id} className="flex flex-col">
                    <div
                      className={`flex items-center gap-1 rounded-lg px-1.5 py-1.5 text-xs ${
                        isSpaceActive
                          ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                          : "text-text-primary hover:bg-bg-secondary"
                      }`}
                    >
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
                    </div>

                    {!collapsed ? (
                      <div className="ml-4 flex flex-col gap-0.5 border-l border-border-default pl-2 pt-0.5">
                        {node.folders.map((folder) => {
                          const folderCollapsed = Boolean(collapsedFolders[folder.id]);
                          const folderProjects = node.projects.filter(
                            (p) => p.folderId === folder.id,
                          );
                          return (
                            <div key={folder.id} className="flex flex-col">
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
                                <div className="ml-4 flex flex-col gap-0.5">
                                  {folderProjects.map((project) => (
                                    <button
                                      key={project.id}
                                      type="button"
                                      onClick={() => openProject(project.id)}
                                      className={`flex items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                                        route.kind === "project" && route.projectId === project.id
                                          ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                                          : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
                                      }`}
                                    >
                                      {project.isTemplate ? (
                                        <Layers
                                          className="h-3.5 w-3.5 shrink-0"
                                          style={{ color: project.color }}
                                        />
                                      ) : (
                                        <Briefcase
                                          className="h-3.5 w-3.5 shrink-0"
                                          style={{ color: project.color }}
                                        />
                                      )}
                                      <span className="truncate">{project.name}</span>
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}

                        {rootProjects.map((project) => (
                          <button
                            key={project.id}
                            type="button"
                            onClick={() => openProject(project.id)}
                            className={`flex items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                              route.kind === "project" && route.projectId === project.id
                                ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                                : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
                            }`}
                          >
                            {project.isTemplate ? (
                              <Layers
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: project.color }}
                              />
                            ) : (
                              <Briefcase
                                className="h-3.5 w-3.5 shrink-0"
                                style={{ color: project.color }}
                              />
                            )}
                            <span className="truncate">{project.name}</span>
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </nav>

        <div className="border-t border-border-default p-3">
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
    </>
  );
}
