import { invoke } from "@tauri-apps/api/core";
import type {
  AddAttachmentRequest,
  AdminCreateUserRequest,
  AdminResetPasswordRequest,
  AdminUpdateUserRequest,
  AiActionPlan,
  AiConfigPublic,
  AiConnectionTestResult,
  AiExecutionReport,
  AiPriority,
  AiProposedAction,
  AiProvider,
  AppInfo,
  Attachment,
  AttachmentPayload,
  AuditLogEntry,
  AuditLogFilter,
  ChatChannel,
  ChatMessage,
  ChecklistItem,
  CloneTemplateRequest,
  Comment,
  CreateChannelRequest,
  CreateCustomFieldRequest,
  CreateFolderRequest,
  CreateProjectRequest,
  CreateSavedViewRequest,
  CreateSpaceRequest,
  CreateStatusRequest,
  CreateTaskRequest,
  CustomField,
  Folder,
  GenerateAiPlanRequest,
  GlobalSearchHit,
  HealthStatus,
  ImportedTaskRow,
  LocalToPostgresMigrationReport,
  LoginRequest,
  MigrationConflictMode,
  MoveTaskRequest,
  NotificationItem,
  NotificationPreferences,
  PgConnectionProfile,
  PgConnectionTestResult,
  Project,
  ProjectDetails,
  ProjectExportBundle,
  ProjectMember,
  ProjectStatus,
  ProjectTimeEntry,
  SaveAiConfigRequest,
  SavePgProfileRequest,
  SavedView,
  ScopeRole,
  SendChatMessageRequest,
  SessionStatus,
  SetupFirstAdminRequest,
  Space,
  SpaceMember,
  SpaceTreeNode,
  StorageMode,
  Tag,
  TaskDependency,
  TaskDetail,
  TaskSummary,
  TestPgConnectionRequest,
  TimeEntry,
  UpdateCustomFieldRequest,
  UpdateFolderRequest,
  UpdateNotificationPrefsRequest,
  UpdateProjectRequest,
  UpdateSpaceRequest,
  UpdateStatusRequest,
  UpdateTaskRequest,
  UserProfile,
  VaultBackupReport,
} from "./types";

export * from "./types";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err && typeof err === "object" && "message" in err && typeof err.message === "string") {
    return err.message;
  }
  return "Une erreur inattendue est survenue.";
}

// --- État simulé uniquement utilisé en aperçu navigateur / tests Vitest hors Tauri ---
let mockSeq = 1;
function nextMockId(): string {
  const n = String(mockSeq++).padStart(12, "0");
  return `00000000-0000-4000-8000-${n}`;
}

interface MockStore {
  connected: boolean;
  mode: StorageMode | null;
  storageLabel: string | null;
  vaultPath: string;
  pgProfiles: PgConnectionProfile[];
  users: { profile: UserProfile; password: string }[];
  currentUser: UserProfile | null;
  spaces: Space[];
  spaceMembers: SpaceMember[];
  folders: Folder[];
  projects: Project[];
  projectMembers: ProjectMember[];
  statuses: ProjectStatus[];
  customFields: CustomField[];
  tasks: TaskSummary[];
  checklists: ChecklistItem[];
  tags: Tag[];
  comments: Comment[];
  attachments: { meta: Attachment; dataBase64: string }[];
  timeEntries: TimeEntry[];
  savedViews: SavedView[];
  dependencies: TaskDependency[];
  auditLogs: AuditLogEntry[];
  channels: ChatChannel[];
  messages: { msg: ChatMessage; attachmentBase64?: string }[];
  notifications: NotificationItem[];
  notifPrefs: NotificationPreferences | null;
  aiConfig: AiConfigPublic;
  aiSecretKey: string | null;
}

const mock: MockStore = {
  connected: false,
  mode: null,
  storageLabel: null,
  vaultPath: "C:\\Users\\Demo\\AppData\\Local\\miplo\\NexusPM\\data\\nexuspm.nxdb",
  pgProfiles: [],
  users: [],
  currentUser: null,
  spaces: [],
  spaceMembers: [],
  folders: [],
  projects: [],
  projectMembers: [],
  statuses: [],
  customFields: [],
  tasks: [],
  checklists: [],
  tags: [],
  comments: [],
  attachments: [],
  timeEntries: [],
  savedViews: [],
  dependencies: [],
  auditLogs: [],
  channels: [],
  messages: [],
  notifications: [],
  notifPrefs: null,
  aiConfig: {
    provider: "google_gemini",
    model: "gemini-2.5-flash",
    localBaseUrl: "http://localhost:11434/v1",
    hasAiApiKey: false,
  },
  aiSecretKey: null,
};

export function resetBrowserMockSession(): void {
  mockSeq = 1;
  mock.connected = false;
  mock.mode = null;
  mock.storageLabel = null;
  mock.pgProfiles = [];
  mock.users = [];
  mock.currentUser = null;
  mock.spaces = [];
  mock.spaceMembers = [];
  mock.folders = [];
  mock.projects = [];
  mock.projectMembers = [];
  mock.statuses = [];
  mock.customFields = [];
  mock.tasks = [];
  mock.checklists = [];
  mock.tags = [];
  mock.comments = [];
  mock.attachments = [];
  mock.timeEntries = [];
  mock.savedViews = [];
  mock.dependencies = [];
  mock.auditLogs = [];
  mock.channels = [];
  mock.messages = [];
  mock.notifications = [];
  mock.notifPrefs = null;
  mock.aiConfig = {
    provider: "google_gemini",
    model: "gemini-2.5-flash",
    localBaseUrl: "http://localhost:11434/v1",
    hasAiApiKey: false,
  };
  mock.aiSecretKey = null;
}

function buildMockSession(): SessionStatus {
  return {
    connected: mock.connected,
    mode: mock.connected ? (mock.mode ?? "local_offline") : null,
    storageLabel: mock.connected ? (mock.storageLabel ?? mock.vaultPath) : null,
    needsInitialSetup: mock.connected && mock.users.length === 0,
    currentUser: mock.currentUser,
    defaultVaultPath: mock.vaultPath,
    localVaultExists: mock.users.length > 0,
  };
}

function addMockDefaultStatuses(projectId: string): void {
  const defs: [string, string, "todo" | "in_progress" | "done", number, boolean][] = [
    ["À faire", "#64748B", "todo", 0, true],
    ["En cours", "#3B82F6", "in_progress", 1, false],
    ["Terminé", "#10B981", "done", 2, false],
  ];
  for (const [name, color, category, position, isDefault] of defs) {
    mock.statuses.push({
      id: nextMockId(),
      projectId,
      name,
      color,
      category,
      position,
      isDefault,
    });
  }
}

export const ipcClient = {
  async getAppInfo(): Promise<AppInfo> {
    if (!isTauriRuntime()) {
      return {
        name: "NexusPM",
        version: "2.1.5",
        platform: "browser-preview",
        arch: "web",
        supportedModes: ["local_offline", "online_postgres"],
        defaultLocale: "fr",
      };
    }
    return invoke<AppInfo>("get_app_info");
  },

  async healthCheck(): Promise<HealthStatus> {
    if (!isTauriRuntime()) {
      return { status: "ok", timestamp: new Date().toISOString(), backend: "browser-fallback" };
    }
    return invoke<HealthStatus>("health_check");
  },

  async getSessionStatus(): Promise<SessionStatus> {
    if (!isTauriRuntime()) return buildMockSession();
    return invoke<SessionStatus>("get_session_status");
  },

  async connectLocalMode(customPath?: string): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      mock.connected = true;
      mock.mode = "local_offline";
      if (customPath?.trim()) mock.vaultPath = customPath.trim();
      mock.storageLabel = mock.vaultPath;
      mock.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("connect_local_mode", {
      customPath: customPath?.trim() ? customPath.trim() : null,
    });
  },

  async listOnlineProfiles(): Promise<PgConnectionProfile[]> {
    if (!isTauriRuntime()) return [...mock.pgProfiles];
    return invoke<PgConnectionProfile[]>("list_online_profiles");
  },

  async saveOnlineProfile(request: SavePgProfileRequest): Promise<PgConnectionProfile> {
    if (!isTauriRuntime()) {
      if (
        !request.name.trim() ||
        !request.host.trim() ||
        !request.database.trim() ||
        !request.username.trim()
      ) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Nom, hôte, base de données et utilisateur sont requis.",
        };
      }
      if (!request.id && !request.password) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Le mot de passe PostgreSQL est requis pour un nouveau profil.",
        };
      }
      const id = request.id ?? nextMockId();
      const existing = mock.pgProfiles.find((p) => p.id === id);
      const profile: PgConnectionProfile = {
        id,
        name: request.name.trim(),
        host: request.host.trim(),
        port: request.port || 5432,
        database: request.database.trim(),
        username: request.username.trim(),
        sslMode: request.sslMode,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
      };
      mock.pgProfiles = [...mock.pgProfiles.filter((p) => p.id !== id), profile].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      return profile;
    }
    return invoke<PgConnectionProfile>("save_online_profile", { request });
  },

  async deleteOnlineProfile(profileId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.pgProfiles = mock.pgProfiles.filter((p) => p.id !== profileId);
      return;
    }
    return invoke<void>("delete_online_profile", { profileId });
  },

  async testOnlineConnection(request: TestPgConnectionRequest): Promise<PgConnectionTestResult> {
    if (!isTauriRuntime()) {
      const profile = request.profileId
        ? mock.pgProfiles.find((p) => p.id === request.profileId)
        : undefined;
      const host = request.host?.trim() || profile?.host;
      if (!host) {
        throw { code: "VALIDATION_ERROR", message: "L'adresse de l'hôte PostgreSQL est requise." };
      }
      const sslMode = request.sslMode ?? profile?.sslMode ?? "prefer";
      return {
        ok: true,
        serverVersion: "PostgreSQL 16.4 (simulation navigateur)",
        latencyMs: 12,
        tlsUsed: sslMode !== "disable",
      };
    }
    return invoke<PgConnectionTestResult>("test_online_connection", { request });
  },

  async connectOnlineMode(profileId: string): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      const profile = mock.pgProfiles.find((p) => p.id === profileId);
      if (!profile) {
        throw { code: "NOT_FOUND", message: "Profil PostgreSQL introuvable." };
      }
      mock.connected = true;
      mock.mode = "online_postgres";
      mock.storageLabel = `${profile.name} (${profile.host}:${profile.port}/${profile.database} · ${profile.sslMode !== "disable" ? "TLS" : "local"})`;
      mock.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("connect_online_mode", { profileId });
  },

  async disconnectWorkspace(): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      mock.connected = false;
      mock.mode = null;
      mock.storageLabel = null;
      mock.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("disconnect_workspace");
  },

  async backupLocalVaultForUpdate(targetVersion?: string | null): Promise<VaultBackupReport> {
    if (!isTauriRuntime()) {
      const ver = (targetVersion ?? "2.0.0").replace(/^v/, "");
      return {
        backedUp: true,
        backupPath: `C:\\Users\\Demo\\AppData\\Local\\miplo\\NexusPM\\data\\backups\\nexuspm.nxdb.pre-${ver}.bak`,
        sizeBytes: 4096,
      };
    }
    return invoke<VaultBackupReport>("backup_local_vault_for_update", {
      targetVersion: targetVersion ?? null,
    });
  },

  async restartApplication(): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke<void>("restart_application");
  },

  async migrateLocalToPostgres(
    profileId?: string | null,
    conflictMode: MigrationConflictMode = "skip_existing",
  ): Promise<LocalToPostgresMigrationReport> {
    if (!isTauriRuntime()) {
      const targetProfile = profileId
        ? mock.pgProfiles.find((p) => p.id === profileId)
        : mock.pgProfiles[0];
      if (!targetProfile && mock.mode !== "online_postgres") {
        throw {
          code: "VALIDATION_ERROR",
          message: "Aucune connexion PostgreSQL active ou configurée.",
        };
      }
      const totalAttBytes = mock.attachments.reduce((acc, a) => acc + a.meta.sizeBytes, 0);
      return {
        targetLabel: targetProfile
          ? `${targetProfile.name} (${targetProfile.host}:${targetProfile.port}/${targetProfile.database})`
          : (mock.storageLabel ?? "PostgreSQL"),
        conflictMode,
        spacesMigrated: mock.spaces.length,
        foldersMigrated: mock.folders.length,
        projectsMigrated: mock.projects.length,
        overwrittenProjects: conflictMode === "overwrite" ? mock.projects.length : 0,
        copiedProjects: conflictMode === "copy" ? mock.projects.length : 0,
        tasksMigrated: mock.tasks.length,
        skippedExistingProjects: 0,
        attachmentsMigrated: mock.attachments.length,
        attachmentsVerified: mock.attachments.length,
        attachmentsTotalBytes: totalAttBytes,
        chatChannelsMigrated: mock.channels.length,
        chatMessagesMigrated: mock.messages.length,
        integrityWarnings: [],
        migratedAt: new Date().toISOString(),
      };
    }
    return invoke<LocalToPostgresMigrationReport>("migrate_local_to_postgres", {
      profileId: profileId ?? null,
      conflictMode,
    });
  },

  async setupFirstAdmin(request: SetupFirstAdminRequest): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      if (mock.users.length > 0) {
        throw { code: "FORBIDDEN", message: "Un compte administrateur existe déjà." };
      }
      if (request.password.length < 8) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Le mot de passe doit contenir au moins 8 caractères.",
        };
      }
      if (request.password !== request.confirmPassword) {
        throw { code: "VALIDATION_ERROR", message: "Les mots de passe ne correspondent pas." };
      }
      const now = new Date().toISOString();
      const profile: UserProfile = {
        id: nextMockId(),
        email: request.email.trim().toLowerCase(),
        displayName: request.displayName.trim(),
        firstName: request.displayName.trim().split(" ")[0] ?? "",
        lastName: request.displayName.trim().split(" ").slice(1).join(" "),
        phone: "",
        organization: "",
        jobTitle: "",
        department: "",
        notes: "",
        globalRole: "ADMIN",
        isActive: true,
        avatarColor: "#4F46E5",
        locale: request.locale ?? "fr",
        createdAt: now,
        lastLoginAt: now,
      };
      mock.users.push({ profile, password: request.password });
      mock.currentUser = profile;
      return buildMockSession();
    }
    return invoke<SessionStatus>("setup_first_admin", { request });
  },

  async login(request: LoginRequest): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      const found = mock.users.find(
        (u) => u.profile.email === request.email.trim().toLowerCase(),
      );
      if (!found || found.password !== request.password) {
        throw { code: "UNAUTHORIZED", message: "Email ou mot de passe incorrect." };
      }
      if (!found.profile.isActive) {
        throw { code: "FORBIDDEN", message: "Ce compte a été désactivé par un administrateur." };
      }
      mock.currentUser = found.profile;
      return buildMockSession();
    }
    return invoke<SessionStatus>("login", { request });
  },

  async logout(): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      mock.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("logout");
  },

  // --- Admin ---
  async adminListUsers(): Promise<UserProfile[]> {
    if (!isTauriRuntime()) return mock.users.map((u) => u.profile);
    return invoke<UserProfile[]>("admin_list_users");
  },

  async listDirectoryUsers(): Promise<UserProfile[]> {
    if (!isTauriRuntime()) return mock.users.filter((u) => u.profile.isActive).map((u) => u.profile);
    return invoke<UserProfile[]>("list_directory_users");
  },

  async adminCreateUser(request: AdminCreateUserRequest): Promise<UserProfile> {
    if (!isTauriRuntime()) {
      const now = new Date().toISOString();
      const firstName = request.firstName?.trim() ?? "";
      const lastName = request.lastName?.trim() ?? "";
      const displayName =
        request.displayName.trim() || `${firstName} ${lastName}`.trim();
      const profile: UserProfile = {
        id: nextMockId(),
        email: request.email.trim().toLowerCase(),
        displayName,
        firstName,
        lastName,
        phone: request.phone?.trim() ?? "",
        organization: request.organization?.trim() ?? "",
        jobTitle: request.jobTitle?.trim() ?? "",
        department: request.department?.trim() ?? "",
        notes: request.notes?.trim() ?? "",
        globalRole: request.globalRole,
        isActive: true,
        avatarColor: request.avatarColor ?? "#6366F1",
        locale: request.locale ?? "fr",
        createdAt: now,
        lastLoginAt: null,
      };
      mock.users.push({ profile, password: request.password });
      return profile;
    }
    return invoke<UserProfile>("admin_create_user", { request });
  },

  async adminUpdateUser(request: AdminUpdateUserRequest): Promise<UserProfile> {
    if (!isTauriRuntime()) {
      const item = mock.users.find((u) => u.profile.id === request.userId);
      if (!item) throw { code: "NOT_FOUND", message: "Utilisateur introuvable." };
      if (mock.currentUser?.id === request.userId) {
        if (!request.isActive) {
          throw {
            code: "VALIDATION_ERROR",
            message: "Impossible de désactiver votre propre compte administrateur.",
          };
        }
        if (request.globalRole !== "ADMIN") {
          throw {
            code: "VALIDATION_ERROR",
            message: "Impossible de rétrograder votre propre rôle administrateur.",
          };
        }
      }
      item.profile = {
        ...item.profile,
        displayName: request.displayName.trim() || item.profile.displayName,
        firstName: request.firstName !== undefined ? request.firstName.trim() : item.profile.firstName,
        lastName: request.lastName !== undefined ? request.lastName.trim() : item.profile.lastName,
        phone: request.phone !== undefined ? request.phone.trim() : item.profile.phone,
        organization:
          request.organization !== undefined
            ? request.organization.trim()
            : item.profile.organization,
        jobTitle: request.jobTitle !== undefined ? request.jobTitle.trim() : item.profile.jobTitle,
        department:
          request.department !== undefined ? request.department.trim() : item.profile.department,
        notes: request.notes !== undefined ? request.notes.trim() : item.profile.notes,
        globalRole: request.globalRole,
        isActive: request.isActive,
        avatarColor: request.avatarColor,
        locale: request.locale,
      };
      return item.profile;
    }
    return invoke<UserProfile>("admin_update_user", { request });
  },

  async adminResetPassword(request: AdminResetPasswordRequest): Promise<void> {
    if (!isTauriRuntime()) {
      const item = mock.users.find((u) => u.profile.id === request.userId);
      if (item) item.password = request.newPassword;
      return;
    }
    return invoke<void>("admin_reset_password", { request });
  },

  // --- Spaces & Folders ---
  async getWorkspaceTree(includeTemplates = true): Promise<SpaceTreeNode[]> {
    if (!isTauriRuntime()) {
      return mock.spaces.map((space) => ({
        space,
        folders: mock.folders.filter((f) => f.spaceId === space.id),
        projects: mock.projects.filter(
          (p) => p.spaceId === space.id && (includeTemplates || !p.isTemplate),
        ),
      }));
    }
    return invoke<SpaceTreeNode[]>("get_workspace_tree", { includeTemplates });
  },

  async createSpace(request: CreateSpaceRequest): Promise<Space> {
    if (!isTauriRuntime()) {
      const now = new Date().toISOString();
      const space: Space = {
        id: nextMockId(),
        name: request.name.trim(),
        description: request.description ?? "",
        color: request.color ?? "#6366F1",
        icon: request.icon ?? "folder-kanban",
        createdBy: mock.currentUser?.id ?? nextMockId(),
        createdAt: now,
        updatedAt: now,
        effectiveRole: "ADMIN",
      };
      mock.spaces.push(space);
      return space;
    }
    return invoke<Space>("create_space", { request });
  },

  async updateSpace(request: UpdateSpaceRequest): Promise<Space> {
    if (!isTauriRuntime()) {
      const idx = mock.spaces.findIndex((s) => s.id === request.spaceId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Espace introuvable." };
      const trimmed = request.name.trim();
      if (!trimmed) throw { code: "VALIDATION_ERROR", message: "Le nom de l'espace est requis." };
      const duplicate = mock.spaces.find(
        (s) => s.id !== request.spaceId && s.name.trim().toLowerCase() === trimmed.toLowerCase(),
      );
      if (duplicate) {
        throw {
          code: "CONFLICT",
          message: `Un espace nommé « ${duplicate.name.trim()} » existe déjà. Choisissez un nom unique.`,
        };
      }
      const existing = mock.spaces[idx]!;
      const updated = {
        ...existing,
        ...request,
        name: trimmed,
        updatedAt: new Date().toISOString(),
      };
      mock.spaces[idx] = updated;
      return updated;
    }
    return invoke<Space>("update_space", { request });
  },

  async deleteSpace(spaceId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.spaces = mock.spaces.filter((s) => s.id !== spaceId);
      mock.folders = mock.folders.filter((f) => f.spaceId !== spaceId);
      mock.projects = mock.projects.filter((p) => p.spaceId !== spaceId);
      return;
    }
    return invoke<void>("delete_space", { spaceId });
  },

  async listSpaceMembers(spaceId: string): Promise<SpaceMember[]> {
    if (!isTauriRuntime()) return mock.spaceMembers.filter((m) => m.spaceId === spaceId);
    return invoke<SpaceMember[]>("list_space_members", { spaceId });
  },

  async upsertSpaceMember(spaceId: string, userId: string, role: ScopeRole): Promise<SpaceMember[]> {
    if (!isTauriRuntime()) {
      const user = mock.users.find((u) => u.profile.id === userId)?.profile;
      if (user) {
        mock.spaceMembers = mock.spaceMembers.filter(
          (m) => !(m.spaceId === spaceId && m.userId === userId),
        );
        mock.spaceMembers.push({
          spaceId,
          userId,
          email: user.email,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          globalRole: user.globalRole,
          role,
          createdAt: new Date().toISOString(),
        });
      }
      return mock.spaceMembers.filter((m) => m.spaceId === spaceId);
    }
    return invoke<SpaceMember[]>("upsert_space_member", { request: { spaceId, userId, role } });
  },

  async removeSpaceMember(spaceId: string, userId: string): Promise<SpaceMember[]> {
    if (!isTauriRuntime()) {
      mock.spaceMembers = mock.spaceMembers.filter(
        (m) => !(m.spaceId === spaceId && m.userId === userId),
      );
      return mock.spaceMembers.filter((m) => m.spaceId === spaceId);
    }
    return invoke<SpaceMember[]>("remove_space_member", { spaceId, userId });
  },

  async createFolder(request: CreateFolderRequest): Promise<Folder> {
    if (!isTauriRuntime()) {
      const now = new Date().toISOString();
      const folder: Folder = {
        id: nextMockId(),
        spaceId: request.spaceId,
        name: request.name.trim(),
        color: request.color ?? "#64748B",
        position: mock.folders.filter((f) => f.spaceId === request.spaceId).length,
        createdAt: now,
        updatedAt: now,
      };
      mock.folders.push(folder);
      return folder;
    }
    return invoke<Folder>("create_folder", { request });
  },

  async updateFolder(request: UpdateFolderRequest): Promise<Folder> {
    if (!isTauriRuntime()) {
      const idx = mock.folders.findIndex((f) => f.id === request.folderId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Dossier introuvable." };
      const updated = {
        ...mock.folders[idx]!,
        name: request.name.trim(),
        color: request.color,
        position: request.position,
        updatedAt: new Date().toISOString(),
      };
      mock.folders[idx] = updated;
      return updated;
    }
    return invoke<Folder>("update_folder", { request });
  },

  async deleteFolder(folderId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.folders = mock.folders.filter((f) => f.id !== folderId);
      mock.projects = mock.projects.map((p) =>
        p.folderId === folderId ? { ...p, folderId: null } : p,
      );
      return;
    }
    return invoke<void>("delete_folder", { folderId });
  },

  // --- Projects, Templates, Statuses & Custom Fields ---
  async getProjectDetails(projectId: string): Promise<ProjectDetails> {
    if (!isTauriRuntime()) {
      const project = mock.projects.find((p) => p.id === projectId);
      if (!project) throw { code: "NOT_FOUND", message: "Projet introuvable." };
      return {
        project,
        statuses: mock.statuses
          .filter((s) => s.projectId === projectId)
          .sort((a, b) => a.position - b.position),
        customFields: mock.customFields
          .filter((f) => f.projectId === projectId)
          .sort((a, b) => a.position - b.position),
        members: mock.projectMembers.filter((m) => m.projectId === projectId),
      };
    }
    return invoke<ProjectDetails>("get_project_details", { projectId });
  },

  async listTemplates(): Promise<Project[]> {
    if (!isTauriRuntime()) return mock.projects.filter((p) => p.isTemplate);
    return invoke<Project[]>("list_templates");
  },

  async createProject(request: CreateProjectRequest): Promise<Project> {
    if (!isTauriRuntime()) {
      const normalized = request.name.trim().toLowerCase();
      if (!normalized) {
        throw { code: "VALIDATION_ERROR", message: "Le nom du projet est requis." };
      }
      if (mock.projects.some((p) => p.name.trim().toLowerCase() === normalized)) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Un projet portant ce nom existe déjà. Veuillez choisir un nom unique.",
        };
      }
      const now = new Date().toISOString();
      const project: Project = {
        id: nextMockId(),
        spaceId: request.spaceId,
        folderId: request.folderId ?? null,
        name: request.name.trim(),
        description: request.description ?? "",
        color: request.color ?? "#6366F1",
        icon: request.icon ?? "briefcase",
        isTemplate: request.isTemplate ?? false,
        startDate: request.startDate ?? null,
        dueDate: request.dueDate ?? null,
        endDate: request.endDate ?? null,
        createdBy: mock.currentUser?.id ?? nextMockId(),
        createdAt: now,
        updatedAt: now,
        effectiveRole: "ADMIN",
      };
      mock.projects.push(project);
      addMockDefaultStatuses(project.id);
      return project;
    }
    return invoke<Project>("create_project", { request });
  },

  async updateProject(request: UpdateProjectRequest): Promise<Project> {
    if (!isTauriRuntime()) {
      const idx = mock.projects.findIndex((p) => p.id === request.projectId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Projet introuvable." };
      const normalized = request.name.trim().toLowerCase();
      if (!normalized) {
        throw { code: "VALIDATION_ERROR", message: "Le nom du projet est requis." };
      }
      if (
        mock.projects.some(
          (p) => p.id !== request.projectId && p.name.trim().toLowerCase() === normalized,
        )
      ) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Un projet portant ce nom existe déjà. Veuillez choisir un nom unique.",
        };
      }
      const updated = {
        ...mock.projects[idx]!,
        ...request,
        name: request.name.trim(),
        updatedAt: new Date().toISOString(),
      };
      mock.projects[idx] = updated;
      return updated;
    }
    return invoke<Project>("update_project", { request });
  },

  async deleteProject(projectId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.projects = mock.projects.filter((p) => p.id !== projectId);
      return;
    }
    return invoke<void>("delete_project", { projectId });
  },

  async cloneTemplate(request: CloneTemplateRequest): Promise<Project> {
    if (!isTauriRuntime()) {
      const tpl = mock.projects.find((p) => p.id === request.templateId);
      if (!tpl) throw { code: "NOT_FOUND", message: "Template introuvable." };
      const normalized = request.newName.trim().toLowerCase();
      if (mock.projects.some((p) => p.name.trim().toLowerCase() === normalized)) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Un projet portant ce nom existe déjà. Veuillez choisir un nom unique.",
        };
      }
      const now = new Date().toISOString();
      const cloned: Project = {
        ...tpl,
        id: nextMockId(),
        spaceId: request.targetSpaceId,
        folderId: request.targetFolderId ?? null,
        name: request.newName.trim(),
        isTemplate: false,
        startDate: request.newStartDate ?? tpl.startDate,
        createdAt: now,
        updatedAt: now,
      };
      mock.projects.push(cloned);
      for (const s of mock.statuses.filter((x) => x.projectId === tpl.id)) {
        mock.statuses.push({ ...s, id: nextMockId(), projectId: cloned.id });
      }
      for (const f of mock.customFields.filter((x) => x.projectId === tpl.id)) {
        mock.customFields.push({ ...f, id: nextMockId(), projectId: cloned.id });
      }
      return cloned;
    }
    return invoke<Project>("clone_template", { request });
  },

  async upsertProjectMember(
    projectId: string,
    userId: string,
    role: ScopeRole,
  ): Promise<ProjectMember[]> {
    if (!isTauriRuntime()) {
      const user = mock.users.find((u) => u.profile.id === userId)?.profile;
      if (user) {
        mock.projectMembers = mock.projectMembers.filter(
          (m) => !(m.projectId === projectId && m.userId === userId),
        );
        mock.projectMembers.push({
          projectId,
          userId,
          email: user.email,
          displayName: user.displayName,
          avatarColor: user.avatarColor,
          globalRole: user.globalRole,
          role,
          createdAt: new Date().toISOString(),
        });
      }
      return mock.projectMembers.filter((m) => m.projectId === projectId);
    }
    return invoke<ProjectMember[]>("upsert_project_member", {
      request: { projectId, userId, role },
    });
  },

  async removeProjectMember(projectId: string, userId: string): Promise<ProjectMember[]> {
    if (!isTauriRuntime()) {
      mock.projectMembers = mock.projectMembers.filter(
        (m) => !(m.projectId === projectId && m.userId === userId),
      );
      return mock.projectMembers.filter((m) => m.projectId === projectId);
    }
    return invoke<ProjectMember[]>("remove_project_member", { projectId, userId });
  },

  async createProjectStatus(request: CreateStatusRequest): Promise<ProjectStatus> {
    if (!isTauriRuntime()) {
      const status: ProjectStatus = {
        id: nextMockId(),
        projectId: request.projectId,
        name: request.name.trim(),
        color: request.color,
        category: request.category,
        position: mock.statuses.filter((s) => s.projectId === request.projectId).length,
        isDefault: false,
      };
      mock.statuses.push(status);
      return status;
    }
    return invoke<ProjectStatus>("create_project_status", { request });
  },

  async updateProjectStatus(request: UpdateStatusRequest): Promise<ProjectStatus> {
    if (!isTauriRuntime()) {
      const idx = mock.statuses.findIndex((s) => s.id === request.statusId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Statut introuvable." };
      const updated = { ...mock.statuses[idx]!, ...request };
      mock.statuses[idx] = updated;
      return updated;
    }
    return invoke<ProjectStatus>("update_project_status", { request });
  },

  async reorderProjectStatuses(projectId: string, orderedIds: string[]): Promise<ProjectStatus[]> {
    if (!isTauriRuntime()) {
      orderedIds.forEach((id, pos) => {
        const s = mock.statuses.find((x) => x.id === id && x.projectId === projectId);
        if (s) s.position = pos;
      });
      return mock.statuses
        .filter((s) => s.projectId === projectId)
        .sort((a, b) => a.position - b.position);
    }
    return invoke<ProjectStatus[]>("reorder_project_statuses", { projectId, orderedIds });
  },

  async deleteProjectStatus(statusId: string, fallbackStatusId?: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.statuses = mock.statuses.filter((s) => s.id !== statusId);
      return;
    }
    return invoke<void>("delete_project_status", {
      statusId,
      fallbackStatusId: fallbackStatusId ?? null,
    });
  },

  async createCustomField(request: CreateCustomFieldRequest): Promise<CustomField> {
    if (!isTauriRuntime()) {
      const field: CustomField = {
        id: nextMockId(),
        projectId: request.projectId,
        name: request.name.trim(),
        fieldType: request.fieldType,
        options: request.options ?? [],
        position: mock.customFields.filter((f) => f.projectId === request.projectId).length,
        isRequired: request.isRequired ?? false,
        createdAt: new Date().toISOString(),
      };
      mock.customFields.push(field);
      return field;
    }
    return invoke<CustomField>("create_custom_field", { request });
  },

  async updateCustomField(request: UpdateCustomFieldRequest): Promise<CustomField> {
    if (!isTauriRuntime()) {
      const idx = mock.customFields.findIndex((f) => f.id === request.fieldId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Champ introuvable." };
      const updated = { ...mock.customFields[idx]!, ...request };
      mock.customFields[idx] = updated;
      return updated;
    }
    return invoke<CustomField>("update_custom_field", { request });
  },

  async deleteCustomField(fieldId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.customFields = mock.customFields.filter((f) => f.id !== fieldId);
      return;
    }
    return invoke<void>("delete_custom_field", { fieldId });
  },

  // --- Tasks, Checklists, Tags, Comments, Attachments, Time, Saved Views & Ctrl+K ---
  async listProjectTasks(projectId: string): Promise<TaskSummary[]> {
    if (!isTauriRuntime()) {
      return mock.tasks
        .filter((t) => t.projectId === projectId && !t.parentTaskId)
        .map((t) => ({
          ...t,
          subtaskCount: mock.tasks.filter((s) => s.parentTaskId === t.id).length,
          checklistTotal: mock.checklists.filter((c) => c.taskId === t.id).length,
          checklistDone: mock.checklists.filter((c) => c.taskId === t.id && c.isDone).length,
          commentCount: mock.comments.filter((c) => c.taskId === t.id).length,
          attachmentCount: mock.attachments.filter((a) => a.meta.taskId === t.id).length,
          trackedSeconds: mock.timeEntries
            .filter((te) => te.taskId === t.id)
            .reduce((sum, te) => sum + te.durationSeconds, 0),
          activeTimerStartedAt:
            mock.timeEntries.find((te) => te.taskId === t.id && !te.endedAt)?.startedAt ?? null,
        }))
        .sort((a, b) => a.position - b.position);
    }
    return invoke<TaskSummary[]>("list_project_tasks", { projectId });
  },

  async getTaskDetail(taskId: string): Promise<TaskDetail> {
    if (!isTauriRuntime()) {
      const found = mock.tasks.find((t) => t.id === taskId);
      if (!found) throw { code: "NOT_FOUND", message: "Tâche introuvable." };
      const checklist = mock.checklists.filter((c) => c.taskId === taskId);
      const comments = mock.comments.filter((c) => c.taskId === taskId);
      const attachments = mock.attachments.filter((a) => a.meta.taskId === taskId).map((a) => a.meta);
      const timeEntries = mock.timeEntries.filter((te) => te.taskId === taskId);
      const subtasks = mock.tasks.filter((t) => t.parentTaskId === taskId);
      const task: TaskSummary = {
        ...found,
        subtaskCount: subtasks.length,
        checklistTotal: checklist.length,
        checklistDone: checklist.filter((c) => c.isDone).length,
        commentCount: comments.length,
        attachmentCount: attachments.length,
        trackedSeconds: timeEntries.reduce((s, te) => s + te.durationSeconds, 0),
        activeTimerStartedAt: timeEntries.find((te) => !te.endedAt)?.startedAt ?? null,
      };
      return { task, subtasks, checklist, comments, attachments, timeEntries };
    }
    return invoke<TaskDetail>("get_task_detail", { taskId });
  },

  async createTask(request: CreateTaskRequest): Promise<TaskSummary> {
    if (!isTauriRuntime()) {
      const now = new Date().toISOString();
      const parent = request.parentTaskId
        ? mock.tasks.find((t) => t.id === request.parentTaskId)
        : undefined;
      const defaultStatus =
        request.statusId ??
        mock.statuses.find((s) => s.projectId === request.projectId)?.id ??
        nextMockId();
      const task: TaskSummary = {
        id: nextMockId(),
        projectId: request.projectId,
        parentTaskId: request.parentTaskId ?? null,
        statusId: defaultStatus,
        title: request.title.trim(),
        description: request.description ?? "",
        priority: request.priority ?? "normal",
        assigneeId: request.assigneeId ?? parent?.assigneeId ?? null,
        startDate: request.startDate ?? parent?.startDate ?? null,
        dueDate: request.dueDate ?? parent?.dueDate ?? null,
        estimatedMinutes: request.estimatedMinutes ?? null,
        position: mock.tasks.filter((t) => t.projectId === request.projectId).length,
        isMilestone: request.isMilestone ?? false,
        createdBy: mock.currentUser?.id ?? nextMockId(),
        createdAt: now,
        updatedAt: now,
        subtaskCount: 0,
        checklistTotal: 0,
        checklistDone: 0,
        commentCount: 0,
        attachmentCount: 0,
        trackedSeconds: 0,
        activeTimerStartedAt: null,
        tags: [],
        customFieldValues: {},
      };
      mock.tasks.push(task);
      return task;
    }
    return invoke<TaskSummary>("create_task", { request });
  },

  async updateTask(request: UpdateTaskRequest): Promise<TaskSummary> {
    if (!isTauriRuntime()) {
      const idx = mock.tasks.findIndex((t) => t.id === request.taskId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Tâche introuvable." };
      const updated = { ...mock.tasks[idx]!, ...request, updatedAt: new Date().toISOString() };
      mock.tasks[idx] = updated;
      return updated;
    }
    return invoke<TaskSummary>("update_task", { request });
  },

  async moveTask(request: MoveTaskRequest): Promise<TaskSummary> {
    if (!isTauriRuntime()) {
      const idx = mock.tasks.findIndex((t) => t.id === request.taskId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Tâche introuvable." };
      const target = mock.tasks[idx]!;
      const siblings = mock.tasks
        .filter(
          (t) =>
            t.projectId === target.projectId &&
            t.parentTaskId === target.parentTaskId &&
            t.statusId === request.statusId &&
            t.id !== target.id,
        )
        .sort((a, b) => a.position - b.position);
      const insertAt = Math.max(0, Math.min(request.position, siblings.length));
      const updated = {
        ...target,
        statusId: request.statusId,
        position: insertAt,
        updatedAt: new Date().toISOString(),
      };
      siblings.splice(insertAt, 0, updated);
      siblings.forEach((item, pos) => {
        const mIdx = mock.tasks.findIndex((t) => t.id === item.id);
        if (mIdx >= 0) {
          mock.tasks[mIdx] = { ...item, position: pos };
        }
      });
      return mock.tasks.find((t) => t.id === target.id)!;
    }
    return invoke<TaskSummary>("move_task", { request });
  },

  async deleteTask(taskId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.tasks = mock.tasks.filter((t) => t.id !== taskId && t.parentTaskId !== taskId);
      return;
    }
    return invoke<void>("delete_task", { taskId });
  },

  async addChecklistItem(taskId: string, title: string): Promise<ChecklistItem> {
    if (!isTauriRuntime()) {
      const item: ChecklistItem = {
        id: nextMockId(),
        taskId,
        title: title.trim(),
        isDone: false,
        position: mock.checklists.filter((c) => c.taskId === taskId).length,
        createdAt: new Date().toISOString(),
      };
      mock.checklists.push(item);
      return item;
    }
    return invoke<ChecklistItem>("add_checklist_item", { taskId, title });
  },

  async toggleChecklistItem(itemId: string, isDone: boolean): Promise<ChecklistItem> {
    if (!isTauriRuntime()) {
      const item = mock.checklists.find((c) => c.id === itemId);
      if (!item) throw { code: "NOT_FOUND", message: "Checklist introuvable." };
      item.isDone = isDone;
      return { ...item };
    }
    return invoke<ChecklistItem>("toggle_checklist_item", { itemId, isDone });
  },

  async deleteChecklistItem(itemId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.checklists = mock.checklists.filter((c) => c.id !== itemId);
      return;
    }
    return invoke<void>("delete_checklist_item", { itemId });
  },

  async listSpaceTags(spaceId: string): Promise<Tag[]> {
    if (!isTauriRuntime()) return mock.tags.filter((t) => t.spaceId === spaceId);
    return invoke<Tag[]>("list_space_tags", { spaceId });
  },

  async createTag(spaceId: string, name: string, color: string): Promise<Tag> {
    if (!isTauriRuntime()) {
      const tag: Tag = { id: nextMockId(), spaceId, name: name.trim(), color };
      mock.tags.push(tag);
      return tag;
    }
    return invoke<Tag>("create_tag", { spaceId, name, color });
  },

  async attachTag(taskId: string, tagId: string): Promise<void> {
    if (!isTauriRuntime()) {
      const task = mock.tasks.find((t) => t.id === taskId);
      const tag = mock.tags.find((t) => t.id === tagId);
      if (task && tag && !task.tags.some((x) => x.id === tagId)) {
        task.tags = [...task.tags, tag];
      }
      return;
    }
    return invoke<void>("attach_tag", { taskId, tagId });
  },

  async detachTag(taskId: string, tagId: string): Promise<void> {
    if (!isTauriRuntime()) {
      const task = mock.tasks.find((t) => t.id === taskId);
      if (task) task.tags = task.tags.filter((x) => x.id !== tagId);
      return;
    }
    return invoke<void>("detach_tag", { taskId, tagId });
  },

  async setCustomFieldValue(
    taskId: string,
    customFieldId: string,
    value: unknown | null,
  ): Promise<void> {
    if (!isTauriRuntime()) {
      const task = mock.tasks.find((t) => t.id === taskId);
      if (task) {
        if (value === null || value === undefined || value === "") {
          const copy = { ...task.customFieldValues };
          delete copy[customFieldId];
          task.customFieldValues = copy;
        } else {
          task.customFieldValues = { ...task.customFieldValues, [customFieldId]: value };
        }
      }
      return;
    }
    return invoke<void>("set_custom_field_value", { taskId, customFieldId, value });
  },

  async addComment(taskId: string, bodyMd: string): Promise<Comment> {
    if (!isTauriRuntime()) {
      const now = new Date().toISOString();
      const comment: Comment = {
        id: nextMockId(),
        taskId,
        authorId: mock.currentUser?.id ?? nextMockId(),
        authorName: mock.currentUser?.displayName ?? "Utilisateur",
        authorColor: mock.currentUser?.avatarColor ?? "#6366F1",
        bodyMd: bodyMd.trim(),
        mentions: bodyMd
          .split(/\s+/)
          .filter((w) => w.startsWith("@"))
          .map((w) => w.slice(1)),
        createdAt: now,
        updatedAt: now,
      };
      mock.comments.push(comment);
      return comment;
    }
    return invoke<Comment>("add_comment", { taskId, bodyMd });
  },

  async deleteComment(commentId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.comments = mock.comments.filter((c) => c.id !== commentId);
      return;
    }
    return invoke<void>("delete_comment", { commentId });
  },

  async addAttachment(request: AddAttachmentRequest): Promise<Attachment> {
    if (!isTauriRuntime()) {
      const meta: Attachment = {
        id: nextMockId(),
        taskId: request.taskId,
        uploaderId: mock.currentUser?.id ?? nextMockId(),
        fileName: request.fileName,
        mimeType: request.mimeType,
        sizeBytes: Math.floor((request.dataBase64.length * 3) / 4),
        createdAt: new Date().toISOString(),
      };
      mock.attachments.push({ meta, dataBase64: request.dataBase64 });
      return meta;
    }
    return invoke<Attachment>("add_attachment", { request });
  },

  async readAttachment(attachmentId: string): Promise<AttachmentPayload> {
    if (!isTauriRuntime()) {
      const found = mock.attachments.find((a) => a.meta.id === attachmentId);
      if (!found) throw { code: "NOT_FOUND", message: "Pièce jointe introuvable." };
      return {
        fileName: found.meta.fileName,
        mimeType: found.meta.mimeType,
        dataBase64: found.dataBase64,
      };
    }
    return invoke<AttachmentPayload>("read_attachment", { attachmentId });
  },

  async deleteAttachment(attachmentId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.attachments = mock.attachments.filter((a) => a.meta.id !== attachmentId);
      return;
    }
    return invoke<void>("delete_attachment", { attachmentId });
  },

  async startTimer(taskId: string, note?: string): Promise<TimeEntry> {
    if (!isTauriRuntime()) {
      const now = new Date().toISOString();
      const entry: TimeEntry = {
        id: nextMockId(),
        taskId,
        userId: mock.currentUser?.id ?? nextMockId(),
        userName: mock.currentUser?.displayName ?? "Utilisateur",
        startedAt: now,
        endedAt: null,
        durationSeconds: 0,
        note: note ?? "",
        createdAt: now,
      };
      mock.timeEntries.unshift(entry);
      return entry;
    }
    return invoke<TimeEntry>("start_timer", { taskId, note: note ?? null });
  },

  async stopTimer(taskId: string): Promise<TimeEntry | null> {
    if (!isTauriRuntime()) {
      const active = mock.timeEntries.find((te) => te.taskId === taskId && !te.endedAt);
      if (!active) return null;
      active.endedAt = new Date().toISOString();
      active.durationSeconds = Math.max(
        1,
        Math.round((Date.now() - Date.parse(active.startedAt)) / 1000),
      );
      return { ...active };
    }
    return invoke<TimeEntry | null>("stop_timer", { taskId });
  },

  async addManualTime(taskId: string, durationMinutes: number, note?: string): Promise<TimeEntry> {
    if (!isTauriRuntime()) {
      const now = new Date().toISOString();
      const entry: TimeEntry = {
        id: nextMockId(),
        taskId,
        userId: mock.currentUser?.id ?? nextMockId(),
        userName: mock.currentUser?.displayName ?? "Utilisateur",
        startedAt: now,
        endedAt: now,
        durationSeconds: durationMinutes * 60,
        note: note ?? "",
        createdAt: now,
      };
      mock.timeEntries.unshift(entry);
      return entry;
    }
    return invoke<TimeEntry>("add_manual_time", { taskId, durationMinutes, note: note ?? null });
  },

  async updateTimeEntry(
    entryId: string,
    durationMinutes: number,
    note?: string,
  ): Promise<TimeEntry> {
    if (!isTauriRuntime()) {
      const item = mock.timeEntries.find((te) => te.id === entryId);
      if (!item) throw { code: "NOT_FOUND", message: "Entrée de temps introuvable." };
      item.durationSeconds = durationMinutes * 60;
      item.note = note?.trim() ?? "";
      return item;
    }
    return invoke<TimeEntry>("update_time_entry", {
      entryId,
      durationMinutes,
      note: note ?? null,
    });
  },

  async listProjectTimeEntries(projectId: string): Promise<ProjectTimeEntry[]> {
    if (!isTauriRuntime()) {
      const taskMap = new Map(
        mock.tasks.filter((t) => t.projectId === projectId).map((t) => [t.id, t.title]),
      );
      return mock.timeEntries
        .filter((te) => taskMap.has(te.taskId))
        .map((te) => ({
          ...te,
          taskTitle: taskMap.get(te.taskId) ?? "",
        }));
    }
    return invoke<ProjectTimeEntry[]>("list_project_time_entries", { projectId });
  },

  async deleteTimeEntry(entryId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.timeEntries = mock.timeEntries.filter((te) => te.id !== entryId);
      return;
    }
    return invoke<void>("delete_time_entry", { entryId });
  },

  async listSavedViews(projectId: string): Promise<SavedView[]> {
    if (!isTauriRuntime()) return mock.savedViews.filter((v) => v.projectId === projectId);
    return invoke<SavedView[]>("list_saved_views", { projectId });
  },

  async createSavedView(request: CreateSavedViewRequest): Promise<SavedView> {
    if (!isTauriRuntime()) {
      const view: SavedView = {
        id: nextMockId(),
        projectId: request.projectId,
        userId: mock.currentUser?.id ?? nextMockId(),
        name: request.name.trim(),
        viewType: request.viewType,
        filtersJson: request.filtersJson,
        isShared: request.isShared,
        createdAt: new Date().toISOString(),
      };
      mock.savedViews.unshift(view);
      return view;
    }
    return invoke<SavedView>("create_saved_view", { request });
  },

  async deleteSavedView(viewId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.savedViews = mock.savedViews.filter((v) => v.id !== viewId);
      return;
    }
    return invoke<void>("delete_saved_view", { viewId });
  },

  async globalSearch(query: string): Promise<GlobalSearchHit[]> {
    if (!isTauriRuntime()) {
      const q = query.trim().toLowerCase();
      if (!q) return [];
      const hits: GlobalSearchHit[] = [];
      for (const s of mock.spaces) {
        if (s.name.toLowerCase().includes(q)) {
          hits.push({
            entityType: "space",
            id: s.id,
            title: s.name,
            subtitle: s.description,
            spaceId: s.id,
            projectId: null,
            color: s.color,
          });
        }
      }
      for (const p of mock.projects) {
        if (p.name.toLowerCase().includes(q)) {
          hits.push({
            entityType: "project",
            id: p.id,
            title: p.name,
            subtitle: mock.spaces.find((s) => s.id === p.spaceId)?.name ?? "",
            spaceId: p.spaceId,
            projectId: p.id,
            color: p.color,
          });
        }
      }
      const tagQ = q.replace(/^#/, "");
      for (const t of mock.tasks) {
        const tagMatch = t.tags.some((tg) => tg.name.toLowerCase().includes(tagQ));
        if (
          t.title.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          tagMatch
        ) {
          const p = mock.projects.find((x) => x.id === t.projectId);
          const tagSuffix = t.tags.length > 0 ? ` · ${t.tags.map((tg) => `#${tg.name}`).join(" ")}` : "";
          hits.push({
            entityType: "task",
            id: t.id,
            title: t.title,
            subtitle: `${p?.name ?? ""}${tagSuffix}`,
            spaceId: p?.spaceId ?? nextMockId(),
            projectId: t.projectId,
            color: mock.statuses.find((st) => st.id === t.statusId)?.color ?? "#6366F1",
          });
        }
      }
      return hits;
    }
    return invoke<GlobalSearchHit[]>("global_search", { query });
  },

  // --- Dependencies (Gantt), Audit Log & Import/Export (Jalon 2) ---
  async listProjectDependencies(projectId: string): Promise<TaskDependency[]> {
    if (!isTauriRuntime()) {
      const ids = new Set(mock.tasks.filter((t) => t.projectId === projectId).map((t) => t.id));
      return mock.dependencies.filter((d) => ids.has(d.taskId));
    }
    return invoke<TaskDependency[]>("list_project_dependencies", { projectId });
  },

  async addTaskDependency(
    taskId: string,
    dependsOnTaskId: string,
    dependencyType = "finish_to_start",
  ): Promise<TaskDependency> {
    if (!isTauriRuntime()) {
      if (taskId === dependsOnTaskId) {
        throw { code: "VALIDATION_ERROR", message: "Une tâche ne peut pas dépendre d'elle-même." };
      }
      // Règle stricte 1↔1 : 1 seul prédécesseur et 1 seul successeur par tâche
      if (mock.dependencies.some((d) => d.taskId === taskId)) {
        throw {
          code: "VALIDATION_ERROR",
          message:
            "Dépendance 1↔1 uniquement : cette tâche dépend déjà d'une autre tâche. Supprimez d'abord la dépendance existante.",
        };
      }
      if (mock.dependencies.some((d) => d.dependsOnTaskId === dependsOnTaskId)) {
        throw {
          code: "VALIDATION_ERROR",
          message:
            "Dépendance 1↔1 uniquement : la tâche prédécesseur est déjà liée à une autre tâche. Supprimez d'abord la dépendance existante.",
        };
      }
      // Anti-cycle : vérifie si dependsOnTaskId dépend déjà (transitivement) de taskId
      const visited = new Set<string>();
      const stack = [dependsOnTaskId];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        if (cur === taskId) {
          throw {
            code: "VALIDATION_ERROR",
            message: "Dépendance cyclique refusée : ces tâches sont déjà reliées.",
          };
        }
        if (visited.has(cur)) continue;
        visited.add(cur);
        for (const d of mock.dependencies) {
          if (d.taskId === cur) stack.push(d.dependsOnTaskId);
        }
      }
      const dep: TaskDependency = {
        id: nextMockId(),
        taskId,
        dependsOnTaskId,
        dependencyType,
        createdAt: new Date().toISOString(),
      };
      mock.dependencies.push(dep);
      return dep;
    }
    return invoke<TaskDependency>("add_task_dependency", {
      taskId,
      dependsOnTaskId,
      dependencyType,
    });
  },

  async deleteTaskDependency(dependencyId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.dependencies = mock.dependencies.filter((d) => d.id !== dependencyId);
      return;
    }
    return invoke<void>("delete_task_dependency", { dependencyId });
  },

  async listAuditLogs(filter?: AuditLogFilter): Promise<AuditLogEntry[]> {
    if (!isTauriRuntime()) {
      const q = filter?.search?.trim().toLowerCase() ?? "";
      return mock.auditLogs.filter((l) => {
        if (filter?.entityType && l.entityType !== filter.entityType) return false;
        if (q && !l.action.toLowerCase().includes(q) && !l.entityId.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
    }
    return invoke<AuditLogEntry[]>("list_audit_logs", { filter: filter ?? null });
  },

  async exportProjectJson(projectId: string): Promise<ProjectExportBundle> {
    if (!isTauriRuntime()) {
      const details = await ipcClient.getProjectDetails(projectId);
      const tasks = await ipcClient.listProjectTasks(projectId);
      const dependencies = await ipcClient.listProjectDependencies(projectId);
      mock.auditLogs.unshift({
        id: nextMockId(),
        actorId: mock.currentUser?.id ?? null,
        actorName: mock.currentUser?.displayName ?? null,
        actorEmail: mock.currentUser?.email ?? null,
        action: "export.project_json",
        entityType: "project",
        entityId: projectId,
        beforeJson: null,
        afterJson: JSON.stringify({ tasksCount: tasks.length }),
        createdAt: new Date().toISOString(),
      });
      return {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        project: details.project,
        statuses: details.statuses,
        customFields: details.customFields,
        tasks,
        dependencies,
      };
    }
    return invoke<ProjectExportBundle>("export_project_json", { projectId });
  },

  async importProjectJson(targetSpaceId: string, bundle: ProjectExportBundle): Promise<Project> {
    if (!isTauriRuntime()) {
      const created = await ipcClient.createProject({
        spaceId: targetSpaceId,
        name: `${bundle.project.name} (Import)`,
        description: bundle.project.description,
        color: bundle.project.color,
      });
      for (const t of bundle.tasks) {
        await ipcClient.createTask({
          projectId: created.id,
          title: t.title,
          description: t.description,
          priority: t.priority,
          startDate: t.startDate,
          dueDate: t.dueDate,
          estimatedMinutes: t.estimatedMinutes,
          isMilestone: t.isMilestone,
        });
      }
      return created;
    }
    return invoke<Project>("import_project_json", { targetSpaceId, bundle });
  },

  async importTasksBatch(projectId: string, rows: ImportedTaskRow[]): Promise<TaskSummary[]> {
    if (!isTauriRuntime()) {
      const created: TaskSummary[] = [];
      for (const row of rows) {
        if (!row.title.trim()) continue;
        const st = mock.statuses.find(
          (s) =>
            s.projectId === projectId &&
            row.statusName &&
            s.name.toLowerCase() === row.statusName.trim().toLowerCase(),
        );
        const task = await ipcClient.createTask({
          projectId,
          statusId: st?.id,
          title: row.title,
          description: row.description,
          priority: row.priority,
          startDate: row.startDate,
          dueDate: row.dueDate,
          estimatedMinutes: row.estimatedMinutes,
          isMilestone: row.isMilestone,
        });
        created.push(task);
      }
      return created;
    }
    return invoke<TaskSummary[]>("import_tasks_batch", { projectId, rows });
  },

  async saveExportFile(
    fileName: string,
    bytes: Uint8Array,
    mimeType = "application/octet-stream",
  ): Promise<string> {
    if (!isTauriRuntime()) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const blob = new Blob([copy], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return fileName;
    }
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
      let s = "";
      for (let j = 0; j < slice.length; j += 1) {
        s += String.fromCharCode(slice[j]!);
      }
      chunks.push(s);
    }
    const dataBase64 = btoa(chunks.join(""));
    return invoke<string>("save_export_file", { fileName, dataBase64 });
  },

  async revealExportedFile(path: string): Promise<void> {
    if (!isTauriRuntime()) return;
    return invoke<void>("reveal_exported_file", { path });
  },

  // --- Mind Map hierarchy, Chat & Notifications (Jalon 3) ---
  async listProjectAllTasks(projectId: string): Promise<TaskSummary[]> {
    if (!isTauriRuntime()) {
      return mock.tasks
        .filter((t) => t.projectId === projectId)
        .sort((a, b) => a.position - b.position);
    }
    return invoke<TaskSummary[]>("list_project_all_tasks", { projectId });
  },

  async reparentTask(taskId: string, newParentId: string | null): Promise<TaskSummary> {
    if (!isTauriRuntime()) {
      const idx = mock.tasks.findIndex((t) => t.id === taskId);
      if (idx < 0) throw { code: "NOT_FOUND", message: "Tâche introuvable." };
      const updated = { ...mock.tasks[idx]!, parentTaskId: newParentId };
      mock.tasks[idx] = updated;
      return updated;
    }
    return invoke<TaskSummary>("reparent_task", { taskId, newParentId });
  },

  async listChatChannels(spaceId: string, projectId?: string | null): Promise<ChatChannel[]> {
    if (!isTauriRuntime()) {
      const pid = projectId ?? null;
      let list = mock.channels.filter((c) => c.spaceId === spaceId && c.projectId === pid);
      if (list.length === 0) {
        const general: ChatChannel = {
          id: nextMockId(),
          spaceId,
          projectId: pid,
          name: "général",
          description: "Canal principal d'équipe",
          createdBy: mock.currentUser?.id ?? nextMockId(),
          createdAt: new Date().toISOString(),
          messageCount: 0,
        };
        mock.channels.push(general);
        list = [general];
      }
      return list;
    }
    return invoke<ChatChannel[]>("list_chat_channels", { spaceId, projectId: projectId ?? null });
  },

  async createChatChannel(request: CreateChannelRequest): Promise<ChatChannel> {
    if (!isTauriRuntime()) {
      const ch: ChatChannel = {
        id: nextMockId(),
        spaceId: request.spaceId,
        projectId: request.projectId ?? null,
        name: request.name.trim().replace(/^#/, ""),
        description: request.description ?? "",
        createdBy: mock.currentUser?.id ?? nextMockId(),
        createdAt: new Date().toISOString(),
        messageCount: 0,
      };
      mock.channels.push(ch);
      return ch;
    }
    return invoke<ChatChannel>("create_chat_channel", { request });
  },

  async deleteChatChannel(channelId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.channels = mock.channels.filter((c) => c.id !== channelId);
      mock.messages = mock.messages.filter((m) => m.msg.channelId !== channelId);
      return;
    }
    return invoke<void>("delete_chat_channel", { channelId });
  },

  async listChatMessages(channelId: string, search?: string): Promise<ChatMessage[]> {
    if (!isTauriRuntime()) {
      const q = search?.trim().toLowerCase() ?? "";
      return mock.messages
        .filter(
          (m) =>
            m.msg.channelId === channelId &&
            (!q ||
              m.msg.bodyMd.toLowerCase().includes(q) ||
              m.msg.authorName.toLowerCase().includes(q)),
        )
        .map((m) => m.msg);
    }
    return invoke<ChatMessage[]>("list_chat_messages", {
      channelId,
      search: search?.trim() ? search.trim() : null,
    });
  },

  async sendChatMessage(request: SendChatMessageRequest): Promise<ChatMessage> {
    if (!isTauriRuntime()) {
      const msg: ChatMessage = {
        id: nextMockId(),
        channelId: request.channelId,
        authorId: mock.currentUser?.id ?? nextMockId(),
        authorName: mock.currentUser?.displayName ?? "Utilisateur",
        authorColor: mock.currentUser?.avatarColor ?? "#6366F1",
        parentMessageId: request.parentMessageId ?? null,
        bodyMd: request.bodyMd.trim(),
        mentions: request.bodyMd
          .split(/\s+/)
          .filter((w) => w.startsWith("@"))
          .map((w) => w.slice(1)),
        attachmentName: request.attachmentName ?? null,
        attachmentMime: request.attachmentMime ?? null,
        createdAt: new Date().toISOString(),
      };
      mock.messages.push({ msg, attachmentBase64: request.attachmentBase64 ?? undefined });
      return msg;
    }
    return invoke<ChatMessage>("send_chat_message", { request });
  },

  async readChatAttachment(messageId: string): Promise<AttachmentPayload> {
    if (!isTauriRuntime()) {
      const found = mock.messages.find((m) => m.msg.id === messageId);
      if (!found || !found.attachmentBase64) {
        throw { code: "NOT_FOUND", message: "Pièce jointe introuvable." };
      }
      return {
        fileName: found.msg.attachmentName ?? "fichier",
        mimeType: found.msg.attachmentMime ?? "application/octet-stream",
        dataBase64: found.attachmentBase64,
      };
    }
    return invoke<AttachmentPayload>("read_chat_attachment", { messageId });
  },

  async deleteChatMessage(messageId: string): Promise<void> {
    if (!isTauriRuntime()) {
      mock.messages = mock.messages.filter((m) => m.msg.id !== messageId);
      return;
    }
    return invoke<void>("delete_chat_message", { messageId });
  },

  async listNotifications(): Promise<NotificationItem[]> {
    if (!isTauriRuntime()) {
      return mock.notifications.filter((n) => n.userId === mock.currentUser?.id);
    }
    return invoke<NotificationItem[]>("list_notifications");
  },

  async markNotificationRead(notificationId: string): Promise<void> {
    if (!isTauriRuntime()) {
      const item = mock.notifications.find((n) => n.id === notificationId);
      if (item) item.isRead = true;
      return;
    }
    return invoke<void>("mark_notification_read", { notificationId });
  },

  async markAllNotificationsRead(): Promise<void> {
    if (!isTauriRuntime()) {
      mock.notifications.forEach((n) => {
        if (n.userId === mock.currentUser?.id) n.isRead = true;
      });
      return;
    }
    return invoke<void>("mark_all_notifications_read");
  },

  async getNotificationPreferences(): Promise<NotificationPreferences> {
    if (!isTauriRuntime()) {
      return (
        mock.notifPrefs ?? {
          userId: mock.currentUser?.id ?? nextMockId(),
          inAppEnabled: true,
          windowsNativeEnabled: true,
          dueReminderHours: 24,
          mentionsEnabled: true,
          chatEnabled: true,
        }
      );
    }
    return invoke<NotificationPreferences>("get_notification_preferences");
  },

  async updateNotificationPreferences(
    request: UpdateNotificationPrefsRequest,
  ): Promise<NotificationPreferences> {
    if (!isTauriRuntime()) {
      mock.notifPrefs = {
        userId: mock.currentUser?.id ?? nextMockId(),
        ...request,
      };
      return mock.notifPrefs;
    }
    return invoke<NotificationPreferences>("update_notification_preferences", { request });
  },

  async checkDueReminders(): Promise<NotificationItem[]> {
    if (!isTauriRuntime()) return [];
    return invoke<NotificationItem[]>("check_due_reminders");
  },

  // --- Assistant IA intégré (v2.1 — BYOK) ---

  async getAiConfig(): Promise<AiConfigPublic> {
    if (!isTauriRuntime()) {
      return { ...mock.aiConfig, hasAiApiKey: Boolean(mock.aiSecretKey) };
    }
    return invoke<AiConfigPublic>("get_ai_config");
  },

  async saveAiConfig(request: SaveAiConfigRequest): Promise<AiConfigPublic> {
    if (!isTauriRuntime()) {
      if (request.apiKey && request.apiKey.trim()) {
        mock.aiSecretKey = request.apiKey.trim();
      }
      mock.aiConfig = {
        provider: request.provider,
        model: request.model.trim() || "gemini-2.5-flash",
        localBaseUrl: request.localBaseUrl?.trim() || "http://localhost:11434/v1",
        hasAiApiKey: Boolean(mock.aiSecretKey),
      };
      return { ...mock.aiConfig };
    }
    return invoke<AiConfigPublic>("save_ai_config", { request });
  },

  async deleteAiApiKey(): Promise<AiConfigPublic> {
    if (!isTauriRuntime()) {
      mock.aiSecretKey = null;
      mock.aiConfig = { ...mock.aiConfig, hasAiApiKey: false };
      return { ...mock.aiConfig };
    }
    return invoke<AiConfigPublic>("delete_ai_api_key");
  },

  async testAiConnection(): Promise<AiConnectionTestResult> {
    if (!isTauriRuntime()) {
      const needsKey = mock.aiConfig.provider !== "local_open_ai_compatible";
      if (needsKey && !mock.aiSecretKey) {
        throw {
          code: "VALIDATION_ERROR",
          message: "Aucune clé API enregistrée dans Windows Credential Manager.",
        };
      }
      return {
        ok: true,
        provider: mock.aiConfig.provider as AiProvider,
        model: mock.aiConfig.model,
        latencyMs: 42,
        message: `Connexion réussie (${mock.aiConfig.model}, 42 ms).`,
      };
    }
    return invoke<AiConnectionTestResult>("test_ai_connection");
  },

  async generateAiActionPlan(request: GenerateAiPlanRequest): Promise<AiActionPlan> {
    if (!isTauriRuntime()) {
      const needsKey = mock.aiConfig.provider !== "local_open_ai_compatible";
      if (needsKey && !mock.aiSecretKey) {
        throw {
          code: "VALIDATION_ERROR",
          message:
            "Clé API IA manquante. Configurez-la dans Paramètres → Assistant IA.",
        };
      }
      const today = new Date();
      const isoPlus = (days: number) => {
        const d = new Date(today.getTime() + days * 86_400_000);
        return d.toISOString().slice(0, 10);
      };
      const defaultAssignee = mock.currentUser?.id ? [mock.currentUser.id] : [];

      if (request.previousPlan && request.refinementInstruction?.trim()) {
        const refined = request.refinementInstruction.trim();
        const extraTask: AiProposedAction = {
          type: "CreateTask",
          tempId: `task_refined_${mockSeq++}`,
          order: request.previousPlan.actions.length,
          projectRef:
            request.targetProjectId ??
            request.previousPlan.actions.find((a) => a.type === "CreateProject")?.tempId ??
            "proj_ai_1",
          title: `Ajustement : ${refined.slice(0, 48)}`,
          description: refined,
          status: "À faire",
          priority: "High",
          assigneeIds: defaultAssignee,
          startDate: isoPlus(10),
          dueDate: isoPlus(14),
          estimatedHours: 3,
          dependencies: [],
        };
        return {
          summary: `${request.previousPlan.summary} (+ affinement : ${refined})`,
          actions: [...request.previousPlan.actions, extraTask],
        };
      }

      const targetRef = request.targetProjectId ?? "proj_ai_1";
      const cleanPrompt = request.prompt.trim();
      const shortTitle = cleanPrompt.length > 42 ? `${cleanPrompt.slice(0, 42)}…` : cleanPrompt;
      const actions: AiProposedAction[] = [];

      if (!request.targetProjectId) {
        actions.push({
          type: "CreateProject",
          tempId: "proj_ai_1",
          order: 0,
          name: `Projet IA — ${shortTitle || "Plan structuré"}`,
          description: cleanPrompt,
          color: "#6366F1",
          startDate: isoPlus(0),
          endDate: isoPlus(28),
        });
      }

      actions.push(
        {
          type: "CreateMilestone",
          tempId: "ms_ai_1",
          order: actions.length,
          projectRef: targetRef,
          title: "Jalon 1 — Validation Cadrage",
          dueDate: isoPlus(7),
          description: "Revue des spécifications et validation architecture",
        },
        {
          type: "CreateTask",
          tempId: "task_ai_1",
          order: actions.length + 1,
          projectRef: targetRef,
          title: "Cadrage & spécifications fonctionnelles",
          description: "Recueillir les besoins clés et formaliser le périmètre.",
          status: "À faire",
          priority: "High",
          assigneeIds: defaultAssignee,
          startDate: isoPlus(0),
          dueDate: isoPlus(5),
          estimatedHours: 6,
          dependencies: [],
          milestoneRef: "ms_ai_1",
        },
        {
          type: "CreateSubtask",
          tempId: "sub_ai_1",
          order: actions.length + 2,
          parentTaskRef: "task_ai_1",
          title: "Atelier parties prenantes",
          assigneeId: defaultAssignee[0] ?? null,
          estimatedHours: 2,
          dueDate: isoPlus(3),
        },
        {
          type: "CreateSubtask",
          tempId: "sub_ai_2",
          order: actions.length + 3,
          parentTaskRef: "task_ai_1",
          title: "Rédaction note de cadrage",
          assigneeId: defaultAssignee[0] ?? null,
          estimatedHours: 4,
          dueDate: isoPlus(5),
        },
        {
          type: "CreateTask",
          tempId: "task_ai_2",
          order: actions.length + 4,
          projectRef: targetRef,
          title: "Réalisation & tests d'intégration",
          description: "Implémentation incrémentale et recette qualité.",
          status: "À faire",
          priority: "Medium",
          assigneeIds: defaultAssignee,
          startDate: isoPlus(8),
          dueDate: isoPlus(18),
          estimatedHours: 12,
          dependencies: ["task_ai_1"],
          milestoneRef: "ms_ai_1",
        },
      );

      return {
        summary: `Plan proposé pour « ${shortTitle} » (${actions.length} éléments).`,
        actions,
      };
    }
    return invoke<AiActionPlan>("generate_ai_action_plan", { request });
  },

  async executeAiActionPlan(spaceId: string, plan: AiActionPlan): Promise<AiExecutionReport> {
    if (!isTauriRuntime()) {
      const mapPriority = (p: AiPriority | undefined): TaskSummary["priority"] => {
        if (p === "Critical") return "urgent";
        if (p === "High") return "high";
        if (p === "Low") return "low";
        return "normal";
      };

      const sorted = [...plan.actions].sort((a, b) => a.order - b.order);
      const projMap = new Map<string, string>();
      const taskMap = new Map<string, string>();
      const touched = new Set<string>();
      const report: AiExecutionReport = {
        projectsCreated: 0,
        milestonesCreated: 0,
        tasksCreated: 0,
        subtasksCreated: 0,
        tasksUpdated: 0,
        dependenciesCreated: 0,
        createdProjectIds: [],
        touchedProjectIds: [],
      };

      for (const action of sorted) {
        if (action.type === "CreateProject") {
          const created = await ipcClient.createProject({
            spaceId,
            name: action.name,
            description: action.description,
            color: action.color,
            startDate: action.startDate ?? null,
            dueDate: action.endDate ?? null,
          });
          projMap.set(action.tempId, created.id);
          report.projectsCreated += 1;
          report.createdProjectIds.push(created.id);
          touched.add(created.id);
        }
      }

      const pendingDeps: [string, string][] = [];

      for (const action of sorted) {
        if (action.type === "CreateMilestone") {
          const pid = projMap.get(action.projectRef) ?? action.projectRef;
          const created = await ipcClient.createTask({
            projectId: pid,
            title: action.title,
            description: action.description ?? "",
            priority: "high",
            startDate: action.dueDate ?? null,
            dueDate: action.dueDate ?? null,
            isMilestone: true,
          });
          created.position = action.order;
          taskMap.set(action.tempId, created.id);
          touched.add(pid);
          report.milestonesCreated += 1;
        } else if (action.type === "CreateTask") {
          const pid = projMap.get(action.projectRef) ?? action.projectRef;
          const statusMatch = mock.statuses.find(
            (s) =>
              s.projectId === pid &&
              s.name.toLowerCase() === (action.status ?? "").trim().toLowerCase(),
          );
          const created = await ipcClient.createTask({
            projectId: pid,
            statusId: statusMatch?.id,
            title: action.title,
            description: action.description ?? "",
            priority: mapPriority(action.priority),
            assigneeId: action.assigneeIds[0] ?? null,
            startDate: action.startDate ?? null,
            dueDate: action.dueDate ?? null,
            estimatedMinutes:
              action.estimatedHours && action.estimatedHours > 0
                ? Math.round(action.estimatedHours * 60)
                : null,
          });
          created.position = action.order;
          taskMap.set(action.tempId, created.id);
          touched.add(pid);
          report.tasksCreated += 1;
          for (const dep of action.dependencies ?? []) {
            pendingDeps.push([created.id, dep]);
          }
        }
      }

      for (const action of sorted) {
        if (action.type === "CreateSubtask") {
          const parentId = taskMap.get(action.parentTaskRef) ?? action.parentTaskRef;
          const parent = mock.tasks.find((t) => t.id === parentId);
          if (!parent) continue;
          const created = await ipcClient.createTask({
            projectId: parent.projectId,
            parentTaskId: parent.id,
            statusId: parent.statusId,
            title: action.title,
            assigneeId: action.assigneeId ?? parent.assigneeId ?? null,
            dueDate: action.dueDate ?? parent.dueDate ?? null,
            estimatedMinutes:
              action.estimatedHours && action.estimatedHours > 0
                ? Math.round(action.estimatedHours * 60)
                : null,
          });
          created.position = action.order;
          taskMap.set(action.tempId, created.id);
          touched.add(parent.projectId);
          report.subtasksCreated += 1;
        } else if (action.type === "UpdateTask") {
          const tid = taskMap.get(action.taskId) ?? action.taskId;
          const existing = mock.tasks.find((t) => t.id === tid);
          if (!existing) continue;
          const statusMatch = action.changes.status
            ? mock.statuses.find(
                (s) =>
                  s.projectId === existing.projectId &&
                  s.name.toLowerCase() === action.changes.status!.trim().toLowerCase(),
              )
            : undefined;
          await ipcClient.updateTask({
            taskId: existing.id,
            statusId: statusMatch?.id ?? existing.statusId,
            title: action.changes.title ?? existing.title,
            description: action.changes.description ?? existing.description,
            priority: action.changes.priority
              ? mapPriority(action.changes.priority)
              : existing.priority,
            assigneeId:
              action.changes.assigneeId !== undefined
                ? action.changes.assigneeId
                : existing.assigneeId,
            startDate:
              action.changes.startDate !== undefined
                ? action.changes.startDate
                : existing.startDate,
            dueDate:
              action.changes.dueDate !== undefined ? action.changes.dueDate : existing.dueDate,
            estimatedMinutes:
              action.changes.estimatedHours !== undefined && action.changes.estimatedHours !== null
                ? Math.round(action.changes.estimatedHours * 60)
                : existing.estimatedMinutes,
            position: existing.position,
            isMilestone: existing.isMilestone,
          });
          touched.add(existing.projectId);
          report.tasksUpdated += 1;
        }
      }

      for (const [succId, predRef] of pendingDeps) {
        const predId = taskMap.get(predRef) ?? predRef;
        try {
          await ipcClient.addTaskDependency(succId, predId);
          report.dependenciesCreated += 1;
        } catch {
          // Ignore les doublons ou conflits 1↔1
        }
      }

      report.touchedProjectIds = Array.from(touched);
      return report;
    }
    return invoke<AiExecutionReport>("execute_ai_action_plan", { spaceId, plan });
  },
};
