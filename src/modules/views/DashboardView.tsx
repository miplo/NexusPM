import { AlertTriangle, CheckCircle2, Clock, Flag } from "lucide-react";
import { useMemo } from "react";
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
import type { ProjectStatus, TaskPriority, TaskSummary, UserProfile } from "@core/ipc/client";
import { Card, CardContent, CardHeader, CardTitle } from "@shared/index";
import { PRIORITY_COLORS } from "./filterUtils";

interface DashboardViewProps {
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  users: UserProfile[];
}

export function DashboardView({ tasks, allTasks, statuses, users }: DashboardViewProps) {
  const { t } = useTranslation();

  const stats = useMemo(() => {
    const timePool = allTasks && allTasks.length > 0 ? allTasks : tasks;
    const doneStatusIds = new Set(statuses.filter((s) => s.category === "done").map((s) => s.id));
    const todayIso = new Date().toISOString().slice(0, 10);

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

    return {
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
    };
  }, [tasks, allTasks, statuses, users, t]);

  return (
    <div className="flex flex-col gap-5">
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

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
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

        <Card>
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

        <Card>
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

        <Card>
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
      </div>
    </div>
  );
}
