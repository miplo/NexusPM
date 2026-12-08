import { AlertTriangle, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { Button } from "./Button";

export interface DeleteConfirmationRequest {
  /** Nom ou description courte de l'élément supprimé (ex. nom du projet, tâche, espace...) */
  itemLabel: string;
  /** Type d'élément optionnel (ex. "ce projet", "cette tâche", "cet espace") */
  entityType?: string;
  /** Précision complémentaire optionnelle (ex. cascade sur sous-éléments) */
  details?: string;
  /** Action réellement exécutée uniquement après confirmation explicite */
  onConfirm: () => void | Promise<void>;
}

interface ConfirmDeleteStore {
  pending: DeleteConfirmationRequest | null;
  request: (req: DeleteConfirmationRequest) => void;
  close: () => void;
}

export const useConfirmDeleteStore = create<ConfirmDeleteStore>((set) => ({
  pending: null,
  request: (req) => set({ pending: req }),
  close: () => set({ pending: null }),
}));

/**
 * Ouvre la modale globale de confirmation avant toute suppression définitive.
 */
export function requestDeleteConfirmation(req: DeleteConfirmationRequest): void {
  useConfirmDeleteStore.getState().request(req);
}

export function GlobalConfirmDeleteModal() {
  const { t } = useTranslation();
  const pending = useConfirmDeleteStore((s) => s.pending);
  const close = useConfirmDeleteStore((s) => s.close);
  const [submitting, setSubmitting] = useState(false);

  // Fermeture par touche Échap en phase capture afin de ne pas fermer une modale parente dessous
  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!submitting) close();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [pending, submitting, close]);

  if (!pending) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      await pending.onConfirm();
    } finally {
      setSubmitting(false);
      close();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-delete-title"
      aria-describedby="confirm-delete-warning"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) close();
      }}
    >
      <div className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border border-rose-500/40 bg-bg-elevated shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-border-default px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2 id="confirm-delete-title" className="text-base font-bold text-text-primary">
                {t("confirmDelete.title")}
              </h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                {pending.entityType
                  ? t("confirmDelete.promptWithType", {
                      type: pending.entityType,
                      name: pending.itemLabel,
                    })
                  : t("confirmDelete.prompt", { name: pending.itemLabel })}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={close}
            aria-label={t("common.close")}
            className="rounded-lg p-1 text-text-muted transition-colors hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-3 px-5 py-4">
          <div className="rounded-lg border border-border-default bg-bg-primary px-3 py-2 text-xs font-semibold text-text-primary break-words">
            {pending.itemLabel}
          </div>

          <div
            id="confirm-delete-warning"
            className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-700 dark:text-rose-300"
          >
            <strong>{t("confirmDelete.irreversibleTitle")}</strong> —{" "}
            {t("confirmDelete.irreversibleBody")}
            {pending.details ? <p className="mt-1.5 font-medium">{pending.details}</p> : null}
          </div>

          <div className="mt-1 flex items-center justify-end gap-2">
            <Button variant="secondary" disabled={submitting} onClick={close}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={submitting}
              onClick={() => void handleConfirm()}
              leftIcon={<Trash2 className="h-3.5 w-3.5" />}
            >
              {t("confirmDelete.confirmButton")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
