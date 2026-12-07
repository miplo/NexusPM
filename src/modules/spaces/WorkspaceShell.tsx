import {
  CheckCircle2,
  FolderKanban,
  Home,
  Lock,
  LogOut,
  Power,
  Search,
  Shield,
  ShieldCheck,
} from "lucide-react";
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
  LocaleToggle,
  ThemeToggle,
} from "@shared/index";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NP";
  const first = parts[0]?.[0] ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + second).toUpperCase();
}

export function WorkspaceShell() {
  const { t } = useTranslation();
  const status = useSessionStore((s) => s.status);
  const logout = useSessionStore((s) => s.logout);
  const disconnect = useSessionStore((s) => s.disconnect);

  const user = status?.currentUser;
  if (!user) {
    return null;
  }

  const isGlobalAdmin = user.globalRole === "ADMIN";

  return (
    <div className="flex h-full bg-bg-primary text-text-primary transition-colors">
      <aside className="flex w-64 shrink-0 flex-col border-r border-border-default bg-bg-elevated">
        <div className="flex items-center gap-2.5 border-b border-border-default px-4 py-3.5">
          <BrandLogo className="h-8 w-8 shrink-0" />
          <div className="min-w-0">
            <p className="truncate text-sm font-bold tracking-tight">{t("app.name")}</p>
            <Badge variant="success" className="mt-0.5 text-[10px]">
              <Lock className="h-2.5 w-2.5" />
              {status?.mode === "online_postgres"
                ? t("workspace.modeOnline")
                : t("workspace.modeLocal")}
            </Badge>
          </div>
        </div>

        <div className="p-3">
          <button
            type="button"
            disabled
            className="flex w-full items-center justify-between rounded-lg border border-border-default bg-bg-primary px-3 py-1.5 text-xs text-text-muted opacity-75"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              {t("workspace.searchShortcut")}
            </span>
            <kbd className="rounded border border-border-default bg-bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
              Ctrl+K
            </kbd>
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 px-3 py-1">
          <button
            type="button"
            className="flex items-center gap-2.5 rounded-lg bg-brand-50 px-3 py-2 text-xs font-semibold text-brand-700 dark:text-brand-500"
          >
            <Home className="h-4 w-4" />
            <span>{t("workspace.nav.home")}</span>
          </button>

          <button
            type="button"
            disabled
            className="flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-text-muted opacity-70"
          >
            <span className="flex items-center gap-2.5">
              <FolderKanban className="h-4 w-4" />
              {t("workspace.nav.spaces")}
            </span>
            <Badge variant="neutral" className="text-[10px]">
              {t("workspace.nav.soon")}
            </Badge>
          </button>

          {isGlobalAdmin ? (
            <button
              type="button"
              disabled
              className="flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium text-text-muted opacity-70"
            >
              <span className="flex items-center gap-2.5">
                <Shield className="h-4 w-4" />
                {t("workspace.nav.admin")}
              </span>
              <Badge variant="neutral" className="text-[10px]">
                {t("workspace.nav.soon")}
              </Badge>
            </button>
          ) : null}
        </nav>

        <div className="border-t border-border-default p-3">
          <div className="flex items-center gap-2.5 rounded-lg bg-bg-primary p-2.5">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
              style={{ backgroundColor: user.avatarColor }}
            >
              {getInitials(user.displayName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-text-primary">
                {user.displayName}
              </p>
              <p className="truncate text-[11px] text-text-muted">
                {isGlobalAdmin ? t("workspace.roleAdmin") : t("workspace.roleMember")}
              </p>
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void logout()}
              leftIcon={<LogOut className="h-3.5 w-3.5" />}
            >
              {t("workspace.logout")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void disconnect()}
              leftIcon={<Power className="h-3.5 w-3.5" />}
            >
              {t("workspace.switchMode")}
            </Button>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-auto">
        <header className="flex items-center justify-between gap-4 border-b border-border-default bg-bg-elevated/80 px-6 py-3 backdrop-blur-md">
          <div>
            <h1 className="text-base font-bold tracking-tight">
              {t("workspace.welcome", { name: user.displayName })}
            </h1>
            <p className="text-xs text-text-secondary">{t("workspace.welcomeSubtitle")}</p>
          </div>
          <div className="flex items-center gap-2.5">
            <LocaleToggle />
            <ThemeToggle />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-status-success" />
                {t("workspace.securityCardTitle")}
              </CardTitle>
              <CardDescription>{user.email}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                <p className="text-xs text-text-muted">{t("workspace.securityVaultLabel")}</p>
                <p className="mt-1 break-all font-mono text-[11px] font-medium text-text-primary">
                  {status?.storageLabel ?? "—"}
                </p>
              </div>
              <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                <p className="text-xs text-text-muted">Chiffrement</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-success" />
                  {t("workspace.securityCipher")}
                </p>
              </div>
              <div className="rounded-lg border border-border-default bg-bg-primary p-3">
                <p className="text-xs text-text-muted">Authentification</p>
                <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-text-primary">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-status-success" />
                  {t("workspace.securityAuth")}
                </p>
              </div>
            </CardContent>
          </Card>

          <div>
            <h2 className="mb-3 text-sm font-semibold text-text-secondary">
              {t("workspace.nextStepsTitle")}
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("workspace.lot1bTitle")}</CardTitle>
                  <CardDescription>{t("workspace.lot1bDesc")}</CardDescription>
                </CardHeader>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("workspace.lot1cTitle")}</CardTitle>
                  <CardDescription>{t("workspace.lot1cDesc")}</CardDescription>
                </CardHeader>
              </Card>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
