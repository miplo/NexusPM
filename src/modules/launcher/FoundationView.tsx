import { useQuery } from "@tanstack/react-query";
import {
  CheckCircle2,
  Cpu,
  Database,
  HardDrive,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { ipcClient, isTauriRuntime } from "@core/ipc/client";
import { MODULE_REGISTRY } from "@modules/registry";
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

export function FoundationView() {
  const { t } = useTranslation();
  const inTauri = isTauriRuntime();

  const appInfoQuery = useQuery({
    queryKey: ["system", "appInfo"],
    queryFn: () => ipcClient.getAppInfo(),
  });

  const healthQuery = useQuery({
    queryKey: ["system", "health"],
    queryFn: () => ipcClient.healthCheck(),
  });

  const handleRefresh = () => {
    void appInfoQuery.refetch();
    void healthQuery.refetch();
  };

  return (
    <div className="min-h-full bg-bg-primary text-text-primary transition-colors">
      <header className="sticky top-0 z-10 border-b border-border-default bg-bg-elevated/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <BrandLogo className="h-9 w-9 shrink-0" />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-text-primary">
                  {t("app.name")}
                </h1>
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

      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-8">
        <section className="grid gap-4 md:grid-cols-3">
          <Card className="md:col-span-2">
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Cpu className="h-4 w-4 text-brand-600 dark:text-brand-500" />
                  {t("system.ipcTitle")}
                </CardTitle>
                <CardDescription>
                  {healthQuery.isPending
                    ? t("system.ipcChecking")
                    : inTauri
                      ? t("system.ipcConnected")
                      : t("system.ipcBrowserFallback")}
                </CardDescription>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={handleRefresh}
                leftIcon={
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${healthQuery.isFetching ? "animate-spin" : ""}`}
                  />
                }
              >
                {t("system.refresh")}
              </Button>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                  <p className="text-xs text-text-muted">{t("system.version")}</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                    v{appInfoQuery.data?.version ?? "0.1.0"}
                  </p>
                </div>
                <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                  <p className="text-xs text-text-muted">{t("system.platform")}</p>
                  <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                    {appInfoQuery.data
                      ? `${appInfoQuery.data.platform}/${appInfoQuery.data.arch}`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                  <p className="text-xs text-text-muted">{t("system.defaultLocale")}</p>
                  <p className="mt-1 font-mono text-sm font-semibold uppercase text-text-primary">
                    {appInfoQuery.data?.defaultLocale ?? "fr"}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-status-success" />
                {t("modes.title")}
              </CardTitle>
              <CardDescription>{t("modes.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between rounded-lg border border-border-default bg-bg-primary px-3 py-2">
                <span className="flex items-center gap-2 text-xs font-medium">
                  <HardDrive className="h-3.5 w-3.5 text-brand-600 dark:text-brand-500" />
                  {t("modes.localTitle")}
                </span>
                <Badge variant="brand">{t("modes.localStatus")}</Badge>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border-default bg-bg-primary px-3 py-2">
                <span className="flex items-center gap-2 text-xs font-medium">
                  <Database className="h-3.5 w-3.5 text-brand-600 dark:text-brand-500" />
                  {t("modes.onlineTitle")}
                </span>
                <Badge variant="neutral">{t("modes.onlineStatus")}</Badge>
              </div>
            </CardContent>
          </Card>
        </section>

        <section className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>{t("designSystem.title")}</CardTitle>
              <CardDescription>{t("designSystem.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button leftIcon={<Plus className="h-4 w-4" />}>
                  {t("designSystem.primaryAction")}
                </Button>
                <Button variant="secondary" leftIcon={<Upload className="h-4 w-4" />}>
                  {t("designSystem.secondaryAction")}
                </Button>
                <Button variant="ghost" leftIcon={<Settings className="h-4 w-4" />}>
                  {t("designSystem.ghostAction")}
                </Button>
              </div>
              <Input
                id="preview-search"
                leftIcon={<Search className="h-4 w-4" />}
                placeholder={t("designSystem.searchPlaceholder")}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="success">
                  <CheckCircle2 className="h-3 w-3" />
                  {t("designSystem.statusReady")}
                </Badge>
                <Badge variant="warning">{t("designSystem.statusPlanned")}</Badge>
                <Badge variant="danger">{t("designSystem.statusAlert")}</Badge>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-brand-600 dark:text-brand-500" />
                {t("modules.title")}
              </CardTitle>
              <CardDescription>{t("modules.subtitle")}</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="grid gap-2 sm:grid-cols-2">
                {MODULE_REGISTRY.map((mod) => (
                  <li
                    key={mod.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs"
                  >
                    <span className="truncate font-medium text-text-primary">
                      {t(`modules.items.${mod.id}`)}
                    </span>
                    <Badge variant={mod.ready ? "success" : "neutral"}>J{mod.milestone}</Badge>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </section>
      </main>
    </div>
  );
}
