import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  FileText,
  Flame,
  FolderOpen,
  LayoutGrid,
  Megaphone,
  PieChart as PieChartIcon,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  extractErrorMessage,
  ipcClient,
  isTauriRuntime,
  type Project,
  type ProjectStatus,
  type SpaceTreeNode,
  type TaskSummary,
} from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { useSessionStore } from "@core/session/useSessionStore";
import { captureChartsFromScope, exportHomeToPdf } from "@modules/audit-export";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@shared/index";
import {
  loadHomeLayout,
  saveHomeLayout,
  type HomeWidgetId,
  type HomeWidgetLayoutItem,
} from "./homeWidgetsConfig";

interface AggregatedProjectData {
  project: Project;
  spaceName: string;
  statuses: ProjectStatus[];
  tasks: TaskSummary[];
}

export function HomeWidgetsGrid({
  userId,
  tree,
}: {
  userId: string;
  tree: SpaceTreeNode[];
}) {
  const { t } = useTranslation();
  const openProject = useWorkspaceNavStore((s) => s.openProject);
  const openHomeCustomize = useWorkspaceNavStore((s) => s.openHomeCustomize);
  const currentUserName = useSessionStore((s) => s.status?.currentUser?.displayName ?? "Utilisateur");

  const [layout, setLayout] = useState<HomeWidgetLayoutItem[]>(() => loadHomeLayout(userId));
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<{
    kind: "success" | "error";
    message: string;
    path?: string;
  } | null>(null);

  const activeProjects = useMemo(
    () =>
      tree.flatMap((node) =>
        node.projects
          .filter((p) => !p.isTemplate)
          .map((project) => ({ project, spaceName: node.space.name })),
      ),
    [tree],
  );

  const projectIdsKey = activeProjects.map((p) => p.project.id).join(",");

  const aggregatedQuery = useQuery({
    queryKey: ["home", "aggregated", projectIdsKey],
    queryFn: async (): Promise<AggregatedProjectData[]> => {
      const results = await Promise.all(
        activeProjects.map(async ({ project, spaceName }) => {
          const [details, tasks] = await Promise.all([
            ipcClient.getProjectDetails(project.id),
            ipcClient.listProjectTasks(project.id),
          ]);
          return {
            project,
            spaceName,
            statuses: details.statuses,
            tasks,
          };
        }),
      );
      return results;
    },
    enabled: activeProjects.length > 0,
  });

  const usersQuery = useQuery({
    queryKey: ["directory", "users"],
    queryFn: () => ipcClient.listDirectoryUsers(),
  });

  const notificationsQuery = useQuery({
    queryKey: ["notifications", "list"],
    queryFn: () => ipcClient.listNotifications(),
    enabled: layout.some((item) => item.id === "recent_notifications"),
  });

  const dismissWidget = (id: HomeWidgetId) => {
    const next = layout.filter((item) => item.id !== id);
    setLayout(next);
    saveHomeLayout(userId, next);
  };

  // Calculs agrégés sur l'ensemble des projets actifs
  const stats = useMemo(() => {
    const aggregated = aggregatedQuery.data ?? [];
    const users = usersQuery.data ?? [];
    const today = new Date().toISOString().slice(0, 10);
    const in14Days = new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 10);

    let todo = 0;
    let inProgress = 0;
    let done = 0;

    const projectSummaries = aggregated.map((entry) => {
      const statusMap = new Map(entry.statuses.map((s) => [s.id, s]));
      let pDone = 0;
      let pOverdue = 0;
      for (const task of entry.tasks) {
        const cat = statusMap.get(task.statusId)?.category ?? "todo";
        if (cat === "done") {
          done++;
          pDone++;
        } else if (cat === "in_progress") {
          inProgress++;
        } else {
          todo++;
        }
        if (cat !== "done" && task.dueDate && task.dueDate < today) {
          pOverdue++;
        }
      }
      const total = entry.tasks.length;
      const pct = total > 0 ? Math.round((pDone / total) * 100) : 0;
      return {
        project: entry.project,
        spaceName: entry.spaceName,
        total,
        done: pDone,
        overdue: pOverdue,
        pct,
      };
    });

    const allEnrichedTasks = aggregated.flatMap((entry) => {
      const statusMap = new Map(entry.statuses.map((s) => [s.id, s]));
      return entry.tasks.map((task) => ({
        task,
        project: entry.project,
        status: statusMap.get(task.statusId),
      }));
    });

    const openTasks = allEnrichedTasks.filter((x) => x.status?.category !== "done");

    const deadlines = openTasks
      .filter((x) => x.task.dueDate && x.task.dueDate <= in14Days)
      .sort((a, b) => (a.task.dueDate ?? "").localeCompare(b.task.dueDate ?? ""))
      .slice(0, 6);

    const priorityRank: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
    const myPriority = openTasks
      .filter(
        (x) =>
          x.task.assigneeId === userId ||
          x.task.priority === "urgent" ||
          x.task.priority === "high",
      )
      .sort((a, b) => (priorityRank[a.task.priority] ?? 2) - (priorityRank[b.task.priority] ?? 2))
      .slice(0, 6);

    // Charge par collaborateur (heures estimées sur tâches ouvertes, défaut 2h si non estimée)
    const hoursByUser = new Map<string, { hours: number; tasks: number }>();
    for (const x of openTasks) {
      if (!x.task.assigneeId) continue;
      const cur = hoursByUser.get(x.task.assigneeId) ?? { hours: 0, tasks: 0 };
      const mins = x.task.estimatedMinutes ?? 120;
      hoursByUser.set(x.task.assigneeId, {
        hours: cur.hours + mins / 60,
        tasks: cur.tasks + 1,
      });
    }

    const workloadRows = users.map((u) => {
      const info = hoursByUser.get(u.id) ?? { hours: 0, tasks: 0 };
      const rounded = Math.round(info.hours * 10) / 10;
      return {
        id: u.id,
        name: u.displayName,
        hours: rounded,
        tasks: info.tasks,
        loadPct: Math.min(150, Math.round((rounded / 40) * 100)),
        overloaded: rounded > 40,
      };
    });

    const totalTasks = todo + inProgress + done;
    const completionPct = totalTasks > 0 ? Math.round((done / totalTasks) * 100) : 0;

    return {
      today,
      todo,
      inProgress,
      done,
      totalTasks,
      completionPct,
      projectSummaries,
      deadlines,
      myPriority,
      workloadRows,
    };
  }, [aggregatedQuery.data, usersQuery.data, userId]);

  const statusChartData = [
    { name: t("projects.statuses.categories.todo"), value: stats.todo, color: "#64748B" },
    {
      name: t("projects.statuses.categories.in_progress"),
      value: stats.inProgress,
      color: "#3B82F6",
    },
    { name: t("projects.statuses.categories.done"), value: stats.done, color: "#10B981" },
  ];

  const renderWidget = (item: HomeWidgetLayoutItem) => {
    const spanClass = item.span === "full" ? "lg:col-span-2" : "";

    switch (item.id) {
      case "announcements":
        return (
          <Card
            key={item.id}
            className={`${spanClass} border-brand-500/30 bg-gradient-to-br from-brand-500/8 via-bg-elevated to-bg-elevated`}
          >
            <CardHeader className="flex-row items-start justify-between gap-3 pb-3">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-600 dark:text-brand-400">
                  <Megaphone className="h-4.5 w-4.5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle className="text-sm">{t("home.announcements.title")}</CardTitle>
                    <Badge variant="brand">v2.1.6</Badge>
                    <Badge variant="neutral">GNU AGPL-3.0</Badge>
                  </div>
                  <CardDescription>{t("home.announcements.subtitle")}</CardDescription>
                </div>
              </div>
              <button
                type="button"
                onClick={() => dismissWidget("announcements")}
                aria-label={t("home.announcements.dismiss")}
                title={t("home.announcements.dismiss")}
                className="rounded-lg p-1 text-text-muted transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-border-default bg-bg-primary/80 p-3.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {t("home.announcements.recentTitle")}
                  </p>
                  <ul className="mt-2 flex flex-col gap-1.5 text-xs text-text-secondary">
                    <li>• {t("home.announcements.recent1")}</li>
                    <li>• {t("home.announcements.recent2")}</li>
                    <li>• {t("home.announcements.recent3")}</li>
                  </ul>
                </div>
                <div className="rounded-xl border border-border-default bg-bg-primary/80 p-3.5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-brand-600 dark:text-brand-400">
                    <Sparkles className="h-3.5 w-3.5" />
                    {t("home.announcements.upcomingTitle")}
                  </p>
                  <ul className="mt-2 flex flex-col gap-1.5 text-xs text-text-secondary">
                    <li>• {t("home.announcements.upcoming1")}</li>
                    <li>• {t("home.announcements.upcoming2")}</li>
                    <li>• {t("home.announcements.upcoming3")}</li>
                  </ul>
                </div>
              </div>
              <details className="rounded-xl border border-border-default bg-bg-primary/60 px-3.5 py-2.5 text-xs">
                <summary className="cursor-pointer font-semibold text-text-secondary hover:text-text-primary">
                  {t("home.announcements.historyTitle")}
                </summary>
                <ul className="mt-2 flex flex-col gap-1 text-[11px] leading-relaxed text-text-muted">
                  <li>• <strong>v2.1.5</strong> — {t("home.announcements.history215")}</li>
                  <li>• <strong>v2.1.4</strong> — {t("home.announcements.history214")}</li>
                  <li>• <strong>v2.1.3</strong> — {t("home.announcements.history213")}</li>
                  <li>• <strong>v2.1.2</strong> — {t("home.announcements.history212")}</li>
                  <li>• <strong>v2.1.1</strong> — {t("home.announcements.history211")}</li>
                  <li>• <strong>v2.1.0</strong> — {t("home.announcements.history210")}</li>
                  <li>• <strong>v2.0.3</strong> — {t("home.announcements.history203")}</li>
                  <li>• <strong>v2.0.2</strong> — {t("home.announcements.history202")}</li>
                  <li>• <strong>v2.0.1</strong> — {t("home.announcements.history201")}</li>
                  <li>• <strong>v2.0.0</strong> — {t("home.announcements.history200")}</li>
                  <li>• <strong>v1.1.1</strong> — {t("home.announcements.history111")}</li>
                  <li>• <strong>v1.1.0</strong> — {t("home.announcements.history110")}</li>
                  <li>• <strong>v1.0.4</strong> — {t("home.announcements.history104")}</li>
                  <li>• <strong>v1.0.3</strong> — {t("home.announcements.history103")}</li>
                  <li>• <strong>v1.0.2</strong> — {t("home.announcements.history102")}</li>
                  <li>• <strong>v1.0.1</strong> — {t("home.announcements.history101")}</li>
                </ul>
              </details>
            </CardContent>
          </Card>
        );

      case "active_projects":
        return (
          <Card key={item.id} className={spanClass}>
            <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <Briefcase className="h-4 w-4 text-emerald-500" />
                <CardTitle className="text-sm">{t("home.widgets.active_projects.title")}</CardTitle>
              </div>
              <Badge variant="neutral">{stats.projectSummaries.length}</Badge>
            </CardHeader>
            <CardContent>
              {stats.projectSummaries.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border-default p-4 text-center text-xs text-text-muted">
                  {t("home.widgets.active_projects.empty")}
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {stats.projectSummaries.map((ps) => (
                    <button
                      key={ps.project.id}
                      type="button"
                      onClick={() => openProject(ps.project.id, "dashboard")}
                      className="flex flex-col gap-2 rounded-xl border border-border-default bg-bg-primary p-3 text-left transition-colors hover:border-brand-500/50 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: ps.project.color }}
                          />
                          <span className="truncate text-xs font-semibold">{ps.project.name}</span>
                          <span className="hidden truncate text-[11px] text-text-muted sm:inline">
                            · {ps.spaceName}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {ps.overdue > 0 ? (
                            <Badge variant="danger">{ps.overdue} retard</Badge>
                          ) : null}
                          <span className="font-mono text-xs font-semibold text-text-primary">
                            {ps.pct}%
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-secondary">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${ps.pct}%`,
                            backgroundColor: ps.project.color,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-text-muted">
                        <span>
                          {ps.done} / {ps.total} {t("home.widgets.active_projects.tasksDone")}
                        </span>
                        {ps.project.dueDate ? <span>Échéance : {ps.project.dueDate}</span> : null}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        );

      case "status_overview":
        return (
          <Card
            key={item.id}
            className={spanClass}
            data-pdf-chart-card="true"
            data-pdf-chart-title={t("home.widgets.status_overview.title")}
            data-pdf-chart-span={item.span}
            data-pdf-chart-legend={JSON.stringify(
              statusChartData.map((d) => ({
                label: d.name,
                color: d.color,
                value: String(d.value),
              })),
            )}
          >
            <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
              <div className="flex items-center gap-2">
                <PieChartIcon className="h-4 w-4 text-violet-500" />
                <CardTitle className="text-sm">{t("home.widgets.status_overview.title")}</CardTitle>
              </div>
              <Badge variant="success">{stats.completionPct}%</Badge>
            </CardHeader>
            <CardContent>
              {stats.totalTasks === 0 ? (
                <p className="rounded-lg border border-dashed border-border-default p-6 text-center text-xs text-text-muted">
                  {t("home.widgets.status_overview.empty")}
                </p>
              ) : (
                <div className="grid items-center gap-3 sm:grid-cols-2">
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={statusChartData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={42}
                          outerRadius={66}
                          paddingAngle={3}
                        >
                          {statusChartData.map((d) => (
                            <Cell key={d.name} fill={d.color} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {statusChartData.map((d) => (
                      <div
                        key={d.name}
                        className="flex items-center justify-between rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs"
                      >
                        <span className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: d.color }}
                          />
                          {d.name}
                        </span>
                        <span className="font-mono font-semibold">{d.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        );

      case "team_workload":
        return (
          <Card
            key={item.id}
            className={spanClass}
            data-pdf-chart-card="true"
            data-pdf-chart-title={t("home.widgets.team_workload.title")}
            data-pdf-chart-span={item.span}
            data-pdf-chart-legend={JSON.stringify(
              stats.workloadRows.map((row) => ({
                label: row.name,
                color: row.overloaded ? "#EF4444" : "#3B82F6",
                value: `${row.hours}h (${row.loadPct}%)`,
              })),
            )}
          >
            <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-sky-500" />
                <CardTitle className="text-sm">{t("home.widgets.team_workload.title")}</CardTitle>
              </div>
              <span className="text-[11px] text-text-muted">Base 40h</span>
            </CardHeader>
            <CardContent>
              {stats.workloadRows.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border-default p-6 text-center text-xs text-text-muted">
                  {t("common.empty")}
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="h-40 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={stats.workloadRows}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 8, bottom: 4 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                        <XAxis type="number" fontSize={11} unit="h" />
                        <YAxis dataKey="name" type="category" width={100} fontSize={11} />
                        <Tooltip />
                        <Bar dataKey="hours" radius={[0, 6, 6, 0]}>
                          {stats.workloadRows.map((row) => (
                            <Cell
                              key={row.id}
                              fill={row.overloaded ? "#EF4444" : "#3B82F6"}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {stats.workloadRows.map((row) => (
                      <span
                        key={row.id}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] ${
                          row.overloaded
                            ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300"
                            : "border-border-default bg-bg-primary text-text-secondary"
                        }`}
                      >
                        <span className="font-medium">{row.name}</span>
                        <span className="font-mono">{row.loadPct}%</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        );

      case "upcoming_deadlines":
        return (
          <Card key={item.id} className={spanClass}>
            <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-amber-500" />
                <CardTitle className="text-sm">
                  {t("home.widgets.upcoming_deadlines.title")}
                </CardTitle>
              </div>
              <Badge variant="neutral">{stats.deadlines.length}</Badge>
            </CardHeader>
            <CardContent>
              {stats.deadlines.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border-default p-6 text-center text-xs text-text-muted">
                  {t("home.widgets.upcoming_deadlines.empty")}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {stats.deadlines.map(({ task, project }) => {
                    const isOverdue = Boolean(task.dueDate && task.dueDate < stats.today);
                    return (
                      <li key={task.id}>
                        <button
                          type="button"
                          onClick={() => openProject(project.id, "list", task.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-left text-xs transition-colors hover:border-brand-500/50 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-text-primary">{task.title}</p>
                            <p className="truncate text-[11px] text-text-muted">{project.name}</p>
                          </div>
                          <Badge variant={isOverdue ? "danger" : "warning"}>
                            {isOverdue ? <AlertTriangle className="h-3 w-3" /> : null}
                            {task.dueDate}
                          </Badge>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        );

      case "my_priority_tasks":
        return (
          <Card key={item.id} className={spanClass}>
            <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-rose-500" />
                <CardTitle className="text-sm">
                  {t("home.widgets.my_priority_tasks.title")}
                </CardTitle>
              </div>
              <Badge variant="neutral">{stats.myPriority.length}</Badge>
            </CardHeader>
            <CardContent>
              {stats.myPriority.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border-default p-6 text-center text-xs text-text-muted">
                  {t("home.widgets.my_priority_tasks.empty")}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {stats.myPriority.map(({ task, project, status }) => (
                    <li key={task.id}>
                      <button
                        type="button"
                        onClick={() => openProject(project.id, "list", task.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-left text-xs transition-colors hover:border-brand-500/50 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-text-primary">{task.title}</p>
                          <p className="truncate text-[11px] text-text-muted">
                            {project.name}
                            {status ? ` · ${status.name}` : ""}
                          </p>
                        </div>
                        <Badge
                          variant={
                            task.priority === "urgent"
                              ? "danger"
                              : task.priority === "high"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {t(`tasks.priorities.${task.priority}`)}
                        </Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        );

      case "recent_notifications":
        return (
          <Card key={item.id} className={spanClass}>
            <CardHeader className="flex-row items-center justify-between gap-2 pb-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-indigo-500" />
                <CardTitle className="text-sm">
                  {t("home.widgets.recent_notifications.title")}
                </CardTitle>
              </div>
              <Badge variant="neutral">{(notificationsQuery.data ?? []).length}</Badge>
            </CardHeader>
            <CardContent>
              {(notificationsQuery.data ?? []).length === 0 ? (
                <p className="rounded-lg border border-dashed border-border-default p-6 text-center text-xs text-text-muted">
                  {t("notifications.empty")}
                </p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {(notificationsQuery.data ?? []).slice(0, 5).map((n) => (
                    <li
                      key={n.id}
                      className="rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs"
                    >
                      <p className="font-medium text-text-primary">{n.title}</p>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-text-muted">{n.body}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        );
    }
  };

  const totalTemplates = tree.reduce(
    (sum, n) => sum + n.projects.filter((p) => p.isTemplate).length,
    0,
  );

  const handleExportHomePdf = async () => {
    setExportingPdf(true);
    setPdfFeedback(null);
    try {
      const charts = await captureChartsFromScope("home");
      const savedPath = await exportHomeToPdf({
        userName: currentUserName,
        spacesCount: tree.length,
        activeProjectsCount: activeProjects.length,
        templatesCount: totalTemplates,
        totalTasks: stats.totalTasks,
        completionPct: stats.completionPct,
        charts,
        projects: stats.projectSummaries.map((ps) => ({
          projectName: ps.project.name,
          spaceName: ps.spaceName,
          done: ps.done,
          total: ps.total,
          overdue: ps.overdue,
          pct: ps.pct,
          dueDate: ps.project.dueDate,
        })),
        deadlines: stats.deadlines.map(({ task, project }) => ({
          taskTitle: task.title,
          projectName: project.name,
          dueDate: task.dueDate ?? "",
          isOverdue: Boolean(task.dueDate && task.dueDate < stats.today),
        })),
      });
      setPdfFeedback({
        kind: "success",
        message: t("export.exportSuccess", { path: savedPath }),
        path: savedPath,
      });
    } catch (err) {
      setPdfFeedback({
        kind: "error",
        message: extractErrorMessage(err),
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <section className="flex flex-col gap-4" data-pdf-charts-scope="home">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-text-primary">
            {t("home.customSectionTitle")}
          </h2>
          <p className="text-xs text-text-muted">{t("home.customSectionSubtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={exportingPdf}
            onClick={() => void handleExportHomePdf()}
            leftIcon={<FileText className="h-3.5 w-3.5 text-rose-600" />}
          >
            {t("export.exportPdf")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={openHomeCustomize}
            leftIcon={<LayoutGrid className="h-3.5 w-3.5" />}
          >
            {t("home.customizeButton")}
          </Button>
        </div>
      </div>

      {pdfFeedback ? (
        <div
          role={pdfFeedback.kind === "error" ? "alert" : "status"}
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            pdfFeedback.kind === "error"
              ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
              : "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {pdfFeedback.kind === "error" ? (
              <AlertCircle className="h-4 w-4 shrink-0" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            )}
            <span className="break-all">{pdfFeedback.message}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {pdfFeedback.path && isTauriRuntime() ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void ipcClient.revealExportedFile(pdfFeedback.path!)}
                leftIcon={<FolderOpen className="h-3.5 w-3.5" />}
              >
                {t("export.revealFile")}
              </Button>
            ) : null}
            <button
              type="button"
              onClick={() => setPdfFeedback(null)}
              aria-label={t("common.close")}
              className="rounded p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {layout.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
            <LayoutGrid className="h-8 w-8 text-text-muted" />
            <p className="text-sm font-medium text-text-primary">{t("home.emptyWidgetsTitle")}</p>
            <p className="max-w-md text-xs text-text-secondary">{t("home.emptyWidgetsDesc")}</p>
            <Button size="sm" onClick={openHomeCustomize}>
              {t("home.customizeButton")}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">{layout.map(renderWidget)}</div>
      )}
    </section>
  );
}
