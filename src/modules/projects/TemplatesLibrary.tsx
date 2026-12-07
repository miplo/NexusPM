import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Copy, Layers, Plus, Settings2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { extractErrorMessage, ipcClient, type Project } from "@core/ipc/client";
import { useWorkspaceNavStore } from "@core/navigation/useWorkspaceNavStore";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ColorPicker,
  Input,
  Modal,
  Select,
} from "@shared/index";

export function TemplatesLibrary() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const openProject = useWorkspaceNavStore((s) => s.openProject);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [tplName, setTplName] = useState("");
  const [tplDesc, setTplDesc] = useState("");
  const [tplSpaceId, setTplSpaceId] = useState("");
  const [tplColor, setTplColor] = useState("#8B5CF6");
  const [tplStart, setTplStart] = useState("");
  const [tplDue, setTplDue] = useState("");

  const [cloneSource, setCloneSource] = useState<Project | null>(null);
  const [cloneName, setCloneName] = useState("");
  const [cloneSpaceId, setCloneSpaceId] = useState("");
  const [cloneFolderId, setCloneFolderId] = useState("");
  const [cloneStartDate, setCloneStartDate] = useState("");

  const templatesQuery = useQuery({
    queryKey: ["projects", "templates"],
    queryFn: () => ipcClient.listTemplates(),
  });

  const treeQuery = useQuery({
    queryKey: ["workspace", "tree"],
    queryFn: () => ipcClient.getWorkspaceTree(true),
  });

  const adminSpaces = (treeQuery.data ?? []).filter((n) => n.space.effectiveRole === "ADMIN");
  const effectiveCreateSpace = tplSpaceId || adminSpaces[0]?.space.id || "";
  const effectiveCloneSpace = cloneSpaceId || adminSpaces[0]?.space.id || "";
  const targetSpaceNode = adminSpaces.find((n) => n.space.id === effectiveCloneSpace);

  const createTplMut = useMutation({
    mutationFn: () =>
      ipcClient.createProject({
        spaceId: effectiveCreateSpace,
        name: tplName,
        description: tplDesc,
        color: tplColor,
        isTemplate: true,
        startDate: tplStart || null,
        dueDate: tplDue || null,
      }),
    onSuccess: (created) => {
      setErrorMsg(null);
      setCreateOpen(false);
      setTplName("");
      setTplDesc("");
      setTplStart("");
      setTplDue("");
      void qc.invalidateQueries({ queryKey: ["projects", "templates"] });
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      openProject(created.id, "statuses");
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const cloneMut = useMutation({
    mutationFn: () =>
      ipcClient.cloneTemplate({
        templateId: cloneSource!.id,
        targetSpaceId: effectiveCloneSpace,
        targetFolderId: cloneFolderId || null,
        newName: cloneName,
        newStartDate: cloneStartDate || null,
      }),
    onSuccess: (created) => {
      setErrorMsg(null);
      setCloneSource(null);
      setCloneName("");
      setCloneFolderId("");
      setCloneStartDate("");
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
      openProject(created.id, "overview");
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const openCloneModal = (tpl: Project) => {
    setCloneSource(tpl);
    setCloneName(`${tpl.name} — Copie`);
    setCloneSpaceId(adminSpaces[0]?.space.id ?? tpl.spaceId);
    setCloneFolderId("");
    setCloneStartDate("");
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Layers className="h-5 w-5 text-brand-600 dark:text-brand-500" />
            {t("templates.title")}
          </h1>
          <p className="mt-0.5 max-w-3xl text-sm text-text-secondary">{t("templates.subtitle")}</p>
        </div>

        {adminSpaces.length > 0 ? (
          <Button
            onClick={() => setCreateOpen(true)}
            leftIcon={<Plus className="h-4 w-4" />}
          >
            {t("templates.createButton")}
          </Button>
        ) : null}
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {(templatesQuery.data ?? []).length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-center">
            <Layers className="h-10 w-10 text-text-muted" />
            <h2 className="mt-3 text-base font-semibold">{t("templates.emptyTitle")}</h2>
            <p className="mt-1 max-w-md text-xs text-text-secondary">
              {t("templates.emptyDesc")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {(templatesQuery.data ?? []).map((tpl) => (
            <Card key={tpl.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="h-3 w-3 rounded-full"
                    style={{ backgroundColor: tpl.color }}
                  />
                  <Badge variant="brand">{t("projects.templateBadge")}</Badge>
                </div>
                <CardTitle className="mt-2 text-base">{tpl.name}</CardTitle>
                <CardDescription className="line-clamp-2">
                  {tpl.description || t("common.empty")}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex items-center gap-2 pt-2">
                {adminSpaces.length > 0 ? (
                  <Button
                    size="sm"
                    className="flex-1"
                    onClick={() => openCloneModal(tpl)}
                    leftIcon={<Copy className="h-3.5 w-3.5" />}
                  >
                    {t("projects.useTemplate")}
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openProject(tpl.id, "statuses")}
                  leftIcon={<Settings2 className="h-3.5 w-3.5" />}
                >
                  {t("templates.openTemplate")}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("templates.createButton")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            createTplMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Select
            id="tpl-space"
            label={t("templates.targetSpace")}
            value={effectiveCreateSpace}
            onChange={(e) => setTplSpaceId(e.target.value)}
          >
            {adminSpaces.map((n) => (
              <option key={n.space.id} value={n.space.id}>
                {n.space.name}
              </option>
            ))}
          </Select>
          <Input
            id="tpl-name"
            label={t("common.name")}
            placeholder={t("spaces.projectNamePlaceholder")}
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            required
          />
          <Input
            id="tpl-desc"
            label={t("common.description")}
            value={tplDesc}
            onChange={(e) => setTplDesc(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              id="tpl-start"
              type="date"
              label={t("spaces.startDate")}
              value={tplStart}
              onChange={(e) => setTplStart(e.target.value)}
            />
            <Input
              id="tpl-due"
              type="date"
              label={t("spaces.dueDate")}
              value={tplDue}
              onChange={(e) => setTplDue(e.target.value)}
            />
          </div>
          <ColorPicker label={t("common.color")} value={tplColor} onChange={setTplColor} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={createTplMut.isPending}>
              {t("common.create")}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(cloneSource)}
        onClose={() => setCloneSource(null)}
        title={t("templates.cloneTitle")}
        description={t("templates.cloneSubtitle")}
      >
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            cloneMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Input
            id="clone-name"
            label={t("templates.newProjectName")}
            value={cloneName}
            onChange={(e) => setCloneName(e.target.value)}
            required
          />
          <Select
            id="clone-space"
            label={t("templates.targetSpace")}
            value={effectiveCloneSpace}
            onChange={(e) => {
              setCloneSpaceId(e.target.value);
              setCloneFolderId("");
            }}
          >
            {adminSpaces.map((n) => (
              <option key={n.space.id} value={n.space.id}>
                {n.space.name}
              </option>
            ))}
          </Select>
          <Select
            id="clone-folder"
            label={t("templates.targetFolder")}
            value={cloneFolderId}
            onChange={(e) => setCloneFolderId(e.target.value)}
          >
            <option value="">{t("spaces.noFolder")}</option>
            {(targetSpaceNode?.folders ?? []).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Select>
          <Input
            id="clone-start"
            type="date"
            label={t("templates.newStartDate")}
            value={cloneStartDate}
            onChange={(e) => setCloneStartDate(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCloneSource(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={cloneMut.isPending}>
              {t("templates.cloneAction")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
