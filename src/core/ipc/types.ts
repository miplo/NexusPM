export type StorageMode = "local_offline" | "online_postgres";
export type GlobalRole = "ADMIN" | "MEMBER";
export type ScopeRole = "ADMIN" | "CONTRIBUTOR" | "READER";
export type StatusCategory = "todo" | "in_progress" | "done";
export type CustomFieldType =
  | "text"
  | "number"
  | "date"
  | "select"
  | "checkbox"
  | "user"
  | "url"
  | "currency";

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  arch: string;
  supportedModes: StorageMode[];
  defaultLocale: string;
}

export interface HealthStatus {
  status: string;
  timestamp: string;
  backend: string;
}

export interface UserProfile {
  id: string;
  email: string;
  displayName: string;
  globalRole: GlobalRole;
  isActive: boolean;
  avatarColor: string;
  locale: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface SessionStatus {
  connected: boolean;
  mode: StorageMode | null;
  storageLabel: string | null;
  needsInitialSetup: boolean;
  currentUser: UserProfile | null;
  defaultVaultPath: string;
  localVaultExists: boolean;
}

export interface Space {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  effectiveRole: ScopeRole;
}

export interface SpaceMember {
  spaceId: string;
  userId: string;
  email: string;
  displayName: string;
  avatarColor: string;
  globalRole: GlobalRole;
  role: ScopeRole;
  createdAt: string;
}

export interface Folder {
  id: string;
  spaceId: string;
  name: string;
  color: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface Project {
  id: string;
  spaceId: string;
  folderId: string | null;
  name: string;
  description: string;
  color: string;
  icon: string;
  isTemplate: boolean;
  startDate: string | null;
  dueDate: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  effectiveRole: ScopeRole;
}

export interface ProjectMember {
  projectId: string;
  userId: string;
  email: string;
  displayName: string;
  avatarColor: string;
  globalRole: GlobalRole;
  role: ScopeRole;
  createdAt: string;
}

export interface ProjectStatus {
  id: string;
  projectId: string;
  name: string;
  color: string;
  category: StatusCategory;
  position: number;
  isDefault: boolean;
}

export interface CustomField {
  id: string;
  projectId: string;
  name: string;
  fieldType: CustomFieldType;
  options: string[];
  position: number;
  isRequired: boolean;
  createdAt: string;
}

export interface SpaceTreeNode {
  space: Space;
  folders: Folder[];
  projects: Project[];
}

export interface ProjectDetails {
  project: Project;
  statuses: ProjectStatus[];
  customFields: CustomField[];
  members: ProjectMember[];
}

export interface SetupFirstAdminRequest {
  email: string;
  displayName: string;
  password: string;
  confirmPassword: string;
  locale?: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AdminCreateUserRequest {
  email: string;
  displayName: string;
  password: string;
  globalRole: GlobalRole;
  avatarColor?: string;
  locale?: string;
}

export interface AdminUpdateUserRequest {
  userId: string;
  displayName: string;
  globalRole: GlobalRole;
  isActive: boolean;
  avatarColor: string;
  locale: string;
}

export interface AdminResetPasswordRequest {
  userId: string;
  newPassword: string;
}

export interface CreateSpaceRequest {
  name: string;
  description?: string;
  color?: string;
  icon?: string;
}

export interface UpdateSpaceRequest {
  spaceId: string;
  name: string;
  description: string;
  color: string;
  icon: string;
}

export interface CreateFolderRequest {
  spaceId: string;
  name: string;
  color?: string;
}

export interface CreateProjectRequest {
  spaceId: string;
  folderId?: string | null;
  name: string;
  description?: string;
  color?: string;
  icon?: string;
  isTemplate?: boolean;
  startDate?: string | null;
  dueDate?: string | null;
}

export interface UpdateProjectRequest {
  projectId: string;
  folderId: string | null;
  name: string;
  description: string;
  color: string;
  icon: string;
  isTemplate: boolean;
  startDate: string | null;
  dueDate: string | null;
}

export interface CloneTemplateRequest {
  templateId: string;
  targetSpaceId: string;
  targetFolderId?: string | null;
  newName: string;
  newStartDate?: string | null;
}

export interface CreateStatusRequest {
  projectId: string;
  name: string;
  color: string;
  category: StatusCategory;
}

export interface UpdateStatusRequest {
  statusId: string;
  name: string;
  color: string;
  category: StatusCategory;
  position: number;
}

export interface CreateCustomFieldRequest {
  projectId: string;
  name: string;
  fieldType: CustomFieldType;
  options?: string[];
  isRequired?: boolean;
}

export interface UpdateCustomFieldRequest {
  fieldId: string;
  name: string;
  options: string[];
  isRequired: boolean;
  position: number;
}
