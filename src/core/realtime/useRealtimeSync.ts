import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { isTauriRuntime, type RealtimeEventPayload } from "@core/ipc/client";

const TAURI_REALTIME_EVENT = "nexuspm://realtime";

/**
 * Écoute les événements temps réel poussés par le backend Rust (`LISTEN / NOTIFY` PostgreSQL)
 * et invalide sélectivement le cache TanStack Query pour rafraîchir l'interface instantanément.
 */
export function useRealtimeSync(enabled: boolean): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled || !isTauriRuntime()) return;

    let active = true;
    let unlisten: (() => void) | null = null;

    void import("@tauri-apps/api/event")
      .then(({ listen }) =>
        listen<RealtimeEventPayload>(TAURI_REALTIME_EVENT, (event) => {
          const payload = event.payload;
          if (!payload) return;

          switch (payload.kind) {
            case "task":
              void queryClient.invalidateQueries({ queryKey: ["project"] });
              if (payload.taskId) {
                void queryClient.invalidateQueries({ queryKey: ["task", payload.taskId] });
              }
              break;
            case "comment":
              if (payload.taskId) {
                void queryClient.invalidateQueries({ queryKey: ["task", payload.taskId] });
              }
              void queryClient.invalidateQueries({ queryKey: ["project"] });
              break;
            case "chat":
              void queryClient.invalidateQueries({ queryKey: ["chat"] });
              break;
            case "notification":
              void queryClient.invalidateQueries({ queryKey: ["notifications"] });
              break;
            default:
              void queryClient.invalidateQueries({ queryKey: ["workspace"] });
              void queryClient.invalidateQueries({ queryKey: ["project"] });
              break;
          }
        }),
      )
      .then((fn) => {
        if (!active) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {
        // Hors runtime Tauri complet
      });

    return () => {
      active = false;
      if (unlisten) unlisten();
    };
  }, [enabled, queryClient]);
}
