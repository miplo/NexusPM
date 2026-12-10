import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  KeyRound,
  PlugZap,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type AiConnectionTestResult,
  type AiProvider,
} from "@core/ipc/client";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  requestDeleteConfirmation,
} from "@shared/index";

const PROVIDER_MODELS: Record<AiProvider, string[]> = {
  google_gemini: ["gemini-3.8-flash", "gemini-2.5-pro", "gemini-2.5-flash"],
  open_ai: ["gpt-4o", "o3-mini"],
  anthropic_claude: ["claude-sonnet-4-5", "claude-haiku-4-5"],
  local_open_ai_compatible: ["llama3.1", "qwen2.5-coder", "mistral"],
};

const PROVIDERS: { id: AiProvider; labelKey: string; descKey: string }[] = [
  {
    id: "google_gemini",
    labelKey: "ai.providers.google_gemini.label",
    descKey: "ai.providers.google_gemini.desc",
  },
  {
    id: "open_ai",
    labelKey: "ai.providers.open_ai.label",
    descKey: "ai.providers.open_ai.desc",
  },
  {
    id: "anthropic_claude",
    labelKey: "ai.providers.anthropic_claude.label",
    descKey: "ai.providers.anthropic_claude.desc",
  },
  {
    id: "local_open_ai_compatible",
    labelKey: "ai.providers.local_open_ai_compatible.label",
    descKey: "ai.providers.local_open_ai_compatible.desc",
  },
];

export function AiSettingsPanel() {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const configQuery = useQuery({
    queryKey: ["ai", "config"],
    queryFn: () => ipcClient.getAiConfig(),
  });

  const [provider, setProvider] = useState<AiProvider>("google_gemini");
  const [model, setModel] = useState("gemini-2.5-flash");
  const [localBaseUrl, setLocalBaseUrl] = useState("http://localhost:11434/v1");
  const [apiKeyInput, setApiKeyInput] = useState("");
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<AiConnectionTestResult | null>(null);

  const hydratedRef = useRef(false);

  useEffect(() => {
    if (!configQuery.data || hydratedRef.current) return;
    hydratedRef.current = true;
    setProvider(configQuery.data.provider);
    setModel(configQuery.data.model);
    setLocalBaseUrl(configQuery.data.localBaseUrl || "http://localhost:11434/v1");
  }, [configQuery.data]);

  const hasApiKey = configQuery.data?.hasAiApiKey ?? false;
  const isLocal = provider === "local_open_ai_compatible";

  const handleProviderChange = (next: AiProvider) => {
    hydratedRef.current = true;
    setProvider(next);
    setTestResult(null);
    setErrorMsg(null);
    setSavedNotice(false);
    const defaultForProvider = PROVIDER_MODELS[next][0] ?? "";
    if (next !== configQuery.data?.provider) {
      setModel(defaultForProvider);
    } else if (configQuery.data?.model) {
      setModel(configQuery.data.model);
    }
  };

  const saveMut = useMutation({
    mutationFn: () =>
      ipcClient.saveAiConfig({
        provider,
        model: model.trim() || PROVIDER_MODELS[provider][0]!,
        localBaseUrl: localBaseUrl.trim() || "http://localhost:11434/v1",
        apiKey: apiKeyInput.trim() ? apiKeyInput.trim() : null,
      }),
    onSuccess: (updated) => {
      qc.setQueryData(["ai", "config"], updated);
      setApiKeyInput("");
      setErrorMsg(null);
      setTestResult(null);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    },
    onError: (err) => {
      setSavedNotice(false);
      setErrorMsg(extractErrorMessage(err));
    },
  });

  const deleteKeyMut = useMutation({
    mutationFn: () => ipcClient.deleteAiApiKey(),
    onSuccess: (updated) => {
      qc.setQueryData(["ai", "config"], updated);
      setApiKeyInput("");
      setTestResult(null);
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const testMut = useMutation({
    mutationFn: async () => {
      // Sauvegarde d'abord les changements en attente (ex. fournisseur/modèle/clé fraîchement saisie)
      const updated = await ipcClient.saveAiConfig({
        provider,
        model: model.trim() || PROVIDER_MODELS[provider][0]!,
        localBaseUrl: localBaseUrl.trim() || "http://localhost:11434/v1",
        apiKey: apiKeyInput.trim() ? apiKeyInput.trim() : null,
      });
      qc.setQueryData(["ai", "config"], updated);
      setApiKeyInput("");
      return ipcClient.testAiConnection();
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setTestResult(res);
    },
    onError: (err) => {
      setTestResult(null);
      setErrorMsg(extractErrorMessage(err));
    },
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    saveMut.mutate();
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Sparkles className="h-4 w-4 text-brand-500" />
              {t("ai.settings.title")}
            </CardTitle>
            <CardDescription>{t("ai.settings.subtitle")}</CardDescription>
          </div>
          <Badge variant={hasApiKey ? "success" : isLocal ? "brand" : "neutral"}>
            <ShieldCheck className="h-3 w-3" />
            {hasApiKey
              ? t("ai.settings.keyStoredBadge")
              : isLocal
                ? t("ai.settings.localNoKeyBadge")
                : t("ai.settings.noKeyBadge")}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-5">
        <div className="flex items-start gap-2.5 rounded-xl border border-brand-500/25 bg-brand-50/40 px-3.5 py-2.5 text-xs text-text-secondary dark:bg-brand-50/15">
          <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-brand-600 dark:text-brand-400" />
          <span>{t("ai.settings.keyringSecurityNote")}</span>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {/* Sélecteur de fournisseur BYOK */}
          <div>
            <p className="mb-2 text-xs font-semibold text-text-primary">
              {t("ai.settings.providerLabel")}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {PROVIDERS.map((p) => {
                const selected = provider === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleProviderChange(p.id)}
                    aria-pressed={selected}
                    className={`flex flex-col gap-1 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                      selected
                        ? "border-brand-600 bg-brand-50/60 ring-1 ring-brand-500/30 dark:bg-brand-50/20"
                        : "border-border-default bg-bg-primary hover:border-border-strong"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                        <Cpu className="h-3.5 w-3.5 text-brand-500" />
                        {t(p.labelKey)}
                      </span>
                      {selected ? <Badge variant="brand">{t("ai.settings.active")}</Badge> : null}
                    </div>
                    <span className="text-[11px] text-text-muted">{t(p.descKey)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Modèle & URL locale */}
          <div className="grid gap-4 sm:grid-cols-2">
            {isLocal ? (
              <>
                <Input
                  id="ai-local-base-url"
                  label={t("ai.settings.localBaseUrlLabel")}
                  value={localBaseUrl}
                  onChange={(e) => setLocalBaseUrl(e.target.value)}
                  placeholder="http://localhost:11434/v1"
                />
                <Input
                  id="ai-local-model"
                  label={t("ai.settings.modelLabel")}
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="llama3.1"
                />
              </>
            ) : (
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="ai-model-select"
                  className="text-xs font-medium text-text-secondary"
                >
                  {t("ai.settings.modelLabel")}
                </label>
                <select
                  id="ai-model-select"
                  value={model}
                  onChange={(e) => {
                    hydratedRef.current = true;
                    setModel(e.target.value);
                  }}
                  className="h-9 rounded-lg border border-border-default bg-bg-primary px-3 text-sm text-text-primary focus:border-brand-500 focus:outline-none"
                >
                  {PROVIDER_MODELS[provider].map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Champ masqué Clé API */}
            <div className="flex flex-col gap-1.5">
              <Input
                id="ai-api-key-input"
                type="password"
                autoComplete="off"
                label={
                  isLocal
                    ? t("ai.settings.apiKeyOptionalLabel")
                    : t("ai.settings.apiKeyLabel")
                }
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  hasApiKey
                    ? t("ai.settings.apiKeyStoredPlaceholder")
                    : t("ai.settings.apiKeyPlaceholder")
                }
              />
            </div>
          </div>

          {errorMsg ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {testResult ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{testResult.message}</span>
            </div>
          ) : null}

          {savedNotice ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{t("ai.settings.savedSuccess")}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-default pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="submit"
                disabled={saveMut.isPending}
                leftIcon={<Save className="h-4 w-4" />}
              >
                {t("common.save")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={testMut.isPending}
                onClick={() => testMut.mutate()}
                leftIcon={<PlugZap className="h-4 w-4 text-brand-500" />}
              >
                {testMut.isPending ? t("ai.settings.testing") : t("ai.settings.testConnection")}
              </Button>
            </div>

            {hasApiKey ? (
              <Button
                type="button"
                variant="ghost"
                disabled={deleteKeyMut.isPending}
                onClick={() =>
                  requestDeleteConfirmation({
                    itemLabel: t("ai.settings.apiKeyItemLabel"),
                    entityType: "Windows Credential Manager",
                    details: t("ai.settings.deleteKeyDetails"),
                    onConfirm: () => deleteKeyMut.mutate(),
                  })
                }
                leftIcon={<Trash2 className="h-4 w-4 text-status-danger" />}
              >
                {t("ai.settings.deleteKey")}
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
