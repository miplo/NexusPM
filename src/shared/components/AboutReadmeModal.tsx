import { BookOpen, Calendar, ExternalLink, HelpCircle, Mail, Scale } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import readmeRaw from "../../../README.md?raw";
import { isTauriRuntime } from "@core/ipc/client";
import { useUpdaterStore } from "@core/updater/useUpdaterStore";
import { Badge } from "./Badge";
import { BrandLogo } from "./BrandLogo";
import { Modal } from "./Modal";
import { UpdatePanel } from "./UpdatePanel";

const APP_VERSION = "v2.1.0";
const COPYRIGHT_HOLDER = "SYNíR Studio";
const CONTACT_EMAIL = "synir.studio@gmail.com";
const GITHUB_REPO_BLOB_BASE = "https://github.com/miplo/NexusPM/blob/main/";

function resolveHref(rawHref: string): string {
  const trimmed = rawHref.trim();
  if (/^(https?:|mailto:)/i.test(trimmed)) {
    return trimmed;
  }
  return `${GITHUB_REPO_BLOB_BASE}${trimmed.replace(/^\.?\//, "")}`;
}

async function openExternalLink(rawHref: string): Promise<void> {
  const target = resolveHref(rawHref);
  if (isTauriRuntime()) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(target);
      return;
    } catch {
      // Fallback navigateur ci-dessous
    }
  }
  window.open(target, "_blank", "noopener,noreferrer");
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens: ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*|https?:\/\/[^\s)<>]+)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      tokens.push(<Fragment key={key++}>{text.slice(lastIdx, match.index)}</Fragment>);
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      tokens.push(
        <strong key={key++} className="font-semibold text-text-primary">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("*") && token.endsWith("*") && token.length > 2) {
      tokens.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      tokens.push(
        <code
          key={key++}
          className="rounded bg-bg-secondary px-1.5 py-0.5 font-mono text-[11px] text-brand-600 dark:text-brand-400"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("[")) {
      const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      if (linkMatch && linkMatch[1] && linkMatch[2]) {
        const label = linkMatch[1];
        const href = linkMatch[2];
        const resolved = resolveHref(href);
        tokens.push(
          <a
            key={key++}
            href={resolved}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              e.preventDefault();
              void openExternalLink(href);
            }}
            title={resolved}
            className="inline-flex items-center gap-0.5 font-medium text-brand-600 underline decoration-brand-500/50 underline-offset-2 transition-colors hover:text-brand-500 dark:text-brand-400 cursor-pointer"
          >
            {label}
            <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
          </a>,
        );
      }
    } else if (/^https?:\/\//i.test(token)) {
      tokens.push(
        <a
          key={key++}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => {
            e.preventDefault();
            void openExternalLink(token);
          }}
          title={token}
          className="inline-flex items-center gap-0.5 font-medium text-brand-600 underline decoration-brand-500/50 underline-offset-2 transition-colors hover:text-brand-500 dark:text-brand-400 cursor-pointer"
        >
          {token}
          <ExternalLink className="h-3 w-3 shrink-0 opacity-70" />
        </a>,
      );
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    tokens.push(<Fragment key={key++}>{text.slice(lastIdx)}</Fragment>);
  }
  return tokens;
}

function ReadmeMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Lignes de badges Markdown shields.io -> rendu propre en badges locaux (respect CSP 'self')
    if (/^!\[[^\]]+\]\([^)]+\)$/.test(trimmed)) {
      const badges: string[] = [];
      while (i < lines.length && /^!\[[^\]]+\]\([^)]+\)$/.test((lines[i] ?? "").trim())) {
        const m = /^!\[([^\]]+)\]\(([^)]+)\)$/.exec((lines[i] ?? "").trim());
        const alt = m?.[1];
        const imgUrl = m?.[2];
        if (alt && imgUrl) {
          const badgePath = imgUrl.split("/badge/")[1]?.split("?")[0];
          if (badgePath) {
            const parts = badgePath.split("-");
            if (parts.length >= 2) {
              const label = decodeURIComponent(parts[0] ?? alt).replace(/_/g, " ");
              const value = decodeURIComponent(parts.slice(1, -1).join("-") || alt)
                .replace(/--/g, "-")
                .replace(/_/g, " ");
              badges.push(`${label} ${value}`.trim());
            } else {
              badges.push(alt);
            }
          } else {
            badges.push(alt);
          }
        }
        i++;
      }
      if (badges.length > 0) {
        blocks.push(
          <div key={key++} className="flex flex-wrap items-center gap-1.5">
            {badges.map((b, idx) => (
              <Badge key={idx} variant={idx === 0 ? "brand" : "neutral"}>
                {b}
              </Badge>
            ))}
          </div>,
        );
      }
      continue;
    }

    if (trimmed.startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i++;
      }
      i++; // closing ```
      blocks.push(
        <pre
          key={key++}
          className="overflow-x-auto rounded-lg border border-border-default bg-bg-primary p-3 font-mono text-[11px] leading-relaxed text-text-secondary"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    if (trimmed === "---") {
      blocks.push(<hr key={key++} className="my-2 border-border-default" />);
      i++;
      continue;
    }

    if (trimmed.startsWith("### ")) {
      blocks.push(
        <h3 key={key++} className="mt-3 text-sm font-bold text-text-primary">
          {renderInlineMarkdown(trimmed.slice(4))}
        </h3>,
      );
      i++;
      continue;
    }

    if (trimmed.startsWith("## ")) {
      blocks.push(
        <h2 key={key++} className="mt-4 text-base font-bold text-text-primary">
          {renderInlineMarkdown(trimmed.slice(3))}
        </h2>,
      );
      i++;
      continue;
    }

    if (trimmed.startsWith("# ")) {
      blocks.push(
        <h1 key={key++} className="text-lg font-bold text-text-primary">
          {renderInlineMarkdown(trimmed.slice(2))}
        </h1>,
      );
      i++;
      continue;
    }

    if (trimmed.startsWith("- ")) {
      const listItems: { indent: boolean; checked: boolean | null; text: string }[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("- ")) {
        const raw = lines[i] ?? "";
        const indent = raw.startsWith("  ");
        let body = raw.trim().slice(2);
        let checked: boolean | null = null;
        if (body.startsWith("[x] ") || body.startsWith("[X] ")) {
          checked = true;
          body = body.slice(4);
        } else if (body.startsWith("[ ] ")) {
          checked = false;
          body = body.slice(4);
        }
        listItems.push({ indent, checked, text: body });
        i++;
      }
      blocks.push(
        <ul key={key++} className="flex flex-col gap-1.5 text-xs leading-relaxed text-text-secondary">
          {listItems.map((item, idx) => (
            <li key={idx} className={`flex items-start gap-2 ${item.indent ? "ml-5" : ""}`}>
              {item.checked !== null ? (
                <span
                  className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                    item.checked
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "border-border-default bg-bg-primary text-text-muted"
                  }`}
                >
                  {item.checked ? "✓" : ""}
                </span>
              ) : (
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-500/70" />
              )}
              <span>{renderInlineMarkdown(item.text)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (trimmed.startsWith("> ")) {
      const quoteLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("> ")) {
        quoteLines.push((lines[i] ?? "").trim().slice(2));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="rounded-r-lg border-l-2 border-brand-500 bg-brand-500/5 px-3 py-2 text-xs leading-relaxed text-text-secondary"
        >
          {renderInlineMarkdown(quoteLines.join(" "))}
        </blockquote>,
      );
      continue;
    }

    if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
      const tableLines: string[] = [];
      while (
        i < lines.length &&
        (lines[i] ?? "").trim().startsWith("|") &&
        (lines[i] ?? "").trim().endsWith("|")
      ) {
        tableLines.push((lines[i] ?? "").trim());
        i++;
      }
      const parseCells = (row: string) =>
        row
          .slice(1, -1)
          .split("|")
          .map((cell) => cell.trim());
      const [headerRow, separatorRow, ...bodyRows] = tableLines;
      const isSeparator = separatorRow
        ? /^\|?[\s:-]+(\|[\s:-]+)+\|?$/.test(separatorRow)
        : false;
      const headers = headerRow ? parseCells(headerRow) : [];
      const rows = (isSeparator ? bodyRows : [separatorRow, ...bodyRows].filter(Boolean))
        .filter((r): r is string => Boolean(r))
        .map(parseCells);

      blocks.push(
        <div key={key++} className="overflow-x-auto rounded-lg border border-border-default">
          <table className="w-full border-collapse text-left text-xs">
            {headers.length > 0 && (
              <thead className="bg-bg-secondary text-text-primary">
                <tr>
                  {headers.map((cell, idx) => (
                    <th key={idx} className="border-b border-border-default px-3 py-2 font-semibold">
                      {renderInlineMarkdown(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody className="divide-y divide-border-subtle text-text-secondary">
              {rows.map((cells, rIdx) => (
                <tr key={rIdx} className="bg-bg-primary/60">
                  {cells.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3 py-2 align-top leading-relaxed">
                      {renderInlineMarkdown(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    blocks.push(
      <p key={key++} className="text-xs leading-relaxed text-text-secondary">
        {renderInlineMarkdown(trimmed)}
      </p>,
    );
    i++;
  }

  return <div className="flex flex-col gap-2.5">{blocks}</div>;
}

export function AboutHelpButton() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const updaterStatus = useUpdaterStore((s) => s.status);
  const hasUpdate = updaterStatus === "available" || updaterStatus === "ready_to_restart";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("about.helpButton")}
        title={t("about.helpButton")}
        className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-elevated text-text-secondary transition-colors hover:border-brand-500/50 hover:text-text-primary cursor-pointer"
      >
        <HelpCircle className="h-4 w-4" />
        {hasUpdate ? (
          <span
            className="absolute -top-1 -right-1 h-2.5 w-2.5 animate-pulse rounded-full border-2 border-bg-elevated bg-emerald-500"
            title={t("updater.badgeAvailable")}
          />
        ) : null}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("about.modalTitle")}
        description={t("about.modalSubtitle")}
        maxWidthClass="max-w-3xl"
      >
        <div className="flex flex-col gap-5">
          {/* En-tête informations logiciel & Copyright SYNíR Studio */}
          <div className="rounded-xl border border-brand-500/30 bg-gradient-to-br from-brand-500/10 via-bg-primary to-bg-primary p-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <BrandLogo className="h-11 w-11 shrink-0" />
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold tracking-tight text-text-primary">
                      {t("app.name")}
                    </span>
                    <Badge variant="brand">{APP_VERSION}</Badge>
                  </div>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-text-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-text-muted" />
                      {t("about.releaseDateLabel")} : <strong>{t("about.releaseDateValue")}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Scale className="h-3.5 w-3.5 text-text-muted" />
                      {t("about.licenseLabel")} : <strong>{t("about.licenseValue")}</strong>
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-col items-start gap-1 text-xs sm:items-end">
                <span className="font-semibold text-text-primary">
                  © 2026 {COPYRIGHT_HOLDER}
                </span>
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  onClick={(e) => {
                    e.preventDefault();
                    void openExternalLink(`mailto:${CONTACT_EMAIL}`);
                  }}
                  className="inline-flex items-center gap-1.5 font-medium text-brand-600 hover:underline dark:text-brand-400 cursor-pointer"
                >
                  <Mail className="h-3.5 w-3.5" />
                  {CONTACT_EMAIL}
                </a>
              </div>
            </div>
          </div>

          {/* Panneau de mise à jour automatique intégrée (tauri-plugin-updater) */}
          <UpdatePanel currentVersion={APP_VERSION} />

          {/* Contenu du README.md */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2 border-b border-border-default pb-2">
              <BookOpen className="h-4 w-4 text-brand-500" />
              <span className="text-xs font-semibold uppercase tracking-wider text-text-muted">
                README.md
              </span>
            </div>
            <ReadmeMarkdown content={readmeRaw} />
          </div>
        </div>
      </Modal>
    </>
  );
}
