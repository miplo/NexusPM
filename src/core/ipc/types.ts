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
  firstName: string;
  lastName: string;
  phone: string;
  organization: string;
  jobTitle: string;
  department: string;
  notes: string;
  globalRole: GlobalRole;
  isActive: boolean;
  avatarColor: string;
  locale: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export type MigrationConflictMode = "skip_existing" | "overwrite" | "copy";

export interface VaultBackupReport {
  backedUp: boolean;
  backupPath: string | null;
  sizeBytes: number;
}

export interface LocalToPostgresMigrationReport {
  targetLabel: string;
  conflictMode: MigrationConflictMode;
  spacesMigrated: number;
  foldersMigrated: number;
  projectsMigrated: number;
  overwrittenProjects: number;
  copiedProjects: number;
  tasksMigrated: number;
  skippedExistingProjects: number;
  attachmentsMigrated: number;
  attachmentsVerified: number;
  attachmentsTotalBytes: number;
  chatChannelsMigrated: number;
  chatMessagesMigrated: number;
  integrityWarnings: string[];
  migratedAt: string;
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
  endDate: string | null;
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
  firstName?: string;
  lastName?: string;
  phone?: string;
  organization?: string;
  jobTitle?: string;
  department?: string;
  notes?: string;
  password: string;
  globalRole: GlobalRole;
  avatarColor?: string;
  locale?: string;
}

export interface AdminUpdateUserRequest {
  userId: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  organization?: string;
  jobTitle?: string;
  department?: string;
  notes?: string;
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

export interface UpdateFolderRequest {
  folderId: string;
  name: string;
  color: string;
  position: number;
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
  endDate?: string | null;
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
  endDate: string | null;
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

export type TaskPriority = "urgent" | "high" | "normal" | "low";

export interface Tag {
  id: string;
  spaceId: string;
  name: string;
  color: string;
}

export interface ChecklistItem {
  id: string;
  taskId: string;
  title: string;
  isDone: boolean;
  position: number;
  createdAt: string;
}

export interface Comment {
  id: string;
  taskId: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  bodyMd: string;
  mentions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Attachment {
  id: string;
  taskId: string;
  uploaderId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AttachmentPayload {
  fileName: string;
  mimeType: string;
  dataBase64: string;
}

export interface TimeEntry {
  id: string;
  taskId: string;
  userId: string;
  userName: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  note: string;
  createdAt: string;
}

export interface ProjectTimeEntry {
  id: string;
  taskId: string;
  taskTitle: string;
  userId: string;
  userName: string;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number;
  note: string;
  createdAt: string;
}

export interface TaskSummary {
  id: string;
  projectId: string;
  parentTaskId: string | null;
  statusId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  assigneeId: string | null;
  startDate: string | null;
  dueDate: string | null;
  estimatedMinutes: number | null;
  position: number;
  isMilestone: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  subtaskCount: number;
  checklistTotal: number;
  checklistDone: number;
  commentCount: number;
  attachmentCount: number;
  trackedSeconds: number;
  activeTimerStartedAt: string | null;
  tags: Tag[];
  customFieldValues: Record<string, unknown>;
}

export interface TaskDetail {
  task: TaskSummary;
  subtasks: TaskSummary[];
  checklist: ChecklistItem[];
  comments: Comment[];
  attachments: Attachment[];
  timeEntries: TimeEntry[];
}

export interface SavedView {
  id: string;
  projectId: string;
  userId: string;
  name: string;
  viewType: string;
  filtersJson: string;
  isShared: boolean;
  createdAt: string;
}

export interface GlobalSearchHit {
  entityType: "space" | "project" | "task";
  id: string;
  title: string;
  subtitle: string;
  spaceId: string;
  projectId: string | null;
  color: string | null;
}

export interface CreateTaskRequest {
  projectId: string;
  parentTaskId?: string | null;
  statusId?: string | null;
  title: string;
  description?: string;
  priority?: TaskPriority;
  assigneeId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  estimatedMinutes?: number | null;
  isMilestone?: boolean;
}

export interface UpdateTaskRequest {
  taskId: string;
  statusId: string;
  title: string;
  description: string;
  priority: TaskPriority;
  assigneeId: string | null;
  startDate: string | null;
  dueDate: string | null;
  estimatedMinutes: number | null;
  position: number;
  isMilestone: boolean;
}

export interface MoveTaskRequest {
  taskId: string;
  statusId: string;
  position: number;
}

export interface AddAttachmentRequest {
  taskId: string;
  fileName: string;
  mimeType: string;
  dataBase64: string;
}

export interface CreateSavedViewRequest {
  projectId: string;
  name: string;
  viewType: string;
  filtersJson: string;
  isShared: boolean;
}

export interface TaskDependency {
  id: string;
  taskId: string;
  dependsOnTaskId: string;
  dependencyType: "finish_to_start" | "blocks" | string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeJson: string | null;
  afterJson: string | null;
  createdAt: string;
}

export interface AuditLogFilter {
  entityType?: string;
  actionPrefix?: string;
  search?: string;
  limit?: number;
}

export interface ProjectExportBundle {
  schemaVersion: number;
  exportedAt: string;
  project: Project;
  statuses: ProjectStatus[];
  customFields: CustomField[];
  tasks: TaskSummary[];
  dependencies: TaskDependency[];
}

export interface ImportedTaskRow {
  title: string;
  description?: string;
  statusName?: string;
  priority?: TaskPriority;
  startDate?: string;
  dueDate?: string;
  estimatedMinutes?: number;
  isMilestone?: boolean;
}

export interface ChatChannel {
  id: string;
  spaceId: string;
  projectId: string | null;
  name: string;
  description: string;
  createdBy: string;
  createdAt: string;
  messageCount: number;
}

export interface ChatMessage {
  id: string;
  channelId: string;
  authorId: string;
  authorName: string;
  authorColor: string;
  parentMessageId: string | null;
  bodyMd: string;
  mentions: string[];
  attachmentName: string | null;
  attachmentMime: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  kind: "mention" | "chat" | "due_reminder" | "task_assigned" | "system" | string;
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  userId: string;
  inAppEnabled: boolean;
  windowsNativeEnabled: boolean;
  dueReminderHours: number;
  mentionsEnabled: boolean;
  chatEnabled: boolean;
}

export interface CreateChannelRequest {
  spaceId: string;
  projectId?: string | null;
  name: string;
  description?: string;
}

export interface SendChatMessageRequest {
  channelId: string;
  parentMessageId?: string | null;
  bodyMd: string;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentBase64?: string | null;
}

export interface UpdateNotificationPrefsRequest {
  inAppEnabled: boolean;
  windowsNativeEnabled: boolean;
  dueReminderHours: number;
  mentionsEnabled: boolean;
  chatEnabled: boolean;
}

export type PgSslMode = "require" | "prefer" | "disable";

export interface PgConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  sslMode: PgSslMode;
  createdAt: string;
}

export interface SavePgProfileRequest {
  id?: string | null;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  password?: string | null;
  sslMode: PgSslMode;
}

export interface TestPgConnectionRequest {
  profileId?: string | null;
  host?: string | null;
  port?: number | null;
  database?: string | null;
  username?: string | null;
  password?: string | null;
  sslMode?: PgSslMode | null;
}

export interface PgConnectionTestResult {
  ok: boolean;
  serverVersion: string;
  latencyMs: number;
  tlsUsed: boolean;
}

export interface RealtimeEventPayload {
  kind: "task" | "comment" | "chat" | "notification" | "workspace" | string;
  action?: string | null;
  spaceId?: string | null;
  projectId?: string | null;
  taskId?: string | null;
  channelId?: string | null;
  userId?: string | null;
}

// --- Assistant IA intégré (v2.1 — BYOK) ---

export type AiProvider =
  | "google_gemini"
  | "open_ai"
  | "anthropic_claude"
  | "local_open_ai_compatible";

export interface AiConfigPublic {
  provider: AiProvider;
  model: string;
  localBaseUrl: string;
  hasAiApiKey: boolean;
}

export interface SaveAiConfigRequest {
  provider: AiProvider;
  model: string;
  localBaseUrl?: string;
  apiKey?: string | null;
}

export interface AiConnectionTestResult {
  ok: boolean;
  provider: AiProvider;
  model: string;
  latencyMs: number;
  message: string;
}

export type AiPriority = "Low" | "Medium" | "High" | "Critical";

export interface AiTaskChanges {
  title?: string;
  description?: string;
  status?: string;
  priority?: AiPriority;
  assigneeId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  estimatedHours?: number | null;
}

export type AiProposedAction =
  | {
      type: "CreateProject";
      tempId: string;
      order: number;
      name: string;
      description: string;
      color: string;
      startDate?: string | null;
      endDate?: string | null;
    }
  | {
      type: "CreateMilestone";
      tempId: string;
      order: number;
      projectRef: string;
      title: string;
      dueDate?: string | null;
      description?: string | null;
    }
  | {
      type: "CreateTask";
      tempId: string;
      order: number;
      projectRef: string;
      title: string;
      description?: string | null;
      status: string;
      priority: AiPriority;
      assigneeIds: string[];
      startDate?: string | null;
      dueDate?: string | null;
      estimatedHours?: number | null;
      dependencies: string[];
      milestoneRef?: string | null;
    }
  | {
      type: "CreateSubtask";
      tempId: string;
      order: number;
      parentTaskRef: string;
      title: string;
      assigneeId?: string | null;
      estimatedHours?: number | null;
      dueDate?: string | null;
    }
  | {
      type: "UpdateTask";
      tempId: string;
      order: number;
      taskId: string;
      changes: AiTaskChanges;
    };

export interface AiActionPlan {
  summary: string;
  actions: AiProposedAction[];
}

export interface GenerateAiPlanRequest {
  spaceId: string;
  targetProjectId?: string | null;
  prompt: string;
  locale?: string;
  previousPlan?: AiActionPlan | null;
  refinementInstruction?: string | null;
}

export interface AiExecutionReport {
  projectsCreated: number;
  milestonesCreated: number;
  tasksCreated: number;
  subtasksCreated: number;
  tasksUpdated: number;
  dependenciesCreated: number;
  createdProjectIds: string[];
  touchedProjectIds: string[];
}
