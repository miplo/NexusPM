import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Settings,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type AiActionPlan,
  type AiExecutionReport,
  type SpaceTreeNode,
} from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { Badge, Button } from "@shared/index";
import { AiValidationSasModal } from "./AiValidationSasModal";

interface AiAssistantDrawerProps {
  tree: SpaceTreeNode[];
}

export function AiAssistantDrawer({ tree }: AiAssistantDrawerProps) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const route = useWorkspaceNavStore((s) => s.route);
  const openProject = useWorkspaceNavStore((s) => s.openProject);
  const openAppSettings = useWorkspaceNavStore((s) => s.openAppSettings);

  const [open, setOpen] = useState(false);
  const [selectedSpaceId, setSelectedSpaceId] = useState("");
  const [targetProjectId, setTargetProjectId] = useState("");
  const [prompt, setPrompt] = useState("");
  const [drawerError, setDrawerError] = useState<string | null>(null);
  const [sasError, setSasError] = useState<string | null>(null);
  const [pendingPlan, setPendingPlan] = useState<AiActionPlan | null>(null);
  const [lastReport, setLastReport] = useState<AiExecutionReport | null>(null);

  // Espaces sur lesquels l'utilisateur dispose au minimum du rôle Contributeur ou Administrateur (RBAC)
  const writableSpaces = useMemo(
    () =>
      tree.filter(
        (n) =>
          n.space.effectiveRole === "ADMIN" || n.space.effectiveRole === "CONTRIBUTOR",
      ),
    [tree],
  );

  const canUseAi = writableSpaces.length > 0;

  // Synchroniser automatiquement l'espace / projet cible avec le contexte de navigation courant
  useEffect(() => {
    if (writableSpaces.length === 0) return;
    if (route.kind === "space") {
      if (writableSpaces.some((n) => n.space.id === route.spaceId)) {
        setSelectedSpaceId(route.spaceId);
        setTargetProjectId("");
        return;
      }
    }
    if (route.kind === "project") {
      const owner = writableSpaces.find((n) =>
        n.projects.some((p) => p.id === route.projectId),
      );
      if (owner) {
        setSelectedSpaceId(owner.space.id);
        setTargetProjectId(route.projectId);
        return;
      }
    }
    if (!selectedSpaceId || !writableSpaces.some((n) => n.space.id === selectedSpaceId)) {
      setSelectedSpaceId(writableSpaces[0]!.space.id);
      setTargetProjectId("");
    }
  }, [route, writableSpaces, selectedSpaceId]);

  // Raccourci clavier global Ctrl+J (ou Cmd+J)
  useEffect(() => {
    if (!canUseAi) return;
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape" && open && !pendingPlan) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canUseAi, open, pendingPlan]);

  const aiConfigQuery = useQuery({
    queryKey: ["ai", "config"],
    queryFn: () => ipcClient.getAiConfig(),
    enabled: open,
  });

  const usersQuery = useQuery({
    queryKey: ["directory", "users"],
    queryFn: () => ipcClient.listDirectoryUsers(),
    enabled: open || Boolean(pendingPlan),
  });

  const activeSpaceNode = writableSpaces.find((n) => n.space.id === selectedSpaceId);
  const spaceProjects = useMemo(
    () => (activeSpaceNode?.projects ?? []).filter((p) => !p.isTemplate),
    [activeSpaceNode],
  );

  const needsApiKeySetup =
    aiConfigQuery.data !== undefined &&
    aiConfigQuery.data.provider !== "local_open_ai_compatible" &&
    !aiConfigQuery.data.hasAiApiKey;

  const generateMut = useMutation({
    mutationFn: (vars: {
      previousPlan?: AiActionPlan | null;
      refinementInstruction?: string | null;
    }) =>
      ipcClient.generateAiActionPlan({
        spaceId: selectedSpaceId,
        targetProjectId: targetProjectId || null,
        prompt: prompt.trim(),
        locale: i18n.language?.startsWith("en") ? "en" : "fr",
        previousPlan: vars.previousPlan ?? null,
        refinementInstruction: vars.refinementInstruction ?? null,
      }),
    onSuccess: (plan) => {
      setDrawerError(null);
      setSasError(null);
      setLastReport(null);
      setPendingPlan(plan);
    },
    onError: (err) => {
      const msg = extractErrorMessage(err);
      if (pendingPlan) {
        setSasError(msg);
      } else {
        setDrawerError(msg);
      }
    },
  });

  const executeMut = useMutation({
    mutationFn: (validatedPlan: AiActionPlan) =>
      ipcClient.executeAiActionPlan(selectedSpaceId, validatedPlan),
    onSuccess: (report) => {
      setSasError(null);
      setDrawerError(null);
      setPendingPlan(null);
      setLastReport(report);
      setPrompt("");
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      void qc.invalidateQueries({ queryKey: ["home", "aggregated"] });
      for (const pid of report.touchedProjectIds) {
        void qc.invalidateQueries({ queryKey: ["project", pid] });
      }
    },
    onError: (err) => setSasError(extractErrorMessage(err)),
  });

  if (!canUseAi) return null;

  const quickSuggestions = [
    t("ai.drawer.suggestions.fullProject"),
    t("ai.drawer.suggestions.phasesMilestones"),
    t("ai.drawer.suggestions.subtasksEstimates"),
  ];

  const handleGenerateSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSpaceId || !prompt.trim()) return;
    setDrawerError(null);
    generateMut.mutate({});
  };

  const handlePromptKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && prompt.trim() && !generateMut.isPending) {
      e.preventDefault();
      generateMut.mutate({});
    }
  };

  const firstTouchedProjectId =
    lastReport?.createdProjectIds[0] ?? lastReport?.touchedProjectIds[0] ?? null;

  return (
    <>
      {/* Bouton flottant sur le bord droit de l'application (raccourci Ctrl+J) */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("ai.drawer.openButton")}
        title={`${t("ai.drawer.openButton")} (Ctrl+J)`}
        className={`fixed right-0 top-1/2 z-30 flex -translate-y-1/2 items-center gap-2 rounded-l-xl border border-r-0 border-brand-500/40 bg-brand-600 px-3 py-2.5 text-xs font-semibold text-white shadow-lg transition-all duration-200 hover:bg-brand-700 hover:pr-4 cursor-pointer ${
          open ? "translate-x-full opacity-0 pointer-events-none" : "translate-x-0 opacity-100"
        }`}
      >
        <Sparkles className="h-4 w-4 shrink-0" />
        <span className="hidden sm:inline">{t("ai.drawer.buttonShort")}</span>
        <kbd className="hidden rounded bg-white/20 px-1 py-0.5 font-mono text-[10px] md:inline">
          Ctrl+J
        </kbd>
      </button>

      {/* Overlay léger lorsque le tiroir est ouvert */}
      {open ? (
        <div
          className="fixed inset-0 z-30 bg-slate-950/30 backdrop-blur-[1px] transition-opacity"
          onMouseDown={() => {
            if (!generateMut.isPending) setOpen(false);
          }}
        />
      ) : null}

      {/* Tiroir latéral droit glissant avec effet de vitesse */}
      <aside
        role="dialog"
        aria-label={t("ai.drawer.title")}
        aria-hidden={!open}
        className={`fixed inset-y-0 right-0 z-40 flex w-full max-w-md flex-col border-l border-border-default bg-bg-elevated shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          open ? "translate-x-0" : "translate-x-full pointer-events-none"
        }`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-default px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500/15 text-brand-600 dark:text-brand-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-text-primary">{t("ai.drawer.title")}</h2>
                <Badge variant="brand">BYOK</Badge>
              </div>
              <p className="text-[11px] text-text-muted">
                {aiConfigQuery.data
                  ? `${aiConfigQuery.data.model}`
                  : t("ai.drawer.subtitle")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                openAppSettings("ai");
              }}
              aria-label={t("ai.drawer.openSettings")}
              title={t("ai.drawer.openSettings")}
              className="rounded-lg p-1.5 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("common.close")}
              title={`${t("common.close")} (Esc)`}
              className="rounded-lg p-1.5 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
          {needsApiKeySetup ? (
            <div className="flex flex-col gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3.5 text-xs text-amber-800 dark:text-amber-200">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{t("ai.drawer.missingKeyBanner")}</span>
              </div>
              <div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setOpen(false);
                    openAppSettings("ai");
                  }}
                  leftIcon={<Settings className="h-3.5 w-3.5" />}
                >
                  {t("ai.drawer.configureNow")}
                </Button>
              </div>
            </div>
          ) : null}

          {lastReport ? (
            <div
              role="status"
              className="flex flex-col gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-200"
            >
              <div className="flex items-center gap-2 font-semibold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{t("ai.drawer.executionSuccessTitle")}</span>
              </div>
              <p className="text-[11px]">
                {t("ai.drawer.executionSuccessDetail", {
                  projects: lastReport.projectsCreated,
                  milestones: lastReport.milestonesCreated,
                  tasks: lastReport.tasksCreated,
                  subtasks: lastReport.subtasksCreated,
                  updated: lastReport.tasksUpdated,
                  deps: lastReport.dependenciesCreated,
                })}
              </p>
              {firstTouchedProjectId ? (
                <div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      openProject(firstTouchedProjectId, "list");
                      setOpen(false);
                    }}
                    leftIcon={<ArrowRight className="h-3.5 w-3.5" />}
                  >
                    {t("ai.drawer.openResultProject")}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <form onSubmit={handleGenerateSubmit} className="flex flex-1 flex-col gap-4">
            {/* Sélecteurs Espace & Projet cible */}
            <div className="grid gap-3">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="ai-target-space"
                  className="text-xs font-medium text-text-secondary"
                >
                  {t("ai.drawer.targetSpace")}
                </label>
                <select
                  id="ai-target-space"
                  value={selectedSpaceId}
                  onChange={(e) => {
                    setSelectedSpaceId(e.target.value);
                    setTargetProjectId("");
                  }}
                  className="h-9 rounded-lg border border-border-default bg-bg-primary px-3 text-xs text-text-primary focus:border-brand-500 focus:outline-none"
                >
                  {writableSpaces.map((n) => (
                    <option key={n.space.id} value={n.space.id}>
                      {n.space.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label
                  htmlFor="ai-target-project"
                  className="text-xs font-medium text-text-secondary"
                >
                  {t("ai.drawer.targetProject")}
                </label>
                <select
                  id="ai-target-project"
                  value={targetProjectId}
                  onChange={(e) => setTargetProjectId(e.target.value)}
                  className="h-9 rounded-lg border border-border-default bg-bg-primary px-3 text-xs text-text-primary focus:border-brand-500 focus:outline-none"
                >
                  <option value="">{t("ai.drawer.newProjectOption")}</option>
                  {spaceProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Suggestions rapides contextuelles */}
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                {t("ai.drawer.quickSuggestionsTitle")}
              </span>
              <div className="flex flex-col gap-1.5">
                {quickSuggestions.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setPrompt(s)}
                    className="rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-left text-xs text-text-secondary transition-colors hover:border-brand-500/50 hover:text-text-primary cursor-pointer"
                  >
                    ✦ {s}
                  </button>
                ))}
              </div>
            </div>

            {/* Zone de prompt multi-lignes */}
            <div className="flex flex-1 flex-col gap-1.5">
              <label
                htmlFor="ai-prompt-textarea"
                className="text-xs font-medium text-text-secondary"
              >
                {t("ai.drawer.promptLabel")}
              </label>
              <textarea
                id="ai-prompt-textarea"
                rows={6}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={handlePromptKeyDown}
                placeholder={t("ai.drawer.promptPlaceholder")}
                className="min-h-32 flex-1 resize-y rounded-xl border border-border-default bg-bg-primary p-3 text-xs leading-relaxed text-text-primary placeholder:text-text-muted focus:border-brand-500 focus:outline-none"
              />
              <span className="text-[10px] text-text-muted">{t("ai.drawer.sasNotice")}</span>
            </div>

            {drawerError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{drawerError}</span>
              </div>
            ) : null}

            <Button
              type="submit"
              disabled={generateMut.isPending || !prompt.trim() || !selectedSpaceId}
              leftIcon={
                generateMut.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Wand2 className="h-4 w-4" />
                )
              }
            >
              {generateMut.isPending
                ? t("ai.drawer.generating")
                : t("ai.drawer.generateButton")}
            </Button>
          </form>
        </div>
      </aside>

      {/* SAS de validation humain interactif avant toute écriture en BDD */}
      <AiValidationSasModal
        open={Boolean(pendingPlan)}
        plan={pendingPlan}
        users={usersQuery.data ?? []}
        applying={executeMut.isPending}
        refining={generateMut.isPending}
        errorMsg={sasError}
        onClose={() => {
          setPendingPlan(null);
          setSasError(null);
        }}
        onApply={(validated) => executeMut.mutate(validated)}
        onRefine={(currentPlan, instruction) =>
          generateMut.mutate({
            previousPlan: currentPlan,
            refinementInstruction: instruction,
          })
        }
      />
    </>
  );
}
