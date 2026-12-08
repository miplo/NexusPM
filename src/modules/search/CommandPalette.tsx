import { useQuery } from "@tanstack/react-query";
import { Briefcase, CheckSquare, FolderKanban, Search, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ipcClient, type GlobalSearchHit } from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { Badge, HelpTip } from "@shared/index";

export function CommandPalette() {
  const { t } = useTranslation();
  const open = useWorkspaceNavStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkspaceNavStore((s) => s.setCommandPaletteOpen);
  const openSpace = useWorkspaceNavStore((s) => s.openSpace);
  const openProject = useWorkspaceNavStore((s) => s.openProject);

  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, setOpen]);

  const searchQuery = useQuery({
    queryKey: ["search", "global", query],
    queryFn: () => ipcClient.globalSearch(query),
    enabled: open && query.trim().length > 0,
  });

  if (!open) return null;

  const handleSelect = (hit: GlobalSearchHit) => {
    setOpen(false);
    setQuery("");
    if (hit.entityType === "space") {
      openSpace(hit.id);
    } else if (hit.entityType === "project") {
      openProject(hit.id, "list");
    } else if (hit.entityType === "task" && hit.projectId) {
      openProject(hit.projectId, "list", hit.id);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 px-4 pt-20 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("search.placeholder")}
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-border-default bg-bg-elevated shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-border-default px-4 py-3">
          <Search className="h-4 w-4 text-text-muted" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("search.placeholder")}
            className="flex-1 bg-transparent text-sm text-text-primary placeholder:text-text-muted focus:outline-none"
          />
          <HelpTip
            title={t("help.search.title")}
            content={t("help.search.content")}
            bullets={[t("help.search.bullet1"), t("help.search.bullet2")]}
          />
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label={t("common.close")}
            className="rounded p-1 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-2">
          {!query.trim() ? (
            <p className="px-3 py-6 text-center text-xs text-text-muted">
              {t("search.emptyPrompt")}
            </p>
          ) : (searchQuery.data ?? []).length === 0 ? (
            <p className="px-3 py-6 text-center text-xs text-text-muted">
              {t("search.noResults")}
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {(searchQuery.data ?? []).map((hit) => (
                <li key={`${hit.entityType}-${hit.id}`}>
                  <button
                    type="button"
                    onClick={() => handleSelect(hit)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-bg-secondary cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {hit.entityType === "space" ? (
                        <FolderKanban
                          className="h-4 w-4 shrink-0"
                          style={{ color: hit.color ?? "#6366F1" }}
                        />
                      ) : hit.entityType === "project" ? (
                        <Briefcase
                          className="h-4 w-4 shrink-0"
                          style={{ color: hit.color ?? "#6366F1" }}
                        />
                      ) : (
                        <CheckSquare
                          className="h-4 w-4 shrink-0"
                          style={{ color: hit.color ?? "#6366F1" }}
                        />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-text-primary">
                          {hit.title}
                        </p>
                        {hit.subtitle ? (
                          <p className="truncate text-xs text-text-muted">{hit.subtitle}</p>
                        ) : null}
                      </div>
                    </div>
                    <Badge variant="neutral">{t(`search.types.${hit.entityType}`)}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
