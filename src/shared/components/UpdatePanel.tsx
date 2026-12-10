import {
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useUpdaterStore } from "@core/updater/useUpdaterStore";
import { Badge } from "./Badge";
import { Button } from "./Button";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
}

export function UpdatePanel({ currentVersion = "v2.1.1" }: { currentVersion?: string }) {
  const { t } = useTranslation();
  const status = useUpdaterStore((s) => s.status);
  const availableVersion = useUpdaterStore((s) => s.availableVersion);
  const releaseNotes = useUpdaterStore((s) => s.releaseNotes);
  const downloadedBytes = useUpdaterStore((s) => s.downloadedBytes);
  const totalBytes = useUpdaterStore((s) => s.totalBytes);
  const backupReport = useUpdaterStore((s) => s.backupReport);
  const errorMessage = useUpdaterStore((s) => s.errorMessage);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);
  const downloadAndInstall = useUpdaterStore((s) => s.downloadAndInstall);
  const restartNow = useUpdaterStore((s) => s.restartNow);

  const progressPct =
    totalBytes && totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border-default bg-bg-primary p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-xs font-bold text-text-primary">{t("updater.title")}</p>
            <Badge variant="neutral">{currentVersion}</Badge>
            {status === "available" && availableVersion ? (
              <Badge variant="success">
                <Sparkles className="h-3 w-3" />v{availableVersion}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-[11px] text-text-muted">{t("updater.subtitle")}</p>
        </div>

        <Button
          size="sm"
          variant="secondary"
          disabled={status === "checking" || status === "downloading"}
          onClick={() => void checkForUpdates({ silent: false })}
          leftIcon={
            <RefreshCw className={`h-3.5 w-3.5 ${status === "checking" ? "animate-spin" : ""}`} />
          }
        >
          {status === "checking" ? t("updater.checking") : t("updater.checkButton")}
        </Button>
      </div>

      {status === "up_to_date" ? (
        <p className="flex items-center gap-1.5 text-xs font-medium text-status-success">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {t("updater.upToDate", { version: currentVersion })}
        </p>
      ) : null}

      {status === "error" && errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {status === "available" && availableVersion ? (
        <div className="flex flex-col gap-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold text-emerald-700 dark:text-emerald-300">
              {t("updater.availableTitle", { version: availableVersion })}
            </p>
            <Button
              size="sm"
              onClick={() => void downloadAndInstall()}
              leftIcon={<Download className="h-3.5 w-3.5" />}
            >
              {t("updater.installButton")}
            </Button>
          </div>
          {releaseNotes ? (
            <p className="whitespace-pre-line text-[11px] leading-relaxed text-text-secondary">
              {releaseNotes}
            </p>
          ) : null}
          <p className="flex items-center gap-1.5 text-[11px] text-text-muted">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-status-success" />
            {t("updater.backupGuarantee")}
          </p>
        </div>
      ) : null}

      {status === "downloading" ? (
        <div className="flex flex-col gap-2 rounded-lg border border-brand-500/30 bg-brand-500/8 p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium text-text-primary">{t("updater.downloading")}</span>
            <span className="font-mono text-[11px] text-text-secondary">
              {progressPct !== null ? `${progressPct}% · ` : ""}
              {formatBytes(downloadedBytes)}
              {totalBytes ? ` / ${formatBytes(totalBytes)}` : ""}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-bg-secondary">
            <div
              className="h-full rounded-full bg-brand-500 transition-all duration-200"
              style={{ width: `${progressPct ?? 35}%` }}
            />
          </div>
          {backupReport?.backedUp && backupReport.backupPath ? (
            <p className="flex items-center gap-1.5 text-[11px] text-status-success">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              {t("updater.backupCreated", { path: backupReport.backupPath })}
            </p>
          ) : null}
        </div>
      ) : null}

      {status === "ready_to_restart" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/12 p-3 text-xs">
          <div className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{t("updater.readyToRestart")}</span>
          </div>
          <Button
            size="sm"
            onClick={() => void restartNow()}
            leftIcon={<RotateCw className="h-3.5 w-3.5" />}
          >
            {t("updater.restartButton")}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
