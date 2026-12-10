import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Upload,
} from "lucide-react";
import { useState, type ChangeEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  isTauriRuntime,
  type CustomField,
  type Project,
  type ProjectExportBundle,
  type ProjectStatus,
  type TaskSummary,
  type UserProfile,
} from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { Button, Modal } from "@shared/index";
import {
  downloadJsonBackup,
  exportProjectToExcel,
  exportProjectToPdf,
  exportTasksToCsv,
  parseCsvOrExcelTasks,
} from "./importExportUtils";
import { captureChartsFromScope } from "./pdfChartCapture";

interface ImportExportModalProps {
  open: boolean;
  onClose: () => void;
  project: Project;
  tasks: TaskSummary[];
  statuses: ProjectStatus[];
  customFields: CustomField[];
  users: UserProfile[];
  canWrite: boolean;
  canManage: boolean;
  includeDashboardCharts?: boolean;
}

export function ImportExportModal({
  open,
  onClose,
  project,
  tasks,
  statuses,
  customFields,
  users,
  canWrite,
  canManage,
  includeDashboardCharts = false,
}: ImportExportModalProps) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const openProject = useWorkspaceNavStore((s) => s.openProject);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const [exportingKind, setExportingKind] = useState<string | null>(null);

  const runExport = async (kind: string, fn: () => Promise<string>) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setExportedPath(null);
    setExportingKind(kind);
    try {
      const savedPath = await fn();
      setExportedPath(savedPath);
      setSuccessMsg(t("export.exportSuccess", { path: savedPath }));
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    } finally {
      setExportingKind(null);
    }
  };

  const handleExportJson = () =>
    void runExport("json", async () => {
      const bundle = await ipcClient.exportProjectJson(project.id);
      return downloadJsonBackup(project.name, bundle);
    });

  const importTasksMut = useMutation({
    mutationFn: async (file: File) => {
      const rows = await parseCsvOrExcelTasks(file);
      return ipcClient.importTasksBatch(project.id, rows);
    },
    onSuccess: (created) => {
      setErrorMsg(null);
      setExportedPath(null);
      setSuccessMsg(t("export.importSuccess", { count: created.length }));
      void qc.invalidateQueries({ queryKey: ["project", project.id, "tasks"] });
      void qc.invalidateQueries({ queryKey: ["project", project.id, "allTasks"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const importJsonMut = useMutation({
    mutationFn: async (file: File) => {
      const text = await file.text();
      const bundle = JSON.parse(text) as ProjectExportBundle;
      return ipcClient.importProjectJson(project.spaceId, bundle);
    },
    onSuccess: (created) => {
      setErrorMsg(null);
      setExportedPath(null);
      setSuccessMsg(t("export.restoreSuccess"));
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      openProject(created.id, "dashboard");
      onClose();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const onCsvExcelSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      importTasksMut.mutate(file);
      e.target.value = "";
    }
  };

  const onJsonSelected = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      importJsonMut.mutate(file);
      e.target.value = "";
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("export.title")}
      description={t("export.subtitle")}
    >
      <div className="flex flex-col gap-5">
        {errorMsg ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {successMsg ? (
          <div className="flex flex-col gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-all">{successMsg}</span>
            </div>
            {exportedPath && isTauriRuntime() ? (
              <div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void ipcClient.revealExportedFile(exportedPath)}
                  leftIcon={<FolderOpen className="h-3.5 w-3.5" />}
                >
                  {t("export.revealFile")}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
            Export
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              variant="secondary"
              disabled={exportingKind !== null}
              onClick={() =>
                void runExport("csv", () => exportTasksToCsv(project, tasks, statuses, users))
              }
              leftIcon={<Download className="h-4 w-4" />}
            >
              {t("export.exportCsv")}
            </Button>
            <Button
              variant="secondary"
              disabled={exportingKind !== null}
              onClick={() =>
                void runExport("xlsx", () =>
                  exportProjectToExcel(project, tasks, statuses, customFields, users),
                )
              }
              leftIcon={<FileSpreadsheet className="h-4 w-4 text-emerald-600" />}
            >
              {t("export.exportExcel")}
            </Button>
            <Button
              variant="secondary"
              disabled={exportingKind !== null}
              onClick={() =>
                void runExport("pdf", async () => {
                  const charts = includeDashboardCharts
                    ? await captureChartsFromScope("project-dashboard")
                    : [];
                  return exportProjectToPdf(project, tasks, statuses, users, {
                    charts,
                    includeKpiBar: includeDashboardCharts,
                  });
                })
              }
              leftIcon={<FileText className="h-4 w-4 text-rose-600" />}
            >
              {t("export.exportPdf")}
            </Button>
            <Button
              variant="secondary"
              disabled={exportingKind !== null}
              onClick={handleExportJson}
              leftIcon={<FileJson className="h-4 w-4 text-brand-600" />}
            >
              {t("export.exportJson")}
            </Button>
          </div>
        </div>

        {canWrite ? (
          <div className="border-t border-border-default pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
              Import
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <label className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border-default bg-bg-primary px-3 text-xs font-medium hover:bg-bg-secondary cursor-pointer">
                <Upload className="h-4 w-4 text-brand-600" />
                {t("export.importCsvExcel")}
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  className="hidden"
                  onChange={onCsvExcelSelected}
                />
              </label>

              {canManage ? (
                <label className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-border-default bg-bg-primary px-3 text-xs font-medium hover:bg-bg-secondary cursor-pointer">
                  <FileJson className="h-4 w-4 text-brand-600" />
                  {t("export.importJson")}
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={onJsonSelected}
                  />
                </label>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
