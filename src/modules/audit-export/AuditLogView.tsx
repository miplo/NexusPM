import { useQuery } from "@tanstack/react-query";
import { RefreshCw, ScrollText, Search } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ipcClient } from "@core/ipc/client";
import { Badge, Button, Card, CardContent, Input } from "@shared/index";

export function AuditLogView() {
  const { t, i18n } = useTranslation();
  const [entityType, setEntityType] = useState("");
  const [search, setSearch] = useState("");

  const logsQuery = useQuery({
    queryKey: ["audit", "logs", entityType, search],
    queryFn: () =>
      ipcClient.listAuditLogs({
        entityType: entityType || undefined,
        search: search || undefined,
        limit: 200,
      }),
  });

  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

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
          leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${logsQuery.isFetching ? "animate-spin" : ""}`} />}
        >
          Actualiser
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="min-w-64 flex-1">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("audit.searchPlaceholder")}
            leftIcon={<Search className="h-4 w-4" />}
          />
        </div>
        <select
          aria-label={t("audit.entity")}
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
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
                {(logsQuery.data ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-text-muted">
                      {t("common.empty")}
                    </td>
                  </tr>
                ) : (
                  (logsQuery.data ?? []).map((log) => (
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
        </CardContent>
      </Card>
    </div>
  );
}
