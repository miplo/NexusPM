import {
  Calendar,
  CheckCircle2,
  Compass,
  Flag,
  MapPin,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import type { CustomField, ProjectStatus, TaskSummary, UserProfile } from "@core/ipc/client";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, requestDeleteConfirmation } from "@shared/index";
import { PRIORITY_COLORS } from "./filterUtils";

type PlanSubMode = "sites" | "roadmap";

export interface PlanSite {
  id: string;
  name: string;
  x: number; // pourcentage 0..100 sur la carte vectorielle
  y: number; // pourcentage 0..100 sur la carte vectorielle
  custom?: boolean;
}

const DEFAULT_SITES: PlanSite[] = [
  { id: "paris", name: "Paris / Siège", x: 51, y: 31 },
  { id: "lille", name: "Lille", x: 56, y: 12 },
  { id: "strasbourg", name: "Strasbourg", x: 84, y: 33 },
  { id: "rennes", name: "Rennes", x: 25, y: 37 },
  { id: "nantes", name: "Nantes", x: 26, y: 48 },
  { id: "bordeaux", name: "Bordeaux", x: 31, y: 69 },
  { id: "lyon", name: "Lyon", x: 67, y: 58 },
  { id: "toulouse", name: "Toulouse", x: 46, y: 80 },
  { id: "marseille", name: "Marseille", x: 70, y: 82 },
  { id: "nice", name: "Nice", x: 84, y: 78 },
  { id: "remote", name: "Télétravail / Site distant", x: 13, y: 84 },
];

interface PersistedPlanState {
  customSites: PlanSite[];
  hiddenSiteIds: string[];
  taskSiteMap: Record<string, string>; // taskId -> siteId
}

function storageKey(projectId: string): string {
  return `nexuspm.planSites.v1.${projectId}`;
}

function loadPlanState(projectId: string): PersistedPlanState {
  try {
    const raw = window.localStorage.getItem(storageKey(projectId));
    if (!raw) return { customSites: [], hiddenSiteIds: [], taskSiteMap: {} };
    const parsed = JSON.parse(raw) as Partial<PersistedPlanState>;
    return {
      customSites: Array.isArray(parsed.customSites) ? parsed.customSites : [],
      hiddenSiteIds: Array.isArray(parsed.hiddenSiteIds)
        ? parsed.hiddenSiteIds.filter((id): id is string => typeof id === "string")
        : [],
      taskSiteMap:
        parsed.taskSiteMap && typeof parsed.taskSiteMap === "object" ? parsed.taskSiteMap : {},
    };
  } catch {
    return { customSites: [], hiddenSiteIds: [], taskSiteMap: {} };
  }
}

function savePlanState(projectId: string, state: PersistedPlanState): void {
  try {
    window.localStorage.setItem(storageKey(projectId), JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

interface PlanViewProps {
  projectId: string;
  tasks: TaskSummary[];
  allTasks?: TaskSummary[];
  statuses: ProjectStatus[];
  customFields: CustomField[];
  users: UserProfile[];
  canWrite: boolean;
  onSelectTask: (taskId: string) => void;
}

export function PlanView({
  projectId,
  tasks,
  allTasks,
  statuses,
  customFields,
  users,
  canWrite,
  onSelectTask,
}: PlanViewProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  const [subMode, setSubMode] = useState<PlanSubMode>("sites");
  const [planState, setPlanState] = useState<PersistedPlanState>(() => loadPlanState(projectId));
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [placingSite, setPlacingSite] = useState(false);
  const [draftSiteName, setDraftSiteName] = useState("");
  const [draftCoords, setDraftCoords] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setPlanState(loadPlanState(projectId));
    setSelectedSiteId(null);
  }, [projectId]);

  const updatePlan = (next: PersistedPlanState) => {
    setPlanState(next);
    savePlanState(projectId, next);
  };

  const allSites = useMemo(
    () => [
      ...DEFAULT_SITES.filter((s) => !planState.hiddenSiteIds.includes(s.id)),
      ...planState.customSites,
    ],
    [planState.customSites, planState.hiddenSiteIds],
  );

  const doneStatusIds = useMemo(
    () => new Set(statuses.filter((s) => s.category === "done").map((s) => s.id)),
    [statuses],
  );

  // Détection automatique d'un champ custom "Lieu / Site / Ville / Adresse" si présent
  const locationField = useMemo(
    () =>
      customFields.find((cf) =>
        /(lieu|site|ville|adresse|location|city|place)/i.test(cf.name),
      ),
    [customFields],
  );

  const effectiveTasks = useMemo(
    () => (allTasks && allTasks.length > 0 ? allTasks : tasks),
    [allTasks, tasks],
  );

  const resolveTaskSiteId = useMemo(() => {
    return (task: TaskSummary): string | null => {
      const explicit = planState.taskSiteMap[task.id];
      if (explicit && allSites.some((s) => s.id === explicit)) return explicit;
      if (locationField) {
        const val = task.customFieldValues[locationField.id];
        if (typeof val === "string" && val.trim()) {
          const lower = val.trim().toLowerCase();
          const match = allSites.find(
            (s) => s.name.toLowerCase().includes(lower) || lower.includes(s.id),
          );
          if (match) return match.id;
        }
      }
      return null;
    };
  }, [planState.taskSiteMap, allSites, locationField]);

  const tasksBySite = useMemo(() => {
    const map = new Map<string, TaskSummary[]>();
    const unpinned: TaskSummary[] = [];
    for (const tk of effectiveTasks) {
      const sid = resolveTaskSiteId(tk);
      if (sid) {
        const arr = map.get(sid) ?? [];
        arr.push(tk);
        map.set(sid, arr);
      } else {
        unpinned.push(tk);
      }
    }
    return { map, unpinned };
  }, [effectiveTasks, resolveTaskSiteId]);

  const assignTaskToSite = (taskId: string, siteId: string) => {
    const nextMap = { ...planState.taskSiteMap };
    if (!siteId) {
      delete nextMap[taskId];
    } else {
      nextMap[taskId] = siteId;
    }
    updatePlan({ ...planState, taskSiteMap: nextMap });
  };

  const handleMapClick = (e: MouseEvent<SVGSVGElement>) => {
    if (!placingSite || !canWrite) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * 100);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * 100);
    setDraftCoords({ x: Math.max(4, Math.min(96, x)), y: Math.max(4, Math.min(96, y)) });
  };

  const handleAddCustomSite = (e: FormEvent) => {
    e.preventDefault();
    if (!draftSiteName.trim() || !draftCoords) return;
    const newSite: PlanSite = {
      id: `custom-${Date.now()}`,
      name: draftSiteName.trim(),
      x: draftCoords.x,
      y: draftCoords.y,
      custom: true,
    };
    updatePlan({
      ...planState,
      customSites: [...planState.customSites, newSite],
    });
    setDraftSiteName("");
    setDraftCoords(null);
    setPlacingSite(false);
    setSelectedSiteId(newSite.id);
  };

  const handleRemoveSite = (site: PlanSite) => {
    requestDeleteConfirmation({
      itemLabel: site.name,
      entityType: t("confirmDelete.types.planSite"),
      onConfirm: () => {
        const nextMap = { ...planState.taskSiteMap };
        for (const [tkId, sId] of Object.entries(nextMap)) {
          if (sId === site.id) delete nextMap[tkId];
        }
        updatePlan({
          customSites: site.custom
            ? planState.customSites.filter((s) => s.id !== site.id)
            : planState.customSites,
          hiddenSiteIds: site.custom
            ? planState.hiddenSiteIds
            : Array.from(new Set([...planState.hiddenSiteIds, site.id])),
          taskSiteMap: nextMap,
        });
        if (selectedSiteId === site.id) setSelectedSiteId(null);
      },
    });
  };

  const handleRestoreDefaultSites = () => {
    updatePlan({
      ...planState,
      hiddenSiteIds: [],
    });
  };

  // Données pour le mode 2 : Plan d'action par jalons & phases mensuelles
  const roadmapData = useMemo(() => {
    const milestones = effectiveTasks
      .filter((tk) => tk.isMilestone)
      .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));

    const byMonth = new Map<string, { label: string; items: TaskSummary[] }>();
    const undated: TaskSummary[] = [];
    for (const tk of effectiveTasks) {
      const ref = tk.dueDate ?? tk.startDate;
      if (!ref) {
        undated.push(tk);
        continue;
      }
      const ym = ref.slice(0, 7);
      const [y, m] = ym.split("-").map(Number);
      const label = new Date(y || 2026, (m || 1) - 1, 1).toLocaleDateString(locale, {
        month: "long",
        year: "numeric",
      });
      const existing = byMonth.get(ym) ?? { label, items: [] };
      existing.items.push(tk);
      byMonth.set(ym, existing);
    }

    const phases = Array.from(byMonth.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, val]) => ({ key, ...val }));

    return { milestones, phases, undated };
  }, [effectiveTasks, locale]);

  const selectedSite = allSites.find((s) => s.id === selectedSiteId) ?? null;
  const selectedSiteTasks = selectedSite ? (tasksBySite.map.get(selectedSite.id) ?? []) : [];

  return (
    <div className="flex flex-col gap-4">
      {/* Barre de bascule Carte des sites / Plan d'action */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-default bg-bg-elevated px-4 py-3">
        <div className="flex items-center gap-1 rounded-lg border border-border-default bg-bg-secondary p-0.5">
          <button
            type="button"
            onClick={() => setSubMode("sites")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              subMode === "sites"
                ? "bg-bg-elevated text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            {t("planView.tabSites")}
          </button>
          <button
            type="button"
            onClick={() => setSubMode("roadmap")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
              subMode === "roadmap"
                ? "bg-bg-elevated text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            <Compass className="h-3.5 w-3.5" />
            {t("planView.tabRoadmap")}
          </button>
        </div>

        {subMode === "sites" && canWrite ? (
          <div className="flex flex-wrap items-center gap-2">
            {planState.hiddenSiteIds.length > 0 ? (
              <Button
                size="sm"
                variant="ghost"
                onClick={handleRestoreDefaultSites}
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              >
                {t("planView.restoreDefaultSites")}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant={placingSite ? "primary" : "secondary"}
              onClick={() => {
                setPlacingSite((v) => !v);
                setDraftCoords(null);
              }}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              {placingSite ? t("planView.cancelPlaceSite") : t("planView.addCustomSite")}
            </Button>
          </div>
        ) : null}
      </div>

      {subMode === "sites" ? (
        <div className="grid gap-4 lg:grid-cols-5">
          {/* Carte vectorielle interactive 100% hors-ligne */}
          <Card className="lg:col-span-3">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <MapPin className="h-4 w-4 text-brand-500" />
                  {t("planView.mapTitle")}
                </CardTitle>
                <Badge variant="neutral">
                  {t("planView.pinnedCount", {
                    count: effectiveTasks.length - tasksBySite.unpinned.length,
                    total: effectiveTasks.length,
                  })}
                </Badge>
              </div>
              {placingSite ? (
                <p className="text-xs font-medium text-brand-600 dark:text-brand-400">
                  {t("planView.clickMapHint")}
                </p>
              ) : null}
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {placingSite && draftCoords ? (
                <form
                  onSubmit={handleAddCustomSite}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-brand-500/40 bg-brand-50/40 p-2.5 dark:bg-brand-50/20"
                >
                  <Input
                    autoFocus
                    value={draftSiteName}
                    onChange={(e) => setDraftSiteName(e.target.value)}
                    placeholder={t("planView.siteNamePlaceholder")}
                    className="h-8 flex-1 text-xs"
                  />
                  <Button size="sm" type="submit">
                    {t("common.create")}
                  </Button>
                </form>
              ) : null}

              <div className="relative overflow-hidden rounded-xl border border-border-default bg-bg-secondary/50">
                <svg
                  viewBox="0 0 100 100"
                  onClick={handleMapClick}
                  className={`h-[440px] w-full select-none ${
                    placingSite ? "cursor-crosshair" : ""
                  }`}
                >
                  {/* Grille cartographique subtile */}
                  <defs>
                    <pattern id="plan-grid" width="10" height="10" patternUnits="userSpaceOnUse">
                      <path
                        d="M 10 0 L 0 0 0 10"
                        fill="none"
                        stroke="currentColor"
                        strokeOpacity="0.08"
                        strokeWidth="0.3"
                      />
                    </pattern>
                  </defs>
                  <rect width="100" height="100" fill="url(#plan-grid)" />

                  {/* Silhouette stylisée de la France métropolitaine (100% hors-ligne) */}
                  <path
                    d="M 48 9 L 61 11 L 72 20 L 86 29 L 83 44 L 77 54 L 84 68 L 88 78 L 76 84 L 62 84 L 54 89 L 36 86 L 26 78 L 28 60 L 18 46 L 14 37 L 28 29 L 39 21 Z"
                    fill="var(--brand-50)"
                    stroke="var(--brand-500)"
                    strokeOpacity="0.45"
                    strokeWidth="0.7"
                  />

                  {/* Point temporaire lors de la pose d'un site */}
                  {draftCoords ? (
                    <circle
                      cx={draftCoords.x}
                      cy={draftCoords.y}
                      r={2.2}
                      fill="var(--brand-600)"
                      stroke="#ffffff"
                      strokeWidth="0.6"
                    />
                  ) : null}

                  {/* Épingles de tous les sites */}
                  {allSites.map((site) => {
                    const siteTasks = tasksBySite.map.get(site.id) ?? [];
                    const count = siteTasks.length;
                    const isSelected = selectedSiteId === site.id;
                    const firstStatus = siteTasks[0]
                      ? statuses.find((s) => s.id === siteTasks[0]!.statusId)
                      : null;
                    const pinColor =
                      count > 0 ? (firstStatus?.color ?? "#6366F1") : "var(--text-muted)";

                    return (
                      <g
                        key={site.id}
                        transform={`translate(${site.x}, ${site.y})`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSiteId(site.id);
                        }}
                        className="cursor-pointer"
                      >
                        {isSelected ? (
                          <circle r={4.5} fill={pinColor} fillOpacity="0.22" />
                        ) : null}
                        <circle
                          r={count > 0 ? 3.1 : 2.1}
                          fill={pinColor}
                          stroke="#ffffff"
                          strokeWidth="0.6"
                        />
                        {count > 0 ? (
                          <text
                            textAnchor="middle"
                            dy="0.95"
                            fontSize="2.7"
                            fontWeight="700"
                            fill="#ffffff"
                          >
                            {count}
                          </text>
                        ) : null}
                        <text
                          y={count > 0 ? 5.8 : 4.8}
                          textAnchor="middle"
                          fontSize="2.5"
                          fontWeight={isSelected || count > 0 ? "700" : "500"}
                          fill="var(--text-primary)"
                        >
                          {site.name}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </CardContent>
          </Card>

          {/* Panneau latéral : tâches du site sélectionné + affectation rapide */}
          <div className="flex flex-col gap-4 lg:col-span-2">
            <Card>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">
                    {selectedSite ? selectedSite.name : t("planView.selectSiteTitle")}
                  </CardTitle>
                  {selectedSite && canWrite ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t("planView.removeSite")}
                      title={t("planView.removeSite")}
                      onClick={() => handleRemoveSite(selectedSite)}
                      leftIcon={<Trash2 className="h-3.5 w-3.5 text-status-danger" />}
                    >
                      {t("planView.removeSiteShort")}
                    </Button>
                  ) : null}
                </div>
              </CardHeader>
              <CardContent>
                {!selectedSite ? (
                  <p className="py-4 text-center text-xs text-text-muted">
                    {t("planView.selectSiteHint")}
                  </p>
                ) : selectedSiteTasks.length === 0 ? (
                  <p className="py-4 text-center text-xs text-text-muted">
                    {t("planView.emptySite")}
                  </p>
                ) : (
                  <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto">
                    {selectedSiteTasks.map((tk) => {
                      const st = statuses.find((s) => s.id === tk.statusId);
                      const assignee = users.find((u) => u.id === tk.assigneeId);
                      return (
                        <li
                          key={tk.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary p-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTask(tk.id)}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-brand-600 cursor-pointer"
                          >
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: st?.color ?? "#6366F1" }}
                            />
                            <span className="truncate font-medium">{tk.title}</span>
                          </button>
                          {assignee ? (
                            <span
                              title={assignee.displayName}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                              style={{ backgroundColor: assignee.avatarColor }}
                            >
                              {assignee.displayName.slice(0, 2).toUpperCase()}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>

            {/* Affectation rapide des tâches aux sites */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{t("planView.assignTasksTitle")}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="flex max-h-60 flex-col gap-1.5 overflow-y-auto">
                  {effectiveTasks.length === 0 ? (
                    <p className="py-4 text-center text-xs text-text-muted">{t("tasks.noTasks")}</p>
                  ) : (
                    effectiveTasks.map((tk) => {
                      const currentSiteId = resolveTaskSiteId(tk) ?? "";
                      return (
                        <div
                          key={tk.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-2.5 py-1.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTask(tk.id)}
                            className="min-w-0 flex-1 truncate text-left font-medium hover:text-brand-600 cursor-pointer"
                          >
                            {tk.title}
                          </button>
                          <select
                            disabled={!canWrite}
                            aria-label={`${t("planView.siteSelectLabel")} ${tk.title}`}
                            value={currentSiteId}
                            onChange={(e) => assignTaskToSite(tk.id, e.target.value)}
                            className="h-7 max-w-40 rounded border border-border-default bg-bg-elevated px-1.5 text-[11px]"
                          >
                            <option value="">— {t("planView.noSite")} —</option>
                            {allSites.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      );
                    })
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        /* Mode 2 : Plan d'action structuré par jalons & phases mensuelles */
        <div className="flex flex-col gap-4">
          {roadmapData.milestones.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Flag className="h-4 w-4 text-amber-500" />
                  {t("planView.milestonesSection")} ({roadmapData.milestones.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {roadmapData.milestones.map((m) => {
                  const done = doneStatusIds.has(m.statusId);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onSelectTask(m.id)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/35 bg-amber-500/8 p-3 text-left text-xs transition-colors hover:border-amber-500 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-text-primary">{m.title}</p>
                        <p className="mt-0.5 font-mono text-[10px] text-text-muted">
                          {m.dueDate ?? t("calendar.unscheduled")}
                        </p>
                      </div>
                      <Badge variant={done ? "success" : "warning"} className="shrink-0 text-[10px]">
                        {done
                          ? t("projects.statuses.categories.done")
                          : t("projects.statuses.categories.in_progress")}
                      </Badge>
                    </button>
                  );
                })}
              </CardContent>
            </Card>
          ) : null}

          <div className="grid gap-4 md:grid-cols-2">
            {roadmapData.phases.map((phase) => {
              const done = phase.items.filter((x) => doneStatusIds.has(x.statusId)).length;
              const pct =
                phase.items.length > 0 ? Math.round((done / phase.items.length) * 100) : 0;
              return (
                <Card key={phase.key}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle className="flex items-center gap-2 text-sm capitalize">
                        <Calendar className="h-4 w-4 text-brand-500" />
                        {phase.label}
                      </CardTitle>
                      <Badge variant="brand">
                        <CheckCircle2 className="h-3 w-3" />
                        {done}/{phase.items.length} ({pct}%)
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-2">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-subtle">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <ul className="mt-1 flex flex-col gap-1.5">
                      {phase.items.map((tk) => {
                        const st = statuses.find((s) => s.id === tk.statusId);
                        return (
                          <li key={tk.id}>
                            <button
                              type="button"
                              onClick={() => onSelectTask(tk.id)}
                              style={{ borderLeftWidth: 3, borderLeftColor: st?.color ?? "#6366F1" }}
                              className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-2.5 py-1.5 text-left text-xs hover:border-brand-500/50 cursor-pointer"
                            >
                              <span className="truncate font-medium text-text-primary">
                                {tk.title}
                              </span>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span
                                  className="h-2 w-2 rounded-full"
                                  style={{ backgroundColor: PRIORITY_COLORS[tk.priority] }}
                                />
                                {tk.dueDate ? (
                                  <span className="font-mono text-[10px] text-text-muted">
                                    {tk.dueDate}
                                  </span>
                                ) : null}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {roadmapData.undated.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">
                  {t("calendar.unscheduled")} ({roadmapData.undated.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {roadmapData.undated.map((tk) => (
                  <button
                    key={tk.id}
                    type="button"
                    onClick={() => onSelectTask(tk.id)}
                    className="rounded-lg border border-border-default bg-bg-primary px-2.5 py-1 text-xs font-medium hover:border-brand-500/50 cursor-pointer"
                  >
                    {tk.title}
                  </button>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}
