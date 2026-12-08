import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { Bell, CheckCheck, Clock, Settings, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ipcClient,
  isTauriRuntime,
  type NotificationItem,
  type NotificationPreferences,
} from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import { Button, Input } from "@shared/index";

async function dispatchWindowsNativeAlert(title: string, body: string): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    let granted = await isPermissionGranted();
    if (!granted) {
      const perm = await requestPermission();
      granted = perm === "granted";
    }
    if (granted) {
      sendNotification({ title, body });
    }
  } catch {
    // Ignore si l'OS refuse ou hors environnement desktop
  }
}

export function NotificationCenter() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const openProject = useWorkspaceNavStore((s) => s.openProject);

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"list" | "prefs">("list");
  const [toasts, setToasts] = useState<NotificationItem[]>([]);
  const [checkFeedback, setCheckFeedback] = useState<string | null>(null);
  const checkedOnceRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, [open]);

  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  const notifsQuery = useQuery({
    queryKey: ["notifications", "list"],
    queryFn: () => ipcClient.listNotifications(),
    refetchInterval: 30_000,
  });

  const prefsQuery = useQuery({
    queryKey: ["notifications", "prefs"],
    queryFn: () => ipcClient.getNotificationPreferences(),
  });

  const showNewAlerts = (items: NotificationItem[], prefs?: NotificationPreferences) => {
    if (items.length === 0) return;
    if (prefs?.inAppEnabled ?? true) {
      setToasts((prev) => [...items, ...prev].slice(0, 3));
      window.setTimeout(() => {
        const ids = new Set(items.map((x) => x.id));
        setToasts((prev) => prev.filter((x) => !ids.has(x.id)));
      }, 6000);
    }
    if (prefs?.windowsNativeEnabled ?? true) {
      for (const item of items) {
        void dispatchWindowsNativeAlert(item.title, item.body);
      }
    }
  };

  const checkRemindersMut = useMutation({
    mutationFn: (manual?: boolean) =>
      ipcClient.checkDueReminders().then((created) => ({ created, manual: Boolean(manual) })),
    onSuccess: ({ created, manual }) => {
      void qc.invalidateQueries({ queryKey: ["notifications", "list"] });
      if (created.length > 0) {
        showNewAlerts(created, prefsQuery.data);
        if (manual) {
          setCheckFeedback(t("notifications.checkCreated", { count: created.length }));
          window.setTimeout(() => setCheckFeedback(null), 4000);
        }
      } else if (manual) {
        setCheckFeedback(t("notifications.checkNone"));
        window.setTimeout(() => setCheckFeedback(null), 4000);
      }
    },
  });

  useEffect(() => {
    if (checkedOnceRef.current) return;
    checkedOnceRef.current = true;
    checkRemindersMut.mutate(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const markReadMut = useMutation({
    mutationFn: (id: string) => ipcClient.markNotificationRead(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications", "list"] }),
  });

  const markAllReadMut = useMutation({
    mutationFn: () => ipcClient.markAllNotificationsRead(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications", "list"] }),
  });

  const updatePrefsMut = useMutation({
    mutationFn: (prefs: NotificationPreferences) =>
      ipcClient.updateNotificationPreferences({
        inAppEnabled: prefs.inAppEnabled,
        windowsNativeEnabled: prefs.windowsNativeEnabled,
        dueReminderHours: prefs.dueReminderHours,
        mentionsEnabled: prefs.mentionsEnabled,
        chatEnabled: prefs.chatEnabled,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications", "prefs"] }),
  });

  const notifications = notifsQuery.data ?? [];
  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const prefs = prefsQuery.data;

  const handleNotificationClick = (item: NotificationItem) => {
    if (!item.isRead) {
      markReadMut.mutate(item.id);
    }
    if (item.entityType === "task" && item.entityId?.includes(":")) {
      const [projectId, taskId] = item.entityId.split(":");
      if (projectId && taskId) {
        openProject(projectId, "list", taskId);
        setOpen(false);
      }
    } else if (item.entityType === "project" && item.entityId) {
      openProject(item.entityId, "chat");
      setOpen(false);
    }
  };

  return (
    <>
      <div ref={containerRef} className="relative">
        <button
          type="button"
          onClick={() => {
            setOpen((v) => {
              const next = !v;
              if (next) {
                void notifsQuery.refetch();
              }
              return next;
            });
          }}
          aria-label={t("notifications.title")}
          aria-expanded={open}
          title={t("notifications.title")}
          className="relative inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-default bg-bg-secondary text-text-secondary transition-colors hover:text-text-primary cursor-pointer"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          ) : null}
        </button>

        {open ? (
          <div
            role="dialog"
            aria-label={t("notifications.title")}
            className="absolute right-0 top-10 z-50 w-96 overflow-hidden rounded-2xl border border-border-default bg-bg-elevated shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-border-default px-4 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab("list")}
                  className={`text-xs font-semibold cursor-pointer ${
                    tab === "list" ? "text-brand-600 dark:text-brand-500" : "text-text-muted"
                  }`}
                >
                  {t("notifications.title")} ({unreadCount})
                </button>
                <span className="text-border-strong">|</span>
                <button
                  type="button"
                  onClick={() => setTab("prefs")}
                  className={`inline-flex items-center gap-1 text-xs font-semibold cursor-pointer ${
                    tab === "prefs" ? "text-brand-600 dark:text-brand-500" : "text-text-muted"
                  }`}
                >
                  <Settings className="h-3 w-3" />
                  {t("notifications.preferences")}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fermer"
                className="rounded p-1 text-text-muted hover:bg-bg-secondary cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {tab === "list" ? (
              <div className="flex flex-col">
                <div className="flex items-center justify-between border-b border-border-default bg-bg-secondary/40 px-3 py-1.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={checkRemindersMut.isPending}
                    onClick={() => checkRemindersMut.mutate(true)}
                    leftIcon={<Clock className="h-3 w-3" />}
                  >
                    {t("notifications.checkReminders")}
                  </Button>
                  {unreadCount > 0 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => markAllReadMut.mutate()}
                      leftIcon={<CheckCheck className="h-3.5 w-3.5" />}
                    >
                      {t("notifications.markAllRead")}
                    </Button>
                  ) : null}
                </div>

                {checkFeedback ? (
                  <div className="border-b border-border-default bg-brand-50/50 px-3 py-1.5 text-[11px] font-medium text-brand-700 dark:bg-brand-50/20 dark:text-brand-400">
                    {checkFeedback}
                  </div>
                ) : null}

                <div className="max-h-80 overflow-y-auto p-2">
                  {notifications.length === 0 ? (
                    <p className="py-8 text-center text-xs text-text-muted">
                      {t("notifications.empty")}
                    </p>
                  ) : (
                    <ul className="flex flex-col gap-1">
                      {notifications.map((n) => (
                        <li key={n.id}>
                          <button
                            type="button"
                            onClick={() => handleNotificationClick(n)}
                            className={`flex w-full flex-col gap-0.5 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer ${
                              n.isRead
                                ? "bg-transparent hover:bg-bg-secondary/50"
                                : "bg-brand-50/70 hover:bg-brand-50 dark:bg-brand-50/20"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-text-primary">
                                {n.title}
                              </span>
                              {!n.isRead ? (
                                <span className="h-2 w-2 shrink-0 rounded-full bg-brand-600" />
                              ) : null}
                            </div>
                            <p className="line-clamp-2 text-[11px] text-text-secondary">
                              {n.body}
                            </p>
                            <span className="text-[10px] text-text-muted">
                              {new Date(n.createdAt).toLocaleString(locale)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            ) : prefs ? (
              <div className="flex flex-col gap-3 p-4 text-xs">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>{t("notifications.inApp")}</span>
                  <input
                    type="checkbox"
                    checked={prefs.inAppEnabled}
                    onChange={(e) =>
                      updatePrefsMut.mutate({ ...prefs, inAppEnabled: e.target.checked })
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>{t("notifications.windowsNative")}</span>
                  <input
                    type="checkbox"
                    checked={prefs.windowsNativeEnabled}
                    onChange={(e) =>
                      updatePrefsMut.mutate({
                        ...prefs,
                        windowsNativeEnabled: e.target.checked,
                      })
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>{t("notifications.mentions")}</span>
                  <input
                    type="checkbox"
                    checked={prefs.mentionsEnabled}
                    onChange={(e) =>
                      updatePrefsMut.mutate({ ...prefs, mentionsEnabled: e.target.checked })
                    }
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>{t("notifications.chat")}</span>
                  <input
                    type="checkbox"
                    checked={prefs.chatEnabled}
                    onChange={(e) =>
                      updatePrefsMut.mutate({ ...prefs, chatEnabled: e.target.checked })
                    }
                  />
                </label>
                <Input
                  type="number"
                  min={1}
                  max={168}
                  label={t("notifications.dueReminderHours")}
                  value={prefs.dueReminderHours}
                  onChange={(e) =>
                    updatePrefsMut.mutate({
                      ...prefs,
                      dueReminderHours: Math.max(1, Number(e.target.value) || 24),
                    })
                  }
                />
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Toasts animés in-app */}
      {toasts.length > 0 ? (
        <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="flex items-start justify-between gap-2 rounded-xl border border-brand-500/40 bg-bg-elevated p-3 shadow-xl"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-text-primary">{toast.title}</p>
                <p className="mt-0.5 text-[11px] text-text-secondary">{toast.body}</p>
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== toast.id))}
                className="text-text-muted hover:text-text-primary cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </>
  );
}
