import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Building2,
  KeyRound,
  Pencil,
  Phone,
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
import { useSessionStore } from "@core/session/useSessionStore";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ColorPicker,
  HelpTip,
  Input,
  Modal,
  Select,
  requestDeleteConfirmation,
} from "@shared/index";

interface UserFormState {
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  organization: string;
  jobTitle: string;
  department: string;
  notes: string;
  password: string;
  globalRole: GlobalRole;
  isActive: boolean;
  avatarColor: string;
  locale: string;
}

const EMPTY_USER_FORM: UserFormState = {
  email: "",
  firstName: "",
  lastName: "",
  phone: "",
  organization: "",
  jobTitle: "",
  department: "",
  notes: "",
  password: "",
  globalRole: "MEMBER",
  isActive: true,
  avatarColor: "#6366F1",
  locale: "fr",
};

function deriveDisplayName(firstName: string, lastName: string, fallback = ""): string {
  const combined = `${firstName.trim()} ${lastName.trim()}`.trim();
  return combined || fallback.trim();
}

export function AdminPanel() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const currentUser = useSessionStore((s) => s.status?.currentUser);
  const refreshSession = useSessionStore((s) => s.refresh);

  const [tab, setTab] = useState<"users" | "rbac">("users");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal création / édition utilisateur
  const [userModalMode, setUserModalMode] = useState<"create" | "edit" | null>(null);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [userForm, setUserForm] = useState<UserFormState>(EMPTY_USER_FORM);

  // Modal reset MDP
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [resetPwd, setResetPwd] = useState("");

  // RBAC Matrix state (géré exclusivement par espace, par l'administrateur)
  const [selectedSpaceId, setSelectedSpaceId] = useState<string>("");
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

  const openCreateModal = () => {
    setErrorMsg(null);
    setEditingUser(null);
    setUserForm(EMPTY_USER_FORM);
    setUserModalMode("create");
  };

  const openEditModal = (user: UserProfile) => {
    setErrorMsg(null);
    setEditingUser(user);
    const parts = user.displayName.trim().split(/\s+/);
    const fallbackFirst = parts[0] ?? "";
    const fallbackLast = parts.slice(1).join(" ");
    setUserForm({
      email: user.email,
      firstName: user.firstName || fallbackFirst,
      lastName: user.lastName || fallbackLast,
      phone: user.phone ?? "",
      organization: user.organization ?? "",
      jobTitle: user.jobTitle ?? "",
      department: user.department ?? "",
      notes: user.notes ?? "",
      password: "",
      globalRole: user.globalRole,
      isActive: user.isActive,
      avatarColor: user.avatarColor,
      locale: user.locale || "fr",
    });
    setUserModalMode("edit");
  };

  const createUserMut = useMutation({
    mutationFn: () =>
      ipcClient.adminCreateUser({
        email: userForm.email,
        displayName: deriveDisplayName(userForm.firstName, userForm.lastName),
        firstName: userForm.firstName,
        lastName: userForm.lastName,
        phone: userForm.phone,
        organization: userForm.organization,
        jobTitle: userForm.jobTitle,
        department: userForm.department,
        notes: userForm.notes,
        password: userForm.password,
        globalRole: userForm.globalRole,
        avatarColor: userForm.avatarColor,
        locale: userForm.locale,
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setUserModalMode(null);
      setUserForm(EMPTY_USER_FORM);
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      void qc.invalidateQueries({ queryKey: ["directory", "users"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const updateUserMut = useMutation({
    mutationFn: (payload: {
      user: UserProfile;
      displayName?: string;
      firstName?: string;
      lastName?: string;
      phone?: string;
      organization?: string;
      jobTitle?: string;
      department?: string;
      notes?: string;
      isActive?: boolean;
      globalRole?: GlobalRole;
      avatarColor?: string;
      locale?: string;
    }) =>
      ipcClient.adminUpdateUser({
        userId: payload.user.id,
        displayName: payload.displayName ?? payload.user.displayName,
        firstName: payload.firstName ?? payload.user.firstName,
        lastName: payload.lastName ?? payload.user.lastName,
        phone: payload.phone ?? payload.user.phone,
        organization: payload.organization ?? payload.user.organization,
        jobTitle: payload.jobTitle ?? payload.user.jobTitle,
        department: payload.department ?? payload.user.department,
        notes: payload.notes ?? payload.user.notes,
        globalRole: payload.globalRole ?? payload.user.globalRole,
        isActive: payload.isActive ?? payload.user.isActive,
        avatarColor: payload.avatarColor ?? payload.user.avatarColor,
        locale: payload.locale ?? payload.user.locale,
      }),
    onSuccess: (updated) => {
      setErrorMsg(null);
      setUserModalMode(null);
      setEditingUser(null);
      void qc.invalidateQueries({ queryKey: ["admin", "users"] });
      void qc.invalidateQueries({ queryKey: ["directory", "users"] });
      if (currentUser && updated.id === currentUser.id) {
        void refreshSession();
      }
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
      setAssignUserId("");
      void qc.invalidateQueries({ queryKey: ["space", activeSpaceId, "members"] });
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const removeSpaceMemberMut = useMutation({
    mutationFn: (vars: { spaceId: string; userId: string }) =>
      ipcClient.removeSpaceMember(vars.spaceId, vars.userId),
    onSuccess: () => {
      setErrorMsg(null);
      void qc.invalidateQueries({ queryKey: ["space", activeSpaceId, "members"] });
      void qc.invalidateQueries({ queryKey: ["workspace", "tree"] });
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const handleUserModalSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (userModalMode === "create") {
      createUserMut.mutate();
    } else if (userModalMode === "edit" && editingUser) {
      updateUserMut.mutate({
        user: editingUser,
        displayName: deriveDisplayName(
          userForm.firstName,
          userForm.lastName,
          editingUser.displayName,
        ),
        firstName: userForm.firstName,
        lastName: userForm.lastName,
        phone: userForm.phone,
        organization: userForm.organization,
        jobTitle: userForm.jobTitle,
        department: userForm.department,
        notes: userForm.notes,
        globalRole: userForm.globalRole,
        isActive: userForm.isActive,
        avatarColor: userForm.avatarColor,
        locale: userForm.locale,
      });
    }
  };

  const handleAssignMember = (e: FormEvent) => {
    e.preventDefault();
    if (!assignUserId || !activeSpaceId) return;
    upsertSpaceMemberMut.mutate({
      spaceId: activeSpaceId,
      userId: assignUserId,
      role: assignRole,
    });
  };

  const editingSelf = Boolean(editingUser && currentUser && editingUser.id === currentUser.id);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Shield className="h-5 w-5 text-brand-600 dark:text-brand-500" />
            {t("admin.title")}
            <HelpTip
              title={t("help.admin.title")}
              content={t("help.admin.content")}
              bullets={[
                t("help.admin.bullet1"),
                t("help.admin.bullet2"),
                t("help.admin.bullet3"),
              ]}
            />
          </h1>
          <p className="mt-0.5 text-sm text-text-secondary">{t("admin.subtitle")}</p>
        </div>
        {tab === "users" ? (
          <Button onClick={openCreateModal} leftIcon={<UserPlus className="h-4 w-4" />}>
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
                    <th className="px-4 py-3">{t("admin.organizationCol")}</th>
                    <th className="px-4 py-3">{t("admin.globalRole")}</th>
                    <th className="px-4 py-3">{t("admin.status")}</th>
                    <th className="px-4 py-3 text-right">{t("common.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-default">
                  {(usersQuery.data ?? []).map((user) => {
                    const isSelf = Boolean(currentUser && user.id === currentUser.id);
                    return (
                      <tr key={user.id} className="hover:bg-bg-secondary/30">
                        <td className="px-4 py-3 font-medium">
                          <button
                            type="button"
                            onClick={() => openEditModal(user)}
                            className="flex items-center gap-2.5 text-left hover:text-brand-600 dark:hover:text-brand-400 cursor-pointer"
                          >
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
                              style={{ backgroundColor: user.avatarColor }}
                            >
                              {user.displayName.slice(0, 2).toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate">{user.displayName}</span>
                                {isSelf ? (
                                  <Badge variant="brand" className="text-[10px]">
                                    {t("admin.youBadge")}
                                  </Badge>
                                ) : null}
                              </div>
                              {user.jobTitle ? (
                                <p className="truncate text-[11px] font-normal text-text-muted">
                                  {user.jobTitle}
                                  {user.department ? ` · ${user.department}` : ""}
                                </p>
                              ) : null}
                            </div>
                          </button>
                        </td>
                        <td className="px-4 py-3 text-text-secondary">
                          <div>{user.email}</div>
                          {user.phone ? (
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-text-muted">
                              <Phone className="h-3 w-3" />
                              {user.phone}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-xs text-text-secondary">
                          {user.organization ? (
                            <span className="inline-flex items-center gap-1">
                              <Building2 className="h-3.5 w-3.5 text-text-muted" />
                              {user.organization}
                            </span>
                          ) : (
                            <span className="text-text-muted">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`${t("admin.globalRole")} ${user.displayName}`}
                            value={user.globalRole}
                            disabled={isSelf}
                            title={isSelf ? t("admin.cannotEditSelfRole") : undefined}
                            onChange={(e) =>
                              updateUserMut.mutate({
                                user,
                                globalRole: e.target.value as GlobalRole,
                              })
                            }
                            className="h-8 rounded-md border border-border-default bg-bg-primary px-2 text-xs text-text-primary disabled:cursor-not-allowed disabled:opacity-55"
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
                              onClick={() => openEditModal(user)}
                              leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            >
                              {t("common.edit")}
                            </Button>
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
                              disabled={isSelf}
                              title={isSelf ? t("admin.cannotDeactivateSelf") : undefined}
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
                              {user.isActive ? t("admin.deactivate") : t("admin.activate")}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5 text-sm">
                {t("admin.tabs.rbac")}
                <HelpTip
                  title={t("help.rbac.title")}
                  content={t("help.rbac.content")}
                  bullets={[
                    t("help.rbac.bullet1"),
                    t("help.rbac.bullet2"),
                    t("help.rbac.bullet3"),
                  ]}
                />
              </CardTitle>
              <CardDescription>{t("admin.rbacCentralizedDesc")}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Select
                id="rbac-space-select"
                label={t("admin.rbacSelectSpace")}
                value={activeSpaceId}
                onChange={(e) => setSelectedSpaceId(e.target.value)}
              >
                {(treeQuery.data ?? []).map((node) => (
                  <option key={node.space.id} value={node.space.id}>
                    {node.space.name}
                  </option>
                ))}
              </Select>

              <form
                onSubmit={handleAssignMember}
                className="flex flex-col gap-3 border-t border-border-default pt-4"
              >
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
              <CardTitle className="text-sm">{t("admin.rbacSpaceLevel")}</CardTitle>
              <CardDescription>
                {activeSpaceNode?.space.name ?? t("workspace.nav.noSpaces")}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2">
                {(spaceMembersQuery.data ?? []).length === 0 ? (
                  <li className="text-xs text-text-muted">{t("common.empty")}</li>
                ) : (
                  (spaceMembersQuery.data ?? []).map((m) => {
                    const isProtected =
                      m.globalRole === "ADMIN" ||
                      Boolean(currentUser && m.userId === currentUser.id);
                    return (
                      <li
                        key={m.userId}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border-default bg-bg-primary px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-medium">{m.displayName}</p>
                            {m.globalRole === "ADMIN" ? (
                              <Badge variant="brand" className="text-[10px]">
                                {t("roles.globalAdmin")}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-text-muted">{m.email}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            value={m.globalRole === "ADMIN" ? "ADMIN" : m.role}
                            disabled={isProtected}
                            title={isProtected ? t("admin.globalAdminProtected") : undefined}
                            onChange={(e) =>
                              upsertSpaceMemberMut.mutate({
                                spaceId: activeSpaceId,
                                userId: m.userId,
                                role: e.target.value as ScopeRole,
                              })
                            }
                            className="h-8 rounded-md border border-border-default bg-bg-elevated px-2 text-xs disabled:cursor-not-allowed disabled:opacity-55"
                          >
                            <option value="ADMIN">{t("roles.ADMIN")}</option>
                            <option value="CONTRIBUTOR">{t("roles.CONTRIBUTOR")}</option>
                            <option value="READER">{t("roles.READER")}</option>
                          </select>
                          {!isProtected ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={t("spaces.removeMember")}
                              onClick={() =>
                                requestDeleteConfirmation({
                                  itemLabel: m.displayName,
                                  entityType: t("confirmDelete.types.memberAccess"),
                                  onConfirm: () =>
                                    removeSpaceMemberMut.mutate({
                                      spaceId: activeSpaceId,
                                      userId: m.userId,
                                    }),
                                })
                              }
                            >
                              <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                            </Button>
                          ) : (
                            <span className="w-8" />
                          )}
                        </div>
                      </li>
                    );
                  })
                )}
              </ul>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Modale complète Création / Édition d'une fiche utilisateur */}
      <Modal
        open={userModalMode !== null}
        onClose={() => {
          setUserModalMode(null);
          setEditingUser(null);
        }}
        title={
          userModalMode === "edit" ? t("admin.editUserTitle") : t("admin.createUserTitle")
        }
        description={
          userModalMode === "edit" ? editingUser?.email : t("admin.createUserDesc")
        }
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleUserModalSubmit} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              id="admin-user-first-name"
              label={t("admin.firstName")}
              value={userForm.firstName}
              onChange={(e) => setUserForm((f) => ({ ...f, firstName: e.target.value }))}
              required
            />
            <Input
              id="admin-user-last-name"
              label={t("admin.lastName")}
              value={userForm.lastName}
              onChange={(e) => setUserForm((f) => ({ ...f, lastName: e.target.value }))}
              required
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Input
                id="admin-user-email"
                type="email"
                label={t("admin.email")}
                value={userForm.email}
                onChange={(e) => setUserForm((f) => ({ ...f, email: e.target.value }))}
                disabled={userModalMode === "edit"}
                required
              />
              {userModalMode === "edit" ? (
                <span className="text-[11px] text-text-muted">
                  {t("admin.emailReadOnlyHint")}
                </span>
              ) : null}
            </div>
            <Input
              id="admin-user-phone"
              type="tel"
              label={t("admin.phone")}
              placeholder="+33 6 00 00 00 00"
              value={userForm.phone}
              onChange={(e) => setUserForm((f) => ({ ...f, phone: e.target.value }))}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              id="admin-user-org"
              label={t("admin.organization")}
              value={userForm.organization}
              onChange={(e) => setUserForm((f) => ({ ...f, organization: e.target.value }))}
            />
            <Input
              id="admin-user-title"
              label={t("admin.jobTitle")}
              value={userForm.jobTitle}
              onChange={(e) => setUserForm((f) => ({ ...f, jobTitle: e.target.value }))}
            />
            <Input
              id="admin-user-dept"
              label={t("admin.department")}
              value={userForm.department}
              onChange={(e) => setUserForm((f) => ({ ...f, department: e.target.value }))}
            />
          </div>

          {userModalMode === "create" ? (
            <Input
              id="admin-new-password"
              type="password"
              label={t("admin.password")}
              value={userForm.password}
              onChange={(e) => setUserForm((f) => ({ ...f, password: e.target.value }))}
              required
            />
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              id="admin-user-role"
              label={t("admin.globalRole")}
              value={userForm.globalRole}
              disabled={editingSelf}
              onChange={(e) =>
                setUserForm((f) => ({ ...f, globalRole: e.target.value as GlobalRole }))
              }
            >
              <option value="MEMBER">{t("roles.globalMember")}</option>
              <option value="ADMIN">{t("roles.globalAdmin")}</option>
            </Select>

            {userModalMode === "edit" ? (
              <Select
                id="admin-user-active"
                label={t("admin.activeField")}
                value={userForm.isActive ? "yes" : "no"}
                disabled={editingSelf}
                onChange={(e) =>
                  setUserForm((f) => ({ ...f, isActive: e.target.value === "yes" }))
                }
              >
                <option value="yes">{t("common.yes")}</option>
                <option value="no">{t("common.no")}</option>
              </Select>
            ) : null}

            <Select
              id="admin-user-locale"
              label={t("admin.preferredLocale")}
              value={userForm.locale}
              onChange={(e) => setUserForm((f) => ({ ...f, locale: e.target.value }))}
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
            </Select>
          </div>

          <ColorPicker
            label={t("common.color")}
            value={userForm.avatarColor}
            onChange={(color) => setUserForm((f) => ({ ...f, avatarColor: color }))}
          />

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="admin-user-notes"
              className="text-xs font-medium text-text-secondary"
            >
              {t("admin.notes")}
            </label>
            <textarea
              id="admin-user-notes"
              rows={3}
              value={userForm.notes}
              onChange={(e) => setUserForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder={t("admin.notesPlaceholder")}
              className="rounded-lg border border-border-default bg-bg-primary p-2.5 text-sm text-text-primary outline-none focus:border-brand-500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => {
                setUserModalMode(null);
                setEditingUser(null);
              }}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="submit"
              disabled={createUserMut.isPending || updateUserMut.isPending}
            >
              {userModalMode === "edit" ? t("common.save") : t("common.create")}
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
