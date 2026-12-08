import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Download,
  Hash,
  Paperclip,
  Plus,
  Reply,
  Search,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type ChatMessage,
  type UserProfile,
} from "@core/ipc/client";
import { Badge, Button, Input, requestDeleteConfirmation } from "@shared/index";

interface ChatViewProps {
  spaceId: string;
  projectId?: string | null;
  users: UserProfile[];
  canPost: boolean;
  canManage: boolean;
}

export function ChatView({ spaceId, projectId = null, users, canPost, canManage }: ChatViewProps) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();

  const [selectedChannelId, setSelectedChannelId] = useState<string>("");
  const [newChannelName, setNewChannelName] = useState("");
  const [showNewChannel, setShowNewChannel] = useState(false);
  const [search, setSearch] = useState("");
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [pendingFile, setPendingFile] = useState<{
    name: string;
    mime: string;
    base64: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const locale = i18n.language?.startsWith("en") ? "en-US" : "fr-FR";

  const channelsQuery = useQuery({
    queryKey: ["chat", "channels", spaceId, projectId ?? "space"],
    queryFn: () => ipcClient.listChatChannels(spaceId, projectId),
  });

  const channels = channelsQuery.data ?? [];
  const activeChannel =
    channels.find((c) => c.id === selectedChannelId) ?? channels[0] ?? null;
  const activeChannelId = activeChannel?.id ?? "";

  const messagesQuery = useQuery({
    queryKey: ["chat", "messages", activeChannelId, search],
    queryFn: () => ipcClient.listChatMessages(activeChannelId, search),
    enabled: Boolean(activeChannelId),
  });

  const invalidateChat = () => {
    void qc.invalidateQueries({ queryKey: ["chat", "channels", spaceId, projectId ?? "space"] });
    void qc.invalidateQueries({ queryKey: ["chat", "messages", activeChannelId] });
    void qc.invalidateQueries({ queryKey: ["notifications"] });
  };

  const createChannelMut = useMutation({
    mutationFn: () =>
      ipcClient.createChatChannel({
        spaceId,
        projectId,
        name: newChannelName,
      }),
    onSuccess: (created) => {
      setErrorMsg(null);
      setNewChannelName("");
      setShowNewChannel(false);
      setSelectedChannelId(created.id);
      invalidateChat();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteChannelMut = useMutation({
    mutationFn: (channelId: string) => ipcClient.deleteChatChannel(channelId),
    onSuccess: () => {
      setSelectedChannelId("");
      invalidateChat();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const sendMut = useMutation({
    mutationFn: () =>
      ipcClient.sendChatMessage({
        channelId: activeChannelId,
        parentMessageId: replyTo?.id ?? null,
        bodyMd: body,
        attachmentName: pendingFile?.name ?? null,
        attachmentMime: pendingFile?.mime ?? null,
        attachmentBase64: pendingFile?.base64 ?? null,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setBody("");
      setReplyTo(null);
      setPendingFile(null);
      invalidateChat();
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteMsgMut = useMutation({
    mutationFn: (messageId: string) => ipcClient.deleteChatMessage(messageId),
    onSuccess: () => invalidateChat(),
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const handleFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
    setPendingFile({
      name: file.name,
      mime: file.type || "application/octet-stream",
      base64: btoa(binary),
    });
    e.target.value = "";
  };

  const handleDownload = async (messageId: string) => {
    try {
      const payload = await ipcClient.readChatAttachment(messageId);
      const bin = atob(payload.dataBase64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
      const savedPath = await ipcClient.saveExportFile(payload.fileName, arr, payload.mimeType);
      await ipcClient.revealExportedFile(savedPath);
    } catch (err) {
      setErrorMsg(extractErrorMessage(err));
    }
  };

  const messages = messagesQuery.data ?? [];
  const rootMessages = messages.filter((m) => !m.parentMessageId);
  const repliesByParent = new Map<string, ChatMessage[]>();
  for (const m of messages) {
    if (m.parentMessageId) {
      const arr = repliesByParent.get(m.parentMessageId) ?? [];
      arr.push(m);
      repliesByParent.set(m.parentMessageId, arr);
    }
  }

  return (
    <div className="flex h-[560px] overflow-hidden rounded-xl border border-border-default bg-bg-elevated">
      {/* Liste des canaux */}
      <div className="flex w-56 shrink-0 flex-col border-r border-border-default bg-bg-secondary/50">
        <div className="flex items-center justify-between border-b border-border-default px-3 py-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-text-muted">
            {t("chat.channels")}
          </span>
          {canPost ? (
            <button
              type="button"
              onClick={() => setShowNewChannel((v) => !v)}
              title={t("chat.newChannel")}
              aria-label={t("chat.newChannel")}
              className="rounded p-1 text-text-muted hover:bg-bg-elevated hover:text-text-primary cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        {showNewChannel ? (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!newChannelName.trim()) return;
              createChannelMut.mutate();
            }}
            className="flex gap-1 border-b border-border-default p-2"
          >
            <Input
              autoFocus
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              placeholder={t("chat.channelPlaceholder")}
              className="h-7 text-xs"
            />
            <Button size="sm" type="submit" className="h-7 px-2">
              <Plus className="h-3 w-3" />
            </Button>
          </form>
        ) : null}

        <ul className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2">
          {channels.map((ch) => {
            const active = ch.id === activeChannelId;
            return (
              <li key={ch.id} className="group flex items-center justify-between gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedChannelId(ch.id)}
                  className={`flex min-w-0 flex-1 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition-colors cursor-pointer ${
                    active
                      ? "bg-brand-50 font-semibold text-brand-700 dark:text-brand-500"
                      : "text-text-secondary hover:bg-bg-elevated hover:text-text-primary"
                  }`}
                >
                  <Hash className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{ch.name}</span>
                </button>
                {canManage && channels.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      requestDeleteConfirmation({
                        itemLabel: `#${ch.name}`,
                        entityType: t("confirmDelete.types.channel"),
                        details: t("confirmDelete.details.channel"),
                        onConfirm: () => deleteChannelMut.mutate(ch.id),
                      })
                    }
                    aria-label={t("common.delete")}
                    className="p-1 text-text-muted opacity-0 hover:text-status-danger group-hover:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>

      {/* Fil de discussion */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-default px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <Hash className="h-4 w-4 text-brand-600 dark:text-brand-500" />
            <span className="text-sm font-bold">{activeChannel?.name ?? "général"}</span>
          </div>
          <div className="w-56">
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("chat.searchPlaceholder")}
              leftIcon={<Search className="h-3.5 w-3.5" />}
              className="h-8 text-xs"
            />
          </div>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mx-4 mt-2 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-4">
          {rootMessages.length === 0 ? (
            <p className="my-auto text-center text-xs text-text-muted">
              {t("chat.emptyChannel")}
            </p>
          ) : (
            rootMessages.map((msg) => {
              const replies = repliesByParent.get(msg.id) ?? [];
              return (
                <div
                  key={msg.id}
                  className="rounded-xl border border-border-default bg-bg-primary p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold text-white"
                        style={{ backgroundColor: msg.authorColor }}
                      >
                        {msg.authorName.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="text-xs font-semibold">{msg.authorName}</span>
                      <span className="text-[11px] text-text-muted">
                        {new Date(msg.createdAt).toLocaleString(locale)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {canPost ? (
                        <button
                          type="button"
                          onClick={() => setReplyTo(msg)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-text-muted hover:bg-bg-secondary hover:text-text-primary cursor-pointer"
                        >
                          <Reply className="h-3 w-3" />
                          {t("chat.reply")}
                        </button>
                      ) : null}
                      {canPost ? (
                        <button
                          type="button"
                          onClick={() =>
                            requestDeleteConfirmation({
                              itemLabel:
                                msg.bodyMd.trim().slice(0, 80) ||
                                msg.attachmentName ||
                                msg.authorName,
                              entityType: t("confirmDelete.types.message"),
                              onConfirm: () => deleteMsgMut.mutate(msg.id),
                            })
                          }
                          aria-label={t("common.delete")}
                          className="rounded p-1 text-text-muted hover:text-status-danger cursor-pointer"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {msg.bodyMd ? (
                    <p className="mt-1.5 whitespace-pre-wrap text-sm text-text-primary">
                      {msg.bodyMd}
                    </p>
                  ) : null}

                  {msg.attachmentName ? (
                    <button
                      type="button"
                      onClick={() => void handleDownload(msg.id)}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border-default bg-bg-elevated px-2.5 py-1 text-xs font-medium hover:border-brand-500/60 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-brand-600" />
                      {msg.attachmentName}
                    </button>
                  ) : null}

                  {replies.length > 0 ? (
                    <div className="mt-2.5 flex flex-col gap-2 border-l-2 border-brand-500/40 pl-3">
                      {replies.map((rep) => (
                        <div key={rep.id} className="text-xs">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold">{rep.authorName}</span>
                            <span className="text-[10px] text-text-muted">
                              {new Date(rep.createdAt).toLocaleTimeString(locale)}
                            </span>
                          </div>
                          <p className="mt-0.5 whitespace-pre-wrap text-text-secondary">
                            {rep.bodyMd}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>

        {canPost && activeChannel ? (
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              if (!body.trim() && !pendingFile) return;
              sendMut.mutate();
            }}
            className="flex flex-col gap-2 border-t border-border-default bg-bg-secondary/40 p-3"
          >
            {replyTo ? (
              <div className="flex items-center justify-between rounded-md bg-brand-50 px-2.5 py-1 text-xs text-brand-700 dark:text-brand-500">
                <span>{t("chat.replyingTo", { author: replyTo.authorName })}</span>
                <button
                  type="button"
                  onClick={() => setReplyTo(null)}
                  className="cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {pendingFile ? (
              <div className="flex items-center justify-between rounded-md border border-border-default bg-bg-primary px-2.5 py-1 text-xs">
                <span className="truncate">{pendingFile.name}</span>
                <button
                  type="button"
                  onClick={() => setPendingFile(null)}
                  className="cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            <div className="flex items-center gap-2">
              <Input
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t("chat.messagePlaceholder", { channel: activeChannel.name })}
                className="h-9 flex-1 text-xs"
              />
              <label
                title={t("chat.attachFile")}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border-default bg-bg-primary text-text-secondary hover:bg-bg-elevated hover:text-text-primary cursor-pointer"
              >
                <Paperclip className="h-4 w-4" />
                <input type="file" className="hidden" onChange={handleFileSelect} />
              </label>
              <Button
                type="submit"
                size="md"
                disabled={sendMut.isPending || (!body.trim() && !pendingFile)}
                leftIcon={<Send className="h-3.5 w-3.5" />}
              >
                {t("chat.send")}
              </Button>
            </div>

            {users.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {users.slice(0, 5).map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => setBody((prev) => `${prev}${prev ? " " : ""}@${u.email} `)}
                    className="cursor-pointer"
                  >
                    <Badge variant="neutral" className="text-[10px] hover:border-brand-500">
                      @{u.displayName}
                    </Badge>
                  </button>
                ))}
              </div>
            ) : null}
          </form>
        ) : null}
      </div>
    </div>
  );
}
