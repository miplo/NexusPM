import { HelpCircle, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { cn } from "@shared/utils/cn";

export interface HelpTipProps {
  title: string;
  content: string;
  bullets?: string[];
  className?: string;
}

export function HelpTip({ title, content, bullets, className }: HelpTipProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={t("help.tooltip", { title })}
        aria-label={t("help.tooltip", { title })}
        className={cn(
          "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-brand-500/10 hover:text-brand-600 dark:hover:text-brand-400 cursor-pointer",
          className,
        )}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>

      {open
        ? createPortal(
            <div
              className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
              role="dialog"
              aria-modal="true"
              aria-label={title}
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
            >
              <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border-default bg-bg-elevated shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-border-default px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-500/15 text-brand-600 dark:text-brand-400">
                      <HelpCircle className="h-4 w-4" />
                    </span>
                    <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label={t("common.close")}
                    className="rounded-lg p-1 text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="space-y-2.5 px-4 py-3.5 text-xs leading-relaxed text-text-secondary">
                  <p>{content}</p>
                  {bullets && bullets.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-4 text-text-secondary">
                      {bullets.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
                <div className="flex justify-end border-t border-border-default px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 cursor-pointer"
                  >
                    {t("help.gotIt")}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
