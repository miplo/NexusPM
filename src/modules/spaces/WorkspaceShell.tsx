import { useQuery } from "@tanstack/react-query";
import { Briefcase, CheckCircle2, Cloud, FolderKanban, Layers, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ipcClient } from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { useRealtimeSync } from "@core/realtime/useRealtimeSync";
import { useSessionStore } from "@core/session/useSessionStore";
import { applyCustomOrder, useAppSettingsStore } from "@core/settings/useAppSettingsStore";
import { AdminPanel } from "@modules/admin";
import { AiAssistantDrawer } from "@modules/ai";
import { AuditLogView } from "@modules/audit-export";
import { HomeCustomizeView, HomeWidgetsGrid } from "@modules/home";
import { NotificationCenter } from "@modules/notifications";
import { ProjectWorkspaceView, TemplatesLibrary } from "@modules/projects";
import { CommandPalette } from "@modules/search";
import { AppSettingsView } from "@modules/settings";
import { AboutHelpButton, Card, CardContent, LocaleToggle, ThemeToggle } from "@shared/index";
import { SpaceOverviewView } from "./SpaceOverviewView";
import { WorkspaceSidebar } from "./WorkspaceSidebar";

export function WorkspaceShell() {
  const { t } = useTranslation();
  const status = useSessionStore((s) => s.status);
  const route = useWorkspaceNavStore((s) => s.route);
  const openSpace = useWorkspaceNavStore((s) => s.openSpace);
  const spaceOrder = useAppSettingsStore((s) => s.spaceOrder);

  const isOnlineMode = status?.mode === "online_postgres";
  useRealtimeSync(isOnlineMode);

  const treeQuery = useQuery({
    queryKey: ["workspace", "tree"],
    queryFn: () => ipcClient.getWorkspaceTree(true),
  });

  const user = status?.currentUser;
  if (!user) return null;

  const rawTree = treeQuery.data ?? [];
  const tree = applyCustomOrder(rawTree, (n) => n.space.id, spaceOrder);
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

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-30 flex shrink-0 items-center justify-between gap-4 border-b border-border-default bg-bg-elevated/85 px-6 py-3 backdrop-blur-md">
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
            <AboutHelpButton />
            <LocaleToggle />
            <ThemeToggle />
          </div>
        </header>

        <div className="flex-1 overflow-auto">
          {route.kind === "admin" && user.globalRole === "ADMIN" ? (
            <AdminPanel />
          ) : route.kind === "app-settings" ? (
            <AppSettingsView />
          ) : route.kind === "audit" && user.globalRole === "ADMIN" ? (
            <AuditLogView />
          ) : route.kind === "templates" ? (
            <TemplatesLibrary />
          ) : route.kind === "home-customize" ? (
            <HomeCustomizeView userId={user.id} />
          ) : route.kind === "project" ? (
            <ProjectWorkspaceView projectId={route.projectId} activeTab={route.tab} />
          ) : selectedSpaceNode ? (
            <SpaceOverviewView node={selectedSpaceNode} />
          ) : (
            <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
              {/* Blocs fixes non modifiables : KPIs + Espaces */}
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
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {tree.map((node) => {
                    const activeCount = node.projects.filter((p) => !p.isTemplate).length;
                    const tplCount = node.projects.filter((p) => p.isTemplate).length;
                    return (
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
                              {t("workspace.spaceActiveProjectsCount", { count: activeCount })}
                              {tplCount > 0
                                ? ` · ${t("workspace.spaceTemplatesCount", { count: tplCount })}`
                                : ""}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {/* Zone personnalisable : Annonces + Cartes métier choisies en Drag & Drop */}
              <HomeWidgetsGrid userId={user.id} tree={tree} />
            </main>
          )}
        </div>

        {/* Barre compacte de sécurité active alignée en bas de l'écran */}
        <footer
          aria-label={t("workspace.securityCardTitle")}
          className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-border-default bg-bg-elevated/90 px-4 py-2 text-[11px] text-text-secondary"
        >
          <div className="flex min-w-0 items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-success" />
            <span className="font-semibold text-text-primary">
              {t("workspace.securityCardTitle")}
            </span>
            <span className="text-text-muted">({user.email})</span>
          </div>

          <div className="flex min-w-0 flex-1 items-center justify-end gap-4 overflow-hidden">
            <span
              className="hidden max-w-xs truncate font-mono text-[10px] text-text-muted lg:inline"
              title={`${isOnlineMode ? t("workspace.securityServerLabel") : t("workspace.securityVaultLabel")} : ${status?.storageLabel ?? "—"}`}
            >
              {status?.storageLabel ?? "—"}
            </span>
            <span className="flex shrink-0 items-center gap-1 font-medium text-text-primary">
              <CheckCircle2 className="h-3 w-3 text-status-success" />
              {isOnlineMode ? t("workspace.securityCipherOnline") : t("workspace.securityCipher")}
            </span>
            <span className="hidden shrink-0 items-center gap-1 font-medium text-text-primary md:flex">
              <CheckCircle2 className="h-3 w-3 text-status-success" />
              {t("workspace.securityAuth")}
            </span>
          </div>
        </footer>
      </div>
      <CommandPalette />
      <AiAssistantDrawer tree={tree} />
    </div>
  );
}
