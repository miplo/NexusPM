import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  KeyRound,
  Plus,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  extractErrorMessage,
  ipcClient,
  type GlobalRole,
  type ScopeRole,
  type UserProfile,
} from "@core/ipc/client";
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

export function AdminPanel() {
  const { t } = useTranslation();
  const qc = useQueryClient();

  const [tab, setTab] = useState<"users" | "rbac">("users");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal création utilisateur
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<GlobalRole>("MEMBER");
  const [newColor, setNewColor] = useState("#6366F1");

  // Modal reset MDP
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPwd, setResetPwd] = useState("");

  // RBAC Matrix state
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>("");
  const [selectedProjectId, setSelectedProjectId] = useState<string>("");
  const [assignUserId, setAssignUserId] = useState<string>("");
  const [assignRole, setAssignRole] = useState<ScopeRole>("CONTRIBUTOR");

  const usersQuery = useQuery({
    queryKey: ["admin", "users"],
    queryFn: () => ipcClient.adminListUsers(),
  });

  const treeQuery = useQuery({
    queryKey: ["workspace", "tree"],
    queryFn: () => ipcClient.getWorkspaceTree(true),
  });

  const activeSpaceId = selectedSpaceId || treeQuery.data?.[0]?.space.id || "";
  const activeSpaceNode = treeQuery.data?.find((n) => n.space.id === activeSpaceId);

  const spaceMembersQuery = useQuery({
    queryKey: ["space", activeSpaceId, "members"],
    queryFn: () => ipcClient.listSpaceMembers(activeSpaceId),
    enabled: Boolean(activeSpaceId),
  });

  const projectDetailsQuery = useQuery({
    queryKey: ["project", selectedProjectId, "details"],
    queryFn: () => ipcClient.getProjectDetails(selectedProjectId),
    enabled: Boolean(selectedProjectId),
  });

  const createUserMut = useMutation({
    mutationFn: () =>
      ipcClient.adminCreateUser({
        displayName: newName,
        email: newEmail,
        password: newPassword,
        globalRole: newRole,
        avatarColor: newColor,
        locale: "fr",
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setCreateOpen(false);
      setNewName("");
      setNewEmail("");
      setNewPassword("");
      setNewRole("MEMBER");
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      void qc.invalidateQueries({ queryKey: ["directory", "users"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const updateUserMut = useMutation({
    mutationFn: (payload: {
      user: UserProfile;
      isActive?: boolean;
      globalRole?: GlobalRole;
    }) =>
      ipcClient.adminUpdateUser({
        userId: payload.user.id,
        displayName: payload.user.displayName,
        globalRole: payload.globalRole ?? payload.user.globalRole,
        isActive: payload.isActive ?? payload.user.isActive,
        avatarColor: payload.user.avatarColor,
        locale: payload.user.locale,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const resetPwdMut = useMutation({
    mutationFn: () =>
      ipcClient.adminResetPassword({
        userId: resetTarget!.id,
        newPassword: resetPwd,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setResetTarget(null);
      setResetPwd("");
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const upsertSpaceMemberMut = useMutation({
    mutationFn: (vars: { spaceId: string; userId: string; role: ScopeRole }) =>
      ipcClient.upsertSpaceMember(vars.spaceId, vars.userId, vars.role),
    onSuccess: () => {
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["space", activeSpaceId, "members"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const removeSpaceMemberMut = useMutation({
    mutationFn: (vars: { spaceId: string; userId: string }) =>
      ipcClient.removeSpaceMember(vars.spaceId, vars.userId),
    onSuccess: () => {
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["space", activeSpaceId, "members"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const upsertProjectMemberMut = useMutation({
    mutationFn: (vars: { projectId: string; userId: string; role: ScopeRole }) =>
      ipcClient.upsertProjectMember(vars.projectId, vars.userId, vars.role),
    onSuccess: () => {
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["project", selectedProjectId, "details"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const removeProjectMemberMut = useMutation({
    mutationFn: (vars: { projectId: string; userId: string }) =>
      ipcClient.removeProjectMember(vars.projectId, vars.userId),
    onSuccess: () => {
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["project", selectedProjectId, "details"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const handleCreateUser = (e: FormEvent) => {
    e.preventDefault();
    createUserMut.mutate();
  };

  const handleAssignMember = (e: FormEvent) => {
    e.preventDefault();
    if (!assignUserId) return;
    if (selectedProjectId) {
      upsertProjectMemberMut.mutate({
        projectId: selectedProjectId,
        userId: assignUserId,
        role: assignRole,
      });
    } else if (activeSpaceId) {
      upsertSpaceMemberMut.mutate({
        spaceId: activeSpaceId,
        userId: assignUserId,
        role: assignRole,
      });
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Shield className="h-5 w-5 text-brand-600 dark:text-brand-500" />
            {t("admin.title")}
          </h1>
          <p className="mt-0.5 text-sm text-text-secondary">{t("admin.subtitle")}</p>
        </div>
        {tab === "users" ? (
          <Button
            onClick={() => setCreateOpen(true)}
            leftIcon={<UserPlus className="h-4 w-4" />}
          >
            {t("admin.createUser")}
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

      <div className="flex items-center gap-2 border-b border-border-default">
        <button
          type="button"
          onClick={() => setTab("users")}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
            tab === "users"
              ? "border-brand-600 text-brand-600 dark:text-brand-500"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <Users className="h-4 w-4" />
          {t("admin.tabs.users")}
        </button>
        <button
          type="button"
          onClick={() => setTab("rbac")}
          className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
            tab === "rbac"
              ? "border-brand-600 text-brand-600 dark:text-brand-500"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <Shield className="h-4 w-4" />
          {t("admin.tabs.rbac")}
        </button>
      </div>

      {tab === "users" ? (
        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border-default bg-bg-secondary/60 text-xs uppercase text-text-muted">
                  <tr>
                    <th className="px-4 py-3">{t("admin.displayName")}</th>
                    <th className="px-4 py-3">{t("admin.email")}</th>
                    <th className="px-4 py-3">{t("admin.globalRole")}</th>
                    <th className="px-4 py-3">{t("admin.status")}</th>
                    <th className="px-4 py-3 text-right">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {(usersQuery.data ?? []).map((user) => (
                    <tr key={user.id} className="hover:bg-bg-secondary/30">
                      <td className="px-4 py-3 font-medium">
                        <div className="flex items-center gap-2.5">
                          <span
                            className="flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white"
                            style={{ backgroundColor: user.avatarColor }}
                          >
                            {user.displayName.slice(0, 2).toUpperCase()}
                          </span>
                          <span>{user.displayName}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-text-secondary">{user.email}</td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`${t("admin.globalRole")} ${user.displayName}`}
                          value={user.globalRole}
                          onChange={(e) =>
                            updateUserMut.mutate({
                              user,
                              globalRole: e.target.value as GlobalRole,
                            })
                          }
                          className="h-8 rounded-md border border-border-default bg-bg-primary px-2 text-xs text-text-primary"
                        >
                          <option value="ADMIN">{t("roles.globalAdmin")}</option>
                          <option value="MEMBER">{t("roles.globalMember")}</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={user.isActive ? "success" : "danger"}>
                          {user.isActive ? t("admin.active") : t("admin.inactive")}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setResetTarget(user)}
                            leftIcon={<KeyRound className="h-3.5 w-3.5" />}
                          >
                            {t("admin.resetPassword")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              updateUserMut.mutate({ user, isActive: !user.isActive })
                            }
                            leftIcon={
                              user.isActive ? (
                                <UserX className="h-3.5 w-3.5 text-status-danger" />
                              ) : (
                                <UserCheck className="h-3.5 w-3.5 text-status-success" />
                              )
                            }
                          >
                            {user.isActive ? t("admin.inactive") : t("admin.active")}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle className="text-sm">{t("admin.tabs.rbac")}</CardTitle>
              <CardDescription>{t("spaces.membersSubtitle")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Select
                id="rbac-space-select"
                label={t("admin.rbacSelectSpace")}
                value={activeSpaceId}
                onChange={(e) => {
                  setSelectedSpaceId(e.target.value);
                  setSelectedProjectId("");
                }}
              >
                {(treeQuery.data ?? []).map((node) => (
                  <option key={node.space.id} value={node.space.id}>
                    {node.space.name}
                  </option>
                ))}
              </Select>

              <Select
                id="rbac-project-select"
                label={t("admin.rbacSelectProject")}
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                disabled={!activeSpaceNode}
              >
                <option value="">— {t("admin.rbacSpaceLevel")} —</option>
                {(activeSpaceNode?.projects ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>

              <form onSubmit={handleAssignMember} className="flex flex-col gap-3 border-t border-border-default pt-4">
                <Select
                  id="rbac-user-select"
                  label={t("spaces.selectUser")}
                  value={assignUserId}
                  onChange={(e) => setAssignUserId(e.target.value)}
                >
                  <option value="">— {t("spaces.selectUser")} —</option>
                  {(usersQuery.data ?? [])
                    .filter((u) => u.isActive)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.displayName} ({u.email})
                      </option>
                    ))}
                </Select>

                <Select
                  id="rbac-role-select"
                  label={t("spaces.addMember")}
                  value={assignRole}
                  onChange={(e) => setAssignRole(e.target.value as ScopeRole)}
                >
                  <option value="ADMIN">{t("roles.ADMIN")}</option>
                  <option value="CONTRIBUTOR">{t("roles.CONTRIBUTOR")}</option>
                  <option value="READER">{t("roles.READER")}</option>
                </Select>

                <Button
                  type="submit"
                  disabled={!activeSpaceId || !assignUserId}
                  leftIcon={<Plus className="h-4 w-4" />}
                >
                  {t("spaces.addMember")}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-sm">
                {selectedProjectId ? t("admin.rbacProjectLevel") : t("admin.rbacSpaceLevel")}
              </CardTitle>
              <CardDescription>
                {selectedProjectId
                  ? projectDetailsQuery.data?.project.name
                  : activeSpaceNode?.space.name ?? t("workspace.nav.noSpaces")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {selectedProjectId ? (
                <ul className="flex flex-col gap-2">
                  {(projectDetailsQuery.data?.members ?? []).length === 0 ? (
                    <li className="text-xs text-text-muted">{t("common.empty")}</li>
                  ) : (
                    (projectDetailsQuery.data?.members ?? []).map((m) => (
                      <li
                        key={m.userId}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-primary px-3 py-2"
                      >
                        <div>
                          <p className="text-sm font-medium">{m.displayName}</p>
                          <p className="text-xs text-text-muted">{m.email}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={m.role}
                            onChange={(e) =>
                              upsertProjectMemberMut.mutate({
                                projectId: selectedProjectId,
                                userId: m.userId,
                                role: e.target.value as ScopeRole,
                              })
                            }
                            className="h-8 rounded-md border border-border-default bg-bg-elevated px-2 text-xs"
                          >
                            <option value="ADMIN">{t("roles.ADMIN")}</option>
                            <option value="CONTRIBUTOR">{t("roles.CONTRIBUTOR")}</option>
                            <option value="READER">{t("roles.READER")}</option>
                          </select>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              removeProjectMemberMut.mutate({
                                projectId: selectedProjectId,
                                userId: m.userId,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                          </Button>
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              ) : (
                <ul className="flex flex-col gap-2">
                  {(spaceMembersQuery.data ?? []).length === 0 ? (
                    <li className="text-xs text-text-muted">{t("common.empty")}</li>
                  ) : (
                    (spaceMembersQuery.data ?? []).map((m) => (
                      <li
                        key={m.userId}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-primary px-3 py-2"
                      >
                        <div>
                          <p className="text-sm font-medium">{m.displayName}</p>
                          <p className="text-xs text-text-muted">{m.email}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={m.role}
                            onChange={(e) =>
                              upsertSpaceMemberMut.mutate({
                                spaceId: activeSpaceId,
                                userId: m.userId,
                                role: e.target.value as ScopeRole,
                              })
                            }
                            className="h-8 rounded-md border border-border-default bg-bg-elevated px-2 text-xs"
                          >
                            <option value="ADMIN">{t("roles.ADMIN")}</option>
                            <option value="CONTRIBUTOR">{t("roles.CONTRIBUTOR")}</option>
                            <option value="READER">{t("roles.READER")}</option>
                          </select>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              removeSpaceMemberMut.mutate({
                                spaceId: activeSpaceId,
                                userId: m.userId,
                              })
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                          </Button>
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("admin.createUserTitle")}
        description={t("admin.createUserDesc")}
      >
        <form onSubmit={handleCreateUser} className="flex flex-col gap-4">
          <Input
            id="admin-new-name"
            label={t("admin.displayName")}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            required
          />
          <Input
            id="admin-new-email"
            type="email"
            label={t("admin.email")}
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            required
          />
          <Input
            id="admin-new-password"
            type="password"
            label={t("admin.password")}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Select
            id="admin-new-role"
            label={t("admin.globalRole")}
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as GlobalRole)}
          >
            <option value="MEMBER">{t("roles.globalMember")}</option>
            <option value="ADMIN">{t("roles.globalAdmin")}</option>
          </Select>
          <ColorPicker label={t("common.color")} value={newColor} onChange={setNewColor} />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={createUserMut.isPending}>
              {t("common.create")}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={t("admin.resetPasswordTitle")}
        description={resetTarget?.email}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resetPwdMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <Input
            id="admin-reset-pwd"
            type="password"
            label={t("admin.newPassword")}
            value={resetPwd}
            onChange={(e) => setResetPwd(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setResetTarget(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={resetPwdMut.isPending}>
              {t("common.save")}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
