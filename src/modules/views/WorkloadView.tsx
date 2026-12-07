import { AlertTriangle, ChevronLeft, ChevronRight, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TaskSummary, UserProfile } from "@core/ipc/client";
import { Badge, Button, Input } from "@shared/index";

interface WorkloadViewProps {
  tasks: TaskSummary[];
  users: UserProfile[];
  onSelectTask: (taskId: string) => void;
}

function startOfWeekMonday(d: Date): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function addDays(d: Date, n: number): Date {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() + n);
  return copy;
}

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function WorkloadView({ tasks, users, onSelectTask }: WorkloadViewProps) {
  const { t, i18n } = useTranslation();
  const [weekStart, setWeekStart] = useState(() => startOfWeekMonday(new Date()));
  const [weeklyCapacityHours, setWeeklyCapacityHours] = useState(35);

  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  const weeks = useMemo(() => {
    return Array.from({ length: 4 }, (_, i) => {
      const start = addDays(weekStart, i * 7);
      const end = addDays(start, 6);
      return {
        key: toIso(start),
        startIso: toIso(start),
        endIso: toIso(end),
        label: `${start.toLocaleDateString(locale, { day: "2-digit", month: "short" })} – ${end.toLocaleDateString(locale, { day: "2-digit", month: "short" })}`,
      };
    });
  }, [weekStart, locale]);

  const rows = useMemo(() => {
    const list: { id: string | null; name: string; color: string }[] = users.map((u) => ({
      id: u.id,
      name: u.displayName,
      color: u.avatarColor,
    }));
    if (tasks.some((tk) => tk.assigneeId === null)) {
      list.push({ id: null, name: t("tasks.unassigned"), color: "#64748B" });
    }
    return list;
  }, [users, tasks, t]);

  const getCellTasks = (assigneeId: string | null, startIso: string, endIso: string) => {
    return tasks.filter((tk) => {
      if (tk.assigneeId !== assigneeId) return false;
      const refDate = tk.dueDate ?? tk.startDate ?? toIso(new Date());
      return refDate >= startIso && refDate <= endIso;
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-elevated px-4 py-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-brand-600 dark:text-brand-500" />
          <span className="text-sm font-semibold">{t("workload.title")}</span>
          <div className="ml-2 flex items-center gap-1">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart((w) => addDays(w, -7))}
              aria-label="Semaine précédente"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart(startOfWeekMonday(new Date()))}
            >
              {t("calendar.today")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setWeekStart((w) => addDays(w, 7))}
              aria-label="Semaine suivante"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-text-secondary">{t("workload.weeklyCapacity")} :</span>
          <Input
            type="number"
            min={1}
            max={80}
            value={weeklyCapacityHours}
            onChange={(e) => setWeeklyCapacityHours(Math.max(1, Number(e.target.value) || 35))}
            className="h-8 w-20 text-xs"
          />
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border-default bg-bg-elevated">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border-default bg-bg-secondary/60 uppercase text-text-muted">
            <tr>
              <th className="w-52 px-4 py-3">{t("workload.member")}</th>
              {weeks.map((w) => (
                <th key={w.key} className="min-w-48 px-3 py-3">
                  {w.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-default">
            {rows.map((member) => (
              <tr key={member.id ?? "unassigned"}>
                <td className="px-4 py-3 align-top">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white"
                      style={{ backgroundColor: member.color }}
                    >
                      {member.name.slice(0, 2).toUpperCase()}
                    </span>
                    <span className="font-semibold text-text-primary">{member.name}</span>
                  </div>
                </td>
                {weeks.map((w) => {
                  const cellTasks = getCellTasks(member.id, w.startIso, w.endIso);
                  const estHours =
                    Math.round(
                      (cellTasks.reduce((sum, x) => sum + (x.estimatedMinutes ?? 60), 0) / 60) * 10,
                    ) / 10;
                  const ratio = weeklyCapacityHours > 0 ? estHours / weeklyCapacityHours : 0;
                  const pct = Math.round(ratio * 100);
                  const overloaded = ratio > 1;
                  const nearLimit = ratio >= 0.8 && ratio <= 1;

                  return (
                    <td key={w.key} className="px-3 py-3 align-top">
                      <div
                        className={`rounded-lg border p-2.5 ${
                          overloaded
                            ? "border-rose-500/40 bg-rose-500/10"
                            : nearLimit
                              ? "border-amber-500/40 bg-amber-500/10"
                              : "border-border-default bg-bg-primary"
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold">
                            {estHours}h / {weeklyCapacityHours}h
                          </span>
                          {overloaded ? (
                            <Badge variant="danger" className="text-[10px]">
                              <AlertTriangle className="h-2.5 w-2.5" />
                              {pct}% · {t("workload.overload")}
                            </Badge>
                          ) : nearLimit ? (
                            <Badge variant="warning" className="text-[10px]">
                              {pct}%
                            </Badge>
                          ) : (
                            <span className="text-[11px] text-text-muted">{pct}%</span>
                          )}
                        </div>

                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
                          <div
                            className={`h-full rounded-full ${
                              overloaded
                                ? "bg-rose-500"
                                : nearLimit
                                  ? "bg-amber-500"
                                  : "bg-emerald-500"
                            }`}
                            style={{ width: `${Math.min(100, pct)}%` }}
                          />
                        </div>

                        {cellTasks.length > 0 ? (
                          <div className="mt-2 flex flex-col gap-1">
                            {cellTasks.map((tk) => (
                              <button
                                key={tk.id}
                                type="button"
                                onClick={() => onSelectTask(tk.id)}
                                className="flex items-center justify-between gap-2 rounded bg-bg-elevated px-2 py-1 text-left text-[11px] hover:text-brand-600 cursor-pointer"
                              >
                                <span className="truncate">{tk.title}</span>
                                <span className="shrink-0 font-mono text-[10px] text-text-muted">
                                  {Math.round(((tk.estimatedMinutes ?? 60) / 60) * 10) / 10}h
                                </span>
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
