import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  RefreshCw,
  ScrollText,
  Search,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ipcClient } from "@core/ipc/client";
import { Badge, Button, Card, CardContent, Input } from "@shared/index";

const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

function buildPageNumbers(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages: (number | "ellipsis")[] = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("ellipsis");
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

export function AuditLogView() {
  const { t, i18n } = useTranslation();
  const [entityType, setEntityType] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(25);

  const logsQuery = useQuery({
    queryKey: ["audit", "logs", entityType, search],
    queryFn: () =>
      ipcClient.listAuditLogs({
        entityType: entityType || undefined,
        search: search || undefined,
        limit: 2000,
      }),
  });

  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  const allLogs = useMemo(() => logsQuery.data ?? [], [logsQuery.data]);
  const totalCount = allLogs.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const endIndex = Math.min(totalCount, startIndex + pageSize);
  const visibleLogs = useMemo(
    () => allLogs.slice(startIndex, endIndex),
    [allLogs, startIndex, endIndex],
  );
  const pageButtons = useMemo(
    () => buildPageNumbers(currentPage, totalPages),
    [currentPage, totalPages],
  );

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <ScrollText className="h-5 w-5 text-brand-600 dark:text-brand-500" />
            {t("audit.title")}
          </h1>
          <p className="mt-0.5 text-sm text-text-secondary">{t("audit.subtitle")}</p>
        </div>

        <Button
          size="sm"
          variant="secondary"
          onClick={() => void logsQuery.refetch()}
          leftIcon={
            <RefreshCw className={`h-3.5 w-3.5 ${logsQuery.isFetching ? "animate-spin" : ""}`} />
          }
        >
          {t("audit.refresh")}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="min-w-64 flex-1">
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={t("audit.searchPlaceholder")}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </div>
        <select
          aria-label={t("audit.entity")}
          value={entityType}
          onChange={(e) => {
            setEntityType(e.target.value);
            setPage(1);
          }}
          className="h-9 rounded-lg border border-border-default bg-bg-elevated px-3 text-sm"
        >
          <option value="">{t("audit.filterEntity")}</option>
          <option value="user">user</option>
          <option value="space">space</option>
          <option value="project">project</option>
          <option value="task">task</option>
        </select>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border-default bg-bg-secondary/60 uppercase text-text-muted">
                <tr>
                  <th className="px-4 py-3">{t("audit.date")}</th>
                  <th className="px-4 py-3">{t("audit.actor")}</th>
                  <th className="px-4 py-3">{t("audit.action")}</th>
                  <th className="px-4 py-3">{t("audit.entity")}</th>
                  <th className="px-4 py-3">{t("audit.details")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-default">
                {visibleLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-text-muted">
                      {t("common.empty")}
                    </td>
                  </tr>
                ) : (
                  visibleLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-bg-secondary/30">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-text-secondary">
                        {new Date(log.createdAt).toLocaleString(locale)}
                      </td>
                      <td className="px-4 py-2.5">
                        <span className="font-medium text-text-primary">
                          {log.actorName ?? "Système"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant="brand">{log.action}</Badge>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-text-secondary">
                        {log.entityType}
                      </td>
                      <td className="max-w-md truncate px-4 py-2.5 font-mono text-[11px] text-text-muted">
                        {log.afterJson ?? log.beforeJson ?? log.entityId}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Barre de pagination */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-default bg-bg-secondary/30 px-4 py-3 text-xs text-text-secondary">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {totalCount === 0
                  ? t("audit.pagination.empty")
                  : t("audit.pagination.showing", {
                      from: startIndex + 1,
                      to: endIndex,
                      total: totalCount,
                    })}
              </span>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-text-muted">{t("audit.pagination.perPage")}</span>
                <select
                  aria-label={t("audit.pagination.perPage")}
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1);
                  }}
                  className="h-7 rounded-md border border-border-default bg-bg-elevated px-2 text-xs text-text-primary"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <nav
              aria-label={t("audit.pagination.navLabel")}
              className="flex items-center gap-1"
            >
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage(1)}
                aria-label={t("audit.pagination.first")}
                title={t("audit.pagination.first")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-default bg-bg-elevated text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronsLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label={t("audit.pagination.previous")}
                title={t("audit.pagination.previous")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-default bg-bg-elevated text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>

              {pageButtons.map((entry, idx) =>
                entry === "ellipsis" ? (
                  <span key={`el-${idx}`} className="px-1.5 text-text-muted">
                    …
                  </span>
                ) : (
                  <button
                    key={entry}
                    type="button"
                    onClick={() => setPage(entry)}
                    aria-current={entry === currentPage ? "page" : undefined}
                    className={`inline-flex h-7 min-w-7 items-center justify-center rounded-md border px-2 font-mono text-xs transition-colors cursor-pointer ${
                      entry === currentPage
                        ? "border-brand-600 bg-brand-600 font-semibold text-white"
                        : "border-border-default bg-bg-elevated text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
                    }`}
                  >
                    {entry}
                  </button>
                ),
              )}

              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label={t("audit.pagination.next")}
                title={t("audit.pagination.next")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-default bg-bg-elevated text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage(totalPages)}
                aria-label={t("audit.pagination.last")}
                title={t("audit.pagination.last")}
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-default bg-bg-elevated text-text-secondary transition-colors hover:bg-bg-secondary hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
              >
                <ChevronsRight className="h-3.5 w-3.5" />
              </button>
            </nav>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
