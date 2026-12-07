import { invoke } from "@tauri-apps/api/core";
import type {
  AdminCreateUserRequest,
  AdminResetPasswordRequest,
  AdminUpdateUserRequest,
  AppInfo,
  CloneTemplateRequest,
  CreateCustomFieldRequest,
  CreateFolderRequest,
  CreateProjectRequest,
  CreateSpaceRequest,
  CreateStatusRequest,
  CustomField,
  Folder,
  HealthStatus,
  LoginRequest,
  Project,
  ProjectDetails,
  ProjectMember,
  ProjectStatus,
  ScopeRole,
  SessionStatus,
  SetupFirstAdminRequest,
  Space,
  SpaceMember,
  SpaceTreeNode,
  UpdateCustomFieldRequest,
  UpdateProjectRequest,
  UpdateSpaceRequest,
  UpdateStatusRequest,
  UserProfile,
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
  vaultPath: string;
  users: { profile: UserProfile; password: string }[];
  currentUser: UserProfile | null;
  spaces: Space[];
  spaceMembers: SpaceMember[];
  folders: Folder[];
  projects: Project[];
  projectMembers: ProjectMember[];
  statuses: ProjectStatus[];
  customFields: CustomField[];
}

const mock: MockStore = {
  connected: false,
  vaultPath: "C:\\Users\\Demo\\AppData\\Local\\miplo\\NexusPM\\data\\nexuspm.nxdb",
  users: [],
  currentUser: null,
  spaces: [],
  spaceMembers: [],
  folders: [],
  projects: [],
  projectMembers: [],
  statuses: [],
  customFields: [],
};

export function resetBrowserMockSession(): void {
  mockSeq = 1;
  mock.connected = false;
  mock.users = [];
  mock.currentUser = null;
  mock.spaces = [];
  mock.spaceMembers = [];
  mock.folders = [];
  mock.projects = [];
  mock.projectMembers = [];
  mock.statuses = [];
  mock.customFields = [];
}

function buildMockSession(): SessionStatus {
  return {
    connected: mock.connected,
    mode: mock.connected ? "local_offline" : null,
    storageLabel: mock.connected ? mock.vaultPath : null,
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
        version: "0.1.0",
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
      if (customPath?.trim()) mock.vaultPath = customPath.trim();
      mock.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("connect_local_mode", {
      customPath: customPath?.trim() ? customPath.trim() : null,
    });
  },

  async disconnectWorkspace(): Promise<SessionStatus> {
    if (!isTauriRuntime()) {
      mock.connected = false;
      mock.currentUser = null;
      return buildMockSession();
    }
    return invoke<SessionStatus>("disconnect_workspace");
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
      const profile: UserProfile = {
        id: nextMockId(),
        email: request.email.trim().toLowerCase(),
        displayName: request.displayName.trim(),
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
      item.profile = {
        ...item.profile,
        displayName: request.displayName,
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
      const existing = mock.spaces[idx]!;
      const updated = { ...existing, ...request, updatedAt: new Date().toISOString() };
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
      const updated = { ...mock.projects[idx]!, ...request, updatedAt: new Date().toISOString() };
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
};
