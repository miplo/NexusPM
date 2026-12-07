import {
  AlertCircle,
  ArrowRight,
  Database,
  FolderLock,
  HardDrive,
  KeyRound,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useSessionStore } from "@core/session/useSessionStore";
import {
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
  ThemeToggle,
} from "@shared/index";

export function LauncherScreen() {
  const { t } = useTranslation();
  const status = useSessionStore((s) => s.status);
  const loading = useSessionStore((s) => s.loading);
  const error = useSessionStore((s) => s.error);
  const connectLocal = useSessionStore((s) => s.connectLocal);

  const [showCustomPath, setShowCustomPath] = useState(false);
  const [customPath, setCustomPath] = useState("");

  const vaultExists = status?.localVaultExists ?? false;

  const handleConnectLocal = () => {
    void connectLocal(showCustomPath ? customPath : undefined);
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
                {loading
                  ? t("launcher.local.connecting")
                  : vaultExists
                    ? t("launcher.local.openAction")
                    : t("launcher.local.createAction")}
                <ArrowRight className="ml-auto h-4 w-4" />
              </Button>
            </div>
          </Card>

          <Card className="flex flex-col justify-between opacity-85">
            <div>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-bg-secondary text-text-secondary">
                    <Database className="h-5 w-5" />
                  </div>
                  <Badge variant="neutral">{t("launcher.online.badgePlanned")}</Badge>
                </div>
                <CardTitle className="mt-3 text-lg">{t("launcher.online.title")}</CardTitle>
                <CardDescription>{t("launcher.online.description")}</CardDescription>
              </CardHeader>

              <CardContent>
                <div className="flex items-start gap-2.5 rounded-lg border border-border-default bg-bg-primary p-3 text-xs text-text-secondary">
                  <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-text-muted" />
                  <span>{t("launcher.online.comingSoon")}</span>
                </div>
              </CardContent>
            </div>

            <div className="p-5 pt-2">
              <Button className="w-full" size="lg" variant="secondary" disabled>
                {t("launcher.online.action")}
              </Button>
            </div>
          </Card>
        </div>
      </main>
    </div>
  );
}
