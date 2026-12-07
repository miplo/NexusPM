import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  User,
} from "lucide-react";
import { useState, type FormEvent } from "react";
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

export function FirstAdminWizard() {
  const { t, i18n } = useTranslation();
  const loading = useSessionStore((s) => s.loading);
  const storeError = useSessionStore((s) => s.error);
  const setupFirstAdmin = useSessionStore((s) => s.setupFirstAdmin);
  const disconnect = useSessionStore((s) => s.disconnect);
  const clearError = useSessionStore((s) => s.clearError);

  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = localError ?? storeError;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearError();

    if (password.length < 8) {
      setLocalError(t("auth.setup.passwordTooShort"));
      return;
    }
    if (password !== confirmPassword) {
      setLocalError(t("auth.setup.passwordMismatch"));
      return;
    }

    void setupFirstAdmin({
      displayName,
      email,
      password,
      confirmPassword,
      locale: i18n.language?.slice(0, 2) || "fr",
    });
  };

  return (
    <div className="flex min-h-full flex-col bg-bg-primary text-text-primary transition-colors">
      <header className="border-b border-border-default bg-bg-elevated/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void disconnect()}
              leftIcon={<ArrowLeft className="h-4 w-4" />}
            >
              {t("auth.backToLauncher")}
            </Button>
          </div>
          <div className="flex items-center gap-2.5">
            <LocaleToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-10">
        <Card>
          <CardHeader className="items-center text-center">
            <BrandLogo className="h-11 w-11" />
            <Badge variant="brand" className="mt-2">
              <ShieldCheck className="h-3 w-3" />
              {t("auth.setup.badge")}
            </Badge>
            <CardTitle className="mt-2 text-xl">{t("auth.setup.title")}</CardTitle>
            <CardDescription>{t("auth.setup.subtitle")}</CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              {displayedError ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{displayedError}</span>
                </div>
              ) : null}

              <Input
                id="setup-display-name"
                label={t("auth.setup.displayName")}
                placeholder={t("auth.setup.displayNamePlaceholder")}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                leftIcon={<User className="h-4 w-4" />}
                required
                autoFocus
              />

              <Input
                id="setup-email"
                type="email"
                label={t("auth.setup.email")}
                placeholder={t("auth.setup.emailPlaceholder")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                leftIcon={<Mail className="h-4 w-4" />}
                required
              />

              <div className="relative">
                <Input
                  id="setup-password"
                  type={showPassword ? "text" : "password"}
                  label={t("auth.setup.password")}
                  placeholder={t("auth.setup.passwordPlaceholder")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  leftIcon={<Lock className="h-4 w-4" />}
                  className="pr-10"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label="Toggle password visibility"
                  className="absolute right-2.5 top-7 text-text-muted hover:text-text-primary cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <Input
                id="setup-confirm-password"
                type={showPassword ? "text" : "password"}
                label={t("auth.setup.confirmPassword")}
                placeholder={t("auth.setup.passwordPlaceholder")}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                leftIcon={<Lock className="h-4 w-4" />}
                required
              />

              <Button type="submit" size="lg" className="mt-1 w-full" disabled={loading}>
                {loading ? t("auth.setup.submitting") : t("auth.setup.submit")}
              </Button>

              <p className="text-center text-[11px] text-text-muted">
                {t("auth.securityBadge")}
              </p>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
