import { useQuery } from "@tanstack/react-query";
import { Briefcase, CheckCircle2, Cloud, FolderKanban, Layers, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ipcClient } from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { useRealtimeSync } from "@core/realtime/useRealtimeSync";
import { useSessionStore } from "@core/session/useSessionStore";
import { AdminPanel } from "@modules/admin";
import { AuditLogView } from "@modules/audit-export";
import { NotificationCenter } from "@modules/notifications";
import { ProjectWorkspaceView, TemplatesLibrary } from "@modules/projects";
import { CommandPalette } from "@modules/search";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  LocaleToggle,
  ThemeToggle,
} from "@shared/index";
import { SpaceOverviewView } from "./SpaceOverviewView";
import { WorkspaceSidebar } from "./WorkspaceSidebar";

export function WorkspaceShell() {
  const { t } = useTranslation();
  const status = useSessionStore((s) => s.status);
  const route = useWorkspaceNavStore((s) => s.route);
  const openSpace = useWorkspaceNavStore((s) => s.openSpace);

  const isOnlineMode = status?.mode === "online_postgres";
  useRealtimeSync(isOnlineMode);

  const treeQuery = useQuery({
    queryKey: ["workspace", "tree"],
    queryFn: () => ipcClient.getWorkspaceTree(true),
  });

  const user = status?.currentUser;
  if (!user) return null;

  const tree = treeQuery.data ?? [];
  const totalProjects = tree.reduce(
    (sum, n) => sum + n.projects.filter((p) => !p.isTemplate).length,
    0,
  );
  const totalTemplates = tree.reduce(
    (sum, n) => sum + n.projects.filter((p) => p.isTemplate).length,
    0,
  );

  const selectedSpaceNode =
    route.kind === "space" ? tree.find((n) => n.space.id === route.spaceId) : undefined;

  return (
    <div className="flex h-full bg-bg-primary text-text-primary transition-colors">
      <WorkspaceSidebar tree={tree} />

      <div className="flex min-w-0 flex-1 flex-col overflow-auto">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-border-default bg-bg-elevated/85 px-6 py-3 backdrop-blur-md">
          <div>
            <h1 className="text-base font-bold tracking-tight">
              {t("workspace.welcome", { name: user.displayName })}
            </h1>
            <p className="text-xs text-text-secondary">{t("workspace.welcomeSubtitle")}</p>
          </div>
          <div className="flex items-center gap-2.5">
            {isOnlineMode && (
              <span
                className="hidden items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-700 sm:inline-flex dark:text-emerald-300"
                title={status?.storageLabel ?? ""}
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                <Cloud className="h-3 w-3" />
                {t("workspace.onlineLive")}
              </span>
            )}
            <NotificationCenter />
            <LocaleToggle />
            <ThemeToggle />
          </div>
        </header>

        <div className="flex-1">
          {route.kind === "admin" && user.globalRole === "ADMIN" ? (
            <AdminPanel />
          ) : route.kind === "audit" && user.globalRole === "ADMIN" ? (
            <AuditLogView />
          ) : route.kind === "templates" ? (
            <TemplatesLibrary />
          ) : route.kind === "project" ? (
            <ProjectWorkspaceView projectId={route.projectId} activeTab={route.tab} />
          ) : selectedSpaceNode ? (
            <SpaceOverviewView node={selectedSpaceNode} />
          ) : (
            <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <Card>
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:text-brand-500">
                      <FolderKanban className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-xs text-text-muted">{t("workspace.quickStats.spaces")}</p>
                      <p className="text-xl font-bold">{tree.length}</p>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                      <Briefcase className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-xs text-text-muted">
                        {t("workspace.quickStats.projects")}
                      </p>
                      <p className="text-xl font-bold">{totalProjects}</p>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardContent className="flex items-center gap-3 p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400">
                      <Layers className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-xs text-text-muted">
                        {t("workspace.quickStats.templates")}
                      </p>
                      <p className="text-xl font-bold">{totalTemplates}</p>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {tree.length > 0 ? (
                <div className="grid gap-3 sm:grid-cols-2">
                  {tree.map((node) => (
                    <button
                      key={node.space.id}
                      type="button"
                      onClick={() => openSpace(node.space.id)}
                      className="flex items-center justify-between rounded-xl border border-border-default bg-bg-elevated p-4 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className="h-3.5 w-3.5 rounded-sm"
                          style={{ backgroundColor: node.space.color }}
                        />
                        <div>
                          <p className="text-sm font-semibold">{node.space.name}</p>
                          <p className="text-xs text-text-muted">
                            {node.projects.length} {t("spaces.projectsTitle").toLowerCase()}
                          </p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <ShieldCheck className="h-4 w-4 text-status-success" />
                    {t("workspace.securityCardTitle")}
                  </CardTitle>
                  <CardDescription>{user.email}</CardDescription>
                </CardHeader>
                <CardContent className="grid gap-3 md:grid-cols-3">
                  <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                    <p className="text-xs text-text-muted">{t("workspace.securityVaultLabel")}</p>
                    <p className="mt-1 break-all font-mono text-[11px] font-medium">
                      {status?.storageLabel ?? "—"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                    <p className="text-xs text-text-muted">Chiffrement</p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-success" />
                      {t("workspace.securityCipher")}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                    <p className="text-xs text-text-muted">Authentification</p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-success" />
                      {t("workspace.securityAuth")}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </main>
          )}
        </div>
      </div>
      <CommandPalette />
    </div>
  );
}
