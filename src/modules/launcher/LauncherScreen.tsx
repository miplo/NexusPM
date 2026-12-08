import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Database,
  FolderLock,
  HardDrive,
  KeyRound,
  Lock,
  Pencil,
  PlugZap,
  Plus,
  Server,
  ShieldCheck,
  Trash2,
  Wifi,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type PgConnectionProfile,
  type PgConnectionTestResult,
  type PgSslMode,
} from "@core/ipc/client";
import { useSessionStore } from "@core/session/useSessionStore";
import {
  AboutHelpButton,
  Badge,
  BrandLogo,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  LocaleToggle,
  Modal,
  ThemeToggle,
  requestDeleteConfirmation,
} from "@shared/index";

interface ProfileFormState {
  id: string | null;
  name: string;
  host: string;
  port: string;
  database: string;
  username: string;
  password: string;
  sslMode: PgSslMode;
}

const EMPTY_FORM: ProfileFormState = {
  id: null,
  name: "",
  host: "localhost",
  port: "5432",
  database: "nexuspm",
  username: "nexuspm",
  password: "",
  sslMode: "prefer",
};

export function LauncherScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const status = useSessionStore((s) => s.status);
  const loading = useSessionStore((s) => s.loading);
  const error = useSessionStore((s) => s.error);
  const connectLocal = useSessionStore((s) => s.connectLocal);
  const connectOnline = useSessionStore((s) => s.connectOnline);

  const [showCustomPath, setShowCustomPath] = useState(false);
  const [customPath, setCustomPath] = useState("");
  const [connectingProfileId, setConnectingProfileId] = useState<string | null>(null);

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [form, setForm] = useState<ProfileFormState>(EMPTY_FORM);
  const [savingProfile, setSavingProfile] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<PgConnectionTestResult | null>(null);

  const profilesQuery = useQuery({
    queryKey: ["launcher", "pg-profiles"],
    queryFn: () => ipcClient.listOnlineProfiles(),
  });

  const profiles = profilesQuery.data ?? [];
  const vaultExists = status?.localVaultExists ?? false;

  const handleConnectLocal = () => {
    setConnectingProfileId(null);
    void connectLocal(showCustomPath ? customPath : undefined);
  };

  const handleConnectOnline = async (profileId: string) => {
    setConnectingProfileId(profileId);
    try {
      await connectOnline(profileId);
    } finally {
      setConnectingProfileId(null);
    }
  };

  const openCreateModal = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setTestResult(null);
    setProfileModalOpen(true);
  };

  const openEditModal = (p: PgConnectionProfile) => {
    setForm({
      id: p.id,
      name: p.name,
      host: p.host,
      port: String(p.port),
      database: p.database,
      username: p.username,
      password: "",
      sslMode: p.sslMode,
    });
    setFormError(null);
    setTestResult(null);
    setProfileModalOpen(true);
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    setFormError(null);
    setTestResult(null);
    try {
      const res = await ipcClient.testOnlineConnection({
        profileId: form.id,
        host: form.host.trim(),
        port: Number(form.port) || 5432,
        database: form.database.trim(),
        username: form.username.trim(),
        password: form.password || null,
        sslMode: form.sslMode,
      });
      setTestResult(res);
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setTestingConn(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setFormError(null);
    try {
      await ipcClient.saveOnlineProfile({
        id: form.id,
        name: form.name.trim(),
        host: form.host.trim(),
        port: Number(form.port) || 5432,
        database: form.database.trim(),
        username: form.username.trim(),
        password: form.password ? form.password : null,
        sslMode: form.sslMode,
      });
      await qc.invalidateQueries({ queryKey: ["launcher", "pg-profiles"] });
      setProfileModalOpen(false);
    } catch (err) {
      setFormError(extractErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    await ipcClient.deleteOnlineProfile(profileId);
    await qc.invalidateQueries({ queryKey: ["launcher", "pg-profiles"] });
  };

  return (
    <div className="flex min-h-full flex-col bg-bg-primary text-text-primary transition-colors">
      <header className="border-b border-border-default bg-bg-elevated/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <BrandLogo className="h-9 w-9 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight">{t("app.name")}</span>
                <Badge variant="brand">{t("app.milestoneBadge")}</Badge>
              </div>
              <p className="text-xs text-text-secondary">{t("app.tagline")}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <AboutHelpButton />
            <LocaleToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-6 px-6 py-10">
        <div className="text-center">
          <h1 className="text-2xl font-bold tracking-tight text-text-primary">
            {t("launcher.title")}
          </h1>
          <p className="mx-auto mt-2 max-w-2xl text-sm text-text-secondary">
            {t("launcher.subtitle")}
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="mx-auto flex w-full max-w-3xl items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="grid gap-5 md:grid-cols-2">
          {/* Mode Local Offline */}
          <Card className="flex flex-col justify-between border-brand-500/40 ring-1 ring-brand-500/15">
            <div>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:text-brand-500">
                    <HardDrive className="h-5 w-5" />
                  </div>
                  <Badge variant="success">
                    <Lock className="h-3 w-3" />
                    {t("launcher.local.badgeReady")}
                  </Badge>
                </div>
                <CardTitle className="mt-3 text-lg">{t("launcher.local.title")}</CardTitle>
                <CardDescription>{t("launcher.local.description")}</CardDescription>
              </CardHeader>

              <CardContent className="flex flex-col gap-3">
                <div className="rounded-lg border border-border-default bg-bg-primary p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-text-secondary">
                      {t("launcher.local.vaultPathLabel")}
                    </span>
                    <Badge variant={vaultExists ? "brand" : "neutral"}>
                      {vaultExists
                        ? t("launcher.local.vaultExists")
                        : t("launcher.local.vaultNew")}
                    </Badge>
                  </div>
                  <p className="mt-1.5 break-all font-mono text-[11px] text-text-muted">
                    {status?.defaultVaultPath ?? "—"}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCustomPath((v) => !v)}
                  className="self-start text-xs font-medium text-brand-600 hover:underline dark:text-brand-500 cursor-pointer"
                >
                  {t("launcher.local.customPathToggle")}
                </button>

                {showCustomPath ? (
                  <Input
                    id="custom-vault-path"
                    value={customPath}
                    onChange={(e) => setCustomPath(e.target.value)}
                    placeholder={t("launcher.local.customPathPlaceholder")}
                    leftIcon={<FolderLock className="h-4 w-4" />}
                  />
                ) : null}
              </CardContent>
            </div>

            <div className="p-5 pt-2">
              <Button
                className="w-full"
                size="lg"
                disabled={loading}
                onClick={handleConnectLocal}
                leftIcon={<ShieldCheck className="h-4 w-4" />}
              >
                {loading && !connectingProfileId
                  ? t("launcher.local.connecting")
                  : vaultExists
                    ? t("launcher.local.openAction")
                    : t("launcher.local.createAction")}
                <ArrowRight className="ml-auto h-4 w-4" />
              </Button>
            </div>
          </Card>

          {/* Mode Online PostgreSQL */}
          <Card className="flex flex-col justify-between border-emerald-500/35 ring-1 ring-emerald-500/15">
            <div>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                    <Database className="h-5 w-5" />
                  </div>
                  <Badge variant="success">
                    <Wifi className="h-3 w-3" />
                    {t("launcher.online.badgeReady")}
                  </Badge>
                </div>
                <CardTitle className="mt-3 text-lg">{t("launcher.online.title")}</CardTitle>
                <CardDescription>{t("launcher.online.description")}</CardDescription>
              </CardHeader>

              <CardContent className="flex flex-col gap-2.5">
                {profiles.length === 0 ? (
                  <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-border-default bg-bg-primary p-3 text-xs text-text-secondary">
                    <Server className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                    <span>{t("launcher.online.emptyProfiles")}</span>
                  </div>
                ) : (
                  <div className="flex max-h-48 flex-col gap-2 overflow-y-auto pr-0.5">
                    {profiles.map((p) => {
                      const isConnecting = loading && connectingProfileId === p.id;
                      return (
                        <div
                          key={p.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-semibold">{p.name}</span>
                              <Badge variant={p.sslMode === "disable" ? "neutral" : "brand"}>
                                {p.sslMode === "disable" ? "local" : "TLS"}
                              </Badge>
                            </div>
                            <p className="truncate font-mono text-[11px] text-text-muted">
                              {p.username}@{p.host}:{p.port}/{p.database}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              aria-label={t("launcher.online.editProfile")}
                              className="rounded-md p-1.5 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                requestDeleteConfirmation({
                                  itemLabel: `${p.name} (${p.host}:${p.port}/${p.database})`,
                                  entityType: t("confirmDelete.types.pgProfile"),
                                  onConfirm: () => handleDeleteProfile(p.id),
                                })
                              }
                              aria-label={t("launcher.online.deleteProfile")}
                              className="rounded-md p-1.5 text-text-muted hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                            <Button
                              size="sm"
                              disabled={loading}
                              onClick={() => void handleConnectOnline(p.id)}
                              leftIcon={<PlugZap className="h-3.5 w-3.5" />}
                            >
                              {isConnecting
                                ? t("launcher.online.connecting")
                                : t("launcher.online.connect")}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </div>

            <div className="p-5 pt-2">
              <Button
                className="w-full"
                size="lg"
                variant="secondary"
                onClick={openCreateModal}
                leftIcon={<Plus className="h-4 w-4" />}
              >
                {t("launcher.online.addProfile")}
              </Button>
            </div>
          </Card>
        </div>
      </main>

      {/* Modale Création / Édition profil PostgreSQL */}
      <Modal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        title={
          form.id ? t("launcher.online.modalTitleEdit") : t("launcher.online.modalTitleCreate")
        }
      >
        <form onSubmit={handleSaveProfile} className="flex flex-col gap-3.5">
          {formError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          ) : null}

          {testResult ? (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {t("launcher.online.testSuccess", {
                  latency: testResult.latencyMs,
                  tls: testResult.tlsUsed
                    ? t("launcher.online.tlsActive")
                    : t("launcher.online.tlsOff"),
                  version: testResult.serverVersion.split(" ").slice(0, 2).join(" "),
                })}
              </span>
            </div>
          ) : null}

          <Input
            id="pg-profile-name"
            label={t("launcher.online.name")}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder={t("launcher.online.namePlaceholder")}
            required
          />

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Input
                id="pg-profile-host"
                label={t("launcher.online.host")}
                value={form.host}
                onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))}
                placeholder={t("launcher.online.hostPlaceholder")}
                required
              />
            </div>
            <Input
              id="pg-profile-port"
              type="number"
              label={t("launcher.online.port")}
              value={form.port}
              onChange={(e) => setForm((f) => ({ ...f, port: e.target.value }))}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              id="pg-profile-database"
              label={t("launcher.online.database")}
              value={form.database}
              onChange={(e) => setForm((f) => ({ ...f, database: e.target.value }))}
              placeholder={t("launcher.online.databasePlaceholder")}
              required
            />
            <Input
              id="pg-profile-username"
              label={t("launcher.online.username")}
              value={form.username}
              onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
              placeholder={t("launcher.online.usernamePlaceholder")}
              required
            />
          </div>

          <Input
            id="pg-profile-password"
            type="password"
            label={t("launcher.online.password")}
            value={form.password}
            onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
            placeholder={
              form.id
                ? t("launcher.online.passwordEditHint")
                : t("launcher.online.passwordPlaceholder")
            }
            leftIcon={<KeyRound className="h-4 w-4" />}
            required={!form.id}
          />

          <div className="flex flex-col gap-1.5">
            <label htmlFor="pg-profile-ssl" className="text-xs font-medium text-text-secondary">
              {t("launcher.online.sslMode")}
            </label>
            <select
              id="pg-profile-ssl"
              value={form.sslMode}
              onChange={(e) => setForm((f) => ({ ...f, sslMode: e.target.value as PgSslMode }))}
              className="h-9 rounded-lg border border-border-default bg-bg-elevated px-3 text-sm text-text-primary focus:border-brand-500 focus:outline-none"
            >
              <option value="require">{t("launcher.online.sslRequire")}</option>
              <option value="prefer">{t("launcher.online.sslPrefer")}</option>
              <option value="disable">{t("launcher.online.sslDisable")}</option>
            </select>
          </div>

          <p className="flex items-center gap-1.5 text-[11px] text-text-muted">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            {t("launcher.online.keyringNote")}
          </p>

          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-border-default pt-3">
            <Button
              type="button"
              variant="secondary"
              disabled={testingConn}
              onClick={() => void handleTestConnection()}
              leftIcon={<PlugZap className="h-4 w-4" />}
            >
              {testingConn ? t("launcher.online.testing") : t("launcher.online.testButton")}
            </Button>

            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => setProfileModalOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={savingProfile}>
                {t("common.save")}
              </Button>
            </div>
          </div>
        </form>
      </Modal>
    </div>
  );
}
