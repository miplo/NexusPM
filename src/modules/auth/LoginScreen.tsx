import { AlertCircle, ArrowLeft, Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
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

export function LoginScreen() {
  const { t } = useTranslation();
  const loading = useSessionStore((s) => s.loading);
  const error = useSessionStore((s) => s.error);
  const login = useSessionStore((s) => s.login);
  const disconnect = useSessionStore((s) => s.disconnect);
  const clearError = useSessionStore((s) => s.clearError);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    clearError();
    void login({ email, password });
  };

  return (
    <div className="flex min-h-full flex-col bg-bg-primary text-text-primary transition-colors">
      <header className="border-b border-border-default bg-bg-elevated/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-3.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void disconnect()}
            leftIcon={<ArrowLeft className="h-4 w-4" />}
          >
            {t("auth.backToLauncher")}
          </Button>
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
              {t("auth.login.badge")}
            </Badge>
            <CardTitle className="mt-2 text-xl">{t("auth.login.title")}</CardTitle>
            <CardDescription>{t("auth.login.subtitle")}</CardDescription>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              ) : null}

              <Input
                id="login-email"
                type="email"
                label={t("auth.login.email")}
                placeholder={t("auth.login.emailPlaceholder")}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                leftIcon={<Mail className="h-4 w-4" />}
                required
                autoFocus
              />

              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  label={t("auth.login.password")}
                  placeholder={t("auth.login.passwordPlaceholder")}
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

              <Button type="submit" size="lg" className="mt-1 w-full" disabled={loading}>
                {loading ? t("auth.login.submitting") : t("auth.login.submit")}
              </Button>

              <p className="text-center text-[11px] text-text-muted">
                {t("auth.adminNotice")}
              </p>
            </form>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
