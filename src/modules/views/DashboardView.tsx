import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  FileText,
  Flag,
  Flame,
  FolderOpen,
  LayoutGrid,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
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
  type TaskPriority,
  type TaskSummary,
  type UserProfile,
} from "@core/ipc/client";
import { useSessionStore } from "@core/session/useSessionStore";
import { captureChartsFromScope, exportProjectToPdf } from "@modules/audit-export";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@shared/index";
import { PRIORITY_COLORS } from "./filterUtils";
import { ProjectDashboardCustomizePanel } from "./ProjectDashboardCustomizePanel";
import {
  loadProjectDashboardLayout,
  resetProjectDashboardLayout,
  saveProjectDashboardLayout,
  type ProjectWidgetLayoutItem,
} from "./projectDashboardWidgetsConfig";

interface DashboardViewProps {
  projectId: string;
  project?: Project;
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  users: UserProfile[];
  onSelectTask?: (taskId: string) => void;
}

export function DashboardView({
  projectId,
  project,
  tasks,
  allTasks,
  statuses,
  users,
  onSelectTask,
}: DashboardViewProps) {
  const { t } = useTranslation();
  const userId = useSessionStore((s) => s.status?.currentUser?.id ?? "anonymous");

  const [customizing, setCustomizing] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<{
    kind: "success" | "error";
    message: string;
    path?: string;
  } | null>(null);
  const [layout, setLayout] = useState<ProjectWidgetLayoutItem[]>(() =>
    loadProjectDashboardLayout(userId, projectId),
  );

  // Recharger le layout spécifique lorsqu'on change de projet ou d'utilisateur
  useEffect(() => {
    setLayout(loadProjectDashboardLayout(userId, projectId));
    setCustomizing(false);
    setPdfFeedback(null);
  }, [userId, projectId]);

  const handleExportDashboardPdf = async () => {
    if (!project) return;
    setExportingPdf(true);
    setPdfFeedback(null);
    try {
      const charts = await captureChartsFromScope("project-dashboard");
      const savedPath = await exportProjectToPdf(
        project,
        allTasks && allTasks.length > 0 ? allTasks : tasks,
        statuses,
        users,
        { charts, includeKpiBar: true },
      );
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

  const updateLayout = (next: ProjectWidgetLayoutItem[]) => {
    setLayout(next);
    saveProjectDashboardLayout(userId, projectId, next);
  };

  const handleResetLayout = () => {
    setLayout(resetProjectDashboardLayout(userId, projectId));
  };

  const stats = useMemo(() => {
    const timePool = allTasks && allTasks.length > 0 ? allTasks : tasks;
    const doneStatusIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
    const todayIso = new Date().toISOString().slice(0, 10);
    const in14Days = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);

    const total = tasks.length;
    const completed = tasks.filter((tItem) => doneStatusIds.has(tItem.statusId)).length;
    const progressPct = total > 0 ? Math.round((completed / total) * 100) : 0;
    const overdue = tasks.filter(
      (tItem) =>
        tItem.dueDate && tItem.dueDate < todayIso && !doneStatusIds.has(tItem.statusId),
    ).length;
    const milestones = tasks.filter((tItem) => tItem.isMilestone).length;
    const estimatedHours =
      Math.round(
        (timePool.reduce((sum, x) => sum + (x.estimatedMinutes ?? 0), 0) / 60) * 10,
      ) / 10;
    const trackedHours =
      Math.round((timePool.reduce((sum, x) => sum + x.trackedSeconds, 0) / 3600) * 10) / 10;

    const byStatus = statuses.map((st) => ({
      name: st.name,
      count: tasks.filter((x) => x.statusId === st.id).length,
      color: st.color,
    }));

    const byPriority = (["urgent", "high", "normal", "low"] as TaskPriority[]).map((p) => ({
      name: t(`tasks.priorities.${p}`),
      count: tasks.filter((x) => x.priority === p).length,
      color: PRIORITY_COLORS[p],
    }));

    const userMap = new Map<string, { name: string; estimated: number; tracked: number }>();
    for (const task of timePool) {
      const key = task.assigneeId ?? "__unassigned__";
      const label =
        users.find((u) => u.id === task.assigneeId)?.displayName ?? t("tasks.unassigned");
      const entry = userMap.get(key) ?? { name: label, estimated: 0, tracked: 0 };
      entry.estimated += (task.estimatedMinutes ?? 0) / 60;
      entry.tracked += task.trackedSeconds / 3600;
      userMap.set(key, entry);
    }
    const workload = Array.from(userMap.values()).map((w) => ({
      name: w.name,
      estimated: Math.round(w.estimated * 10) / 10,
      tracked: Math.round(w.tracked * 10) / 10,
    }));

    // Tendance cumulée basée sur les dates d'échéance (ou création)
    const datesSet = new Set<string>();
    for (const task of tasks) {
      datesSet.add(task.dueDate ?? task.createdAt.slice(0, 10));
    }
    const sortedDates = Array.from(datesSet).sort();
    let cumPlanned = 0;
    let cumDone = 0;
    const burndown = sortedDates.map((d) => {
      const onDate = tasks.filter((x) => (x.dueDate ?? x.createdAt.slice(0, 10)) === d);
      cumPlanned += onDate.length;
      cumDone += onDate.filter((x) => doneStatusIds.has(x.statusId)).length;
      return {
        date: d.slice(5),
        planned: cumPlanned,
        completed: cumDone,
      };
    });

    const upcomingDeadlines = timePool
      .filter(
        (tk) =>
          tk.dueDate &&
          !doneStatusIds.has(tk.statusId) &&
          tk.dueDate <= in14Days,
      )
      .sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""))
      .slice(0, 8);

    const priorityTasks = timePool
      .filter(
        (tk) =>
          !doneStatusIds.has(tk.statusId) &&
          (tk.priority === "urgent" || tk.priority === "high"),
      )
      .sort((a, b) => {
        if (a.priority === b.priority) return (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
        return a.priority === "urgent" ? -1 : 1;
      })
      .slice(0, 8);

    const milestoneTasks = timePool
      .filter((tk) => tk.isMilestone)
      .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));

    return {
      todayIso,
      doneStatusIds,
      total,
      completed,
      progressPct,
      overdue,
      milestones,
      estimatedHours,
      trackedHours,
      byStatus,
      byPriority,
      workload,
      burndown,
      upcomingDeadlines,
      priorityTasks,
      milestoneTasks,
    };
  }, [tasks, allTasks, statuses, users, t]);

  const renderWidget = (item: ProjectWidgetLayoutItem) => {
    const spanClass = item.span === "full" ? "lg:col-span-2" : "";

    switch (item.id) {
      case "by_status":
        return (
          <Card
            key={item.id}
            className={spanClass}
            data-pdf-chart-card="true"
            data-pdf-chart-title={t("dashboard.byStatus")}
            data-pdf-chart-span={item.span}
            data-pdf-chart-legend={JSON.stringify(
              stats.byStatus.map((s) => ({ label: s.name, color: s.color, value: String(s.count) })),
            )}
          >
            <CardHeader>
              <CardTitle className="text-sm">{t("dashboard.byStatus")}</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.byStatus}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                    {stats.byStatus.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        );

      case "by_priority":
        return (
          <Card
            key={item.id}
            className={spanClass}
            data-pdf-chart-card="true"
            data-pdf-chart-title={t("dashboard.byPriority")}
            data-pdf-chart-span={item.span}
            data-pdf-chart-legend={JSON.stringify(
              stats.byPriority
                .filter((p) => p.count > 0)
                .map((p) => ({ label: p.name, color: p.color, value: String(p.count) })),
            )}
          >
            <CardHeader>
              <CardTitle className="text-sm">{t("dashboard.byPriority")}</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={stats.byPriority.filter((p) => p.count > 0)}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {stats.byPriority
                      .filter((p) => p.count > 0)
                      .map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        );

      case "workload_by_assignee":
        return (
          <Card
            key={item.id}
            className={spanClass}
            data-pdf-chart-card="true"
            data-pdf-chart-title={t("dashboard.workloadByAssignee")}
            data-pdf-chart-span={item.span}
            data-pdf-chart-legend={JSON.stringify([
              { label: t("dashboard.estimatedHours"), color: "#6366F1" },
              { label: t("dashboard.trackedHours"), color: "#10B981" },
            ])}
          >
            <CardHeader>
              <CardTitle className="text-sm">{t("dashboard.workloadByAssignee")}</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.workload}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar
                    dataKey="estimated"
                    name={t("dashboard.estimatedHours")}
                    fill="#6366F1"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="tracked"
                    name={t("dashboard.trackedHours")}
                    fill="#10B981"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        );

      case "burndown":
        return (
          <Card
            key={item.id}
            className={spanClass}
            data-pdf-chart-card="true"
            data-pdf-chart-title={t("dashboard.burndown")}
            data-pdf-chart-span={item.span}
            data-pdf-chart-legend={JSON.stringify([
              { label: t("dashboard.planned"), color: "#6366F1" },
              { label: t("dashboard.completed"), color: "#10B981" },
            ])}
          >
            <CardHeader>
              <CardTitle className="text-sm">{t("dashboard.burndown")}</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={stats.burndown}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Area
                    type="monotone"
                    dataKey="planned"
                    name={t("dashboard.planned")}
                    stroke="#6366F1"
                    fill="#6366F1"
                    fillOpacity={0.18}
                  />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    name={t("dashboard.completed")}
                    stroke="#10B981"
                    fill="#10B981"
                    fillOpacity={0.25}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
        );

      case "upcoming_deadlines":
        return (
          <Card key={item.id} className={spanClass}>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <CalendarClock className="h-4 w-4 text-amber-500" />
                {t("dashboard.widgets.upcoming_deadlines.title")}
              </CardTitle>
              <Badge variant="neutral">{stats.upcomingDeadlines.length}</Badge>
            </CardHeader>
            <CardContent>
              {stats.upcomingDeadlines.length === 0 ? (
                <p className="py-6 text-center text-xs text-text-muted">
                  {t("home.widgets.upcoming_deadlines.empty")}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {stats.upcomingDeadlines.map((tk) => {
                    const isLate = Boolean(tk.dueDate && tk.dueDate < stats.todayIso);
                    return (
                      <li key={tk.id}>
                        <button
                          type="button"
                          onClick={() => onSelectTask?.(tk.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-left text-xs transition-colors hover:border-brand-500/40 cursor-pointer"
                        >
                          <span className="truncate font-medium text-text-primary">{tk.title}</span>
                          <Badge variant={isLate ? "danger" : "warning"} className="shrink-0 font-mono text-[10px]">
                            {tk.dueDate}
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

      case "priority_tasks":
        return (
          <Card key={item.id} className={spanClass}>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Flame className="h-4 w-4 text-rose-500" />
                {t("dashboard.widgets.priority_tasks.title")}
              </CardTitle>
              <Badge variant="neutral">{stats.priorityTasks.length}</Badge>
            </CardHeader>
            <CardContent>
              {stats.priorityTasks.length === 0 ? (
                <p className="py-6 text-center text-xs text-text-muted">
                  {t("home.widgets.my_priority_tasks.empty")}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {stats.priorityTasks.map((tk) => (
                    <li key={tk.id}>
                      <button
                        type="button"
                        onClick={() => onSelectTask?.(tk.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-left text-xs transition-colors hover:border-brand-500/40 cursor-pointer"
                      >
                        <span className="truncate font-medium text-text-primary">{tk.title}</span>
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                          style={{ backgroundColor: PRIORITY_COLORS[tk.priority] }}
                        >
                          {t(`tasks.priorities.${tk.priority}`)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        );

      case "milestones_list":
        return (
          <Card key={item.id} className={spanClass}>
            <CardHeader className="flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Flag className="h-4 w-4 text-amber-500" />
                {t("dashboard.widgets.milestones_list.title")}
              </CardTitle>
              <Badge variant="neutral">{stats.milestoneTasks.length}</Badge>
            </CardHeader>
            <CardContent>
              {stats.milestoneTasks.length === 0 ? (
                <p className="py-6 text-center text-xs text-text-muted">
                  {t("dashboard.widgets.milestones_list.empty")}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {stats.milestoneTasks.map((tk) => {
                    const done = stats.doneStatusIds.has(tk.statusId);
                    return (
                      <li key={tk.id}>
                        <button
                          type="button"
                          onClick={() => onSelectTask?.(tk.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-left text-xs transition-colors hover:border-brand-500/40 cursor-pointer"
                        >
                          <span
                            className={`truncate font-medium ${
                              done ? "line-through text-text-muted" : "text-text-primary"
                            }`}
                          >
                            {tk.title}
                          </span>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {tk.dueDate ? (
                              <span className="font-mono text-[10px] text-text-muted">
                                {tk.dueDate}
                              </span>
                            ) : null}
                            <Badge variant={done ? "success" : "brand"} className="text-[10px]">
                              {done
                                ? t("projects.statuses.categories.done")
                                : t("projects.statuses.categories.in_progress")}
                            </Badge>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        );
    }
  };

  return (
    <div className="flex flex-col gap-5" data-pdf-charts-scope="project-dashboard">
      {/* 4 blocs KPI fixes : Avancement, En retard, Passé / Estimé, Jalons */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-text-muted">{t("dashboard.progress")}</p>
              <p className="text-xl font-bold">
                {stats.progressPct}%{" "}
                <span className="text-xs font-normal text-text-muted">
                  ({stats.completed}/{stats.total})
                </span>
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-text-muted">{t("dashboard.overdue")}</p>
              <p className="text-xl font-bold">{stats.overdue}</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:text-brand-500">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-text-muted">{t("dashboard.timeVsEstimate")}</p>
              <p className="text-xl font-bold">
                {stats.trackedHours}h{" "}
                <span className="text-xs font-normal text-text-muted">
                  / {stats.estimatedHours}h
                </span>
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex items-center gap-3 p-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <Flag className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs text-text-muted">{t("dashboard.milestones")}</p>
              <p className="text-xl font-bold">{stats.milestones}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {customizing ? (
        <ProjectDashboardCustomizePanel
          items={layout}
          onChange={updateLayout}
          onReset={handleResetLayout}
          onBack={() => setCustomizing(false)}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-text-primary">
                {t("dashboard.customSectionTitle")}
              </h2>
              <p className="text-xs text-text-muted">{t("dashboard.customSectionSubtitle")}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {project ? (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={exportingPdf}
                  onClick={() => void handleExportDashboardPdf()}
                  leftIcon={<FileText className="h-3.5 w-3.5 text-rose-600" />}
                >
                  {t("export.exportPdf")}
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setCustomizing(true)}
                leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              >
                {t("dashboard.customizeButton")}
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
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border-default bg-bg-elevated p-8 text-center">
              <LayoutGrid className="h-8 w-8 text-text-muted" />
              <div>
                <p className="text-sm font-semibold text-text-primary">
                  {t("home.emptyWidgetsTitle")}
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  {t("dashboard.emptyWidgetsDesc")}
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => setCustomizing(true)}
                leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              >
                {t("dashboard.customizeButton")}
              </Button>
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-2">
              {layout.map((item) => renderWidget(item))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
