// contracts/types.ts — 接口契约 v1.0（冻结）
// 规则：只增不改；改类型必须走变更申请并升版本。

export type UUID = string;
export type ISODate = string; // YYYY-MM-DD（本地日期）
export type ISOTime = string; // HH:mm
export type ISODateTime = string; // YYYY-MM-DDTHH:mm:ss

export type TaskForm = 'deadline' | 'time-block' | 'long-term';
export type TaskStatus = 'not-started' | 'in-progress' | 'done';
export type Priority = 'low' | 'medium' | 'high';
export type InvestmentAttr = 'investment' | 'consumption' | 'exploration';
export type Direction = 'baoyan' | 'kaoyan' | 'employment' | 'abroad' | 'exploration' | 'personal';
export type DurationSource = 'manual' | 'ai' | 'median-estimate';
export type CarryoverState = 'normal' | 'carried' | 'dropped' | 'archived';
export type SemesterStatus = 'active' | 'archived';
export type CourseStatus = 'not-taken' | 'taking' | 'taken';
export type OddEven = 'all' | 'odd' | 'even';
export type RelationType = 'course' | 'group' | 'application' | 'experience' | 'material' | 'goal' | 'milestone';
export type IngestSource = 'image' | 'text' | 'pdf' | 'voice';

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
  dueDate?: ISODate;
}

export interface Task {
  id: string;
  title: string;
  form: TaskForm;
  startDate?: ISODate;
  endDate?: ISODate;
  dueDate?: ISODate;
  planMinutes?: number;
  durationSource?: DurationSource;
  typeId: string;
  direction?: Direction;
  investment?: InvestmentAttr;
  weight: number;
  skillTags: string[];
  settled: boolean;
  semesterId?: string;
  crossSemester: boolean;
  sourceSemesterId?: string;
  originalDueDate?: ISODate;
  carryover: CarryoverState;
  carryoverTargetSemesterId?: string;
  carryoverReason?: string;
  status: TaskStatus;
  priority: Priority;
  progress: number;
  subtasks: Subtask[];
  tags: string[];
  repeatRule?: string;
  seriesId?: string;
  reminderMinutes?: number;
  notes?: string;
  attachmentId?: string;
  ingestSource?: IngestSource;
  parserVersion?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt?: ISODateTime;
}

export type TaskInput = Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'status' | 'progress' | 'settled' | 'carryover'> & {
  status?: TaskStatus;
  progress?: number;
};

export type TaskPatch = Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt'>>;

export interface TaskFilter {
  keyword?: string;
  typeIds?: string[];
  statuses?: TaskStatus[];
  startDate?: ISODate;
  endDate?: ISODate;
  includeDeleted?: boolean;
}

export interface TaskType {
  id: string;
  name: string;
  color: string;
  direction?: Direction;
  investment?: InvestmentAttr;
  typeCoefficient: number;
}

export interface TaskDependency { taskId: string; dependsOnId: string; }

export interface TaskRelation {
  id: string;
  taskId: string;
  relationType: RelationType;
  relationId: string;
}

export interface Semester {
  id: string;
  name: string;
  academicYear: string;
  index: number;
  startDate: ISODate;
  endDate: ISODate;
  totalWeeks: number;
  status: SemesterStatus;
  archivedAt?: ISODateTime;
}

export interface Course {
  id: string;
  semesterId: string;
  name: string;
  teacher?: string;
  location?: string;
  weekday: number;
  startSection: number;
  endSection: number;
  oddEven: OddEven;
  color: string;
  credits?: number;
  courseStatus: CourseStatus;
  defaultDirection?: Direction;
  defaultInvestment?: InvestmentAttr;
}

export interface Goal {
  id: string;
  direction: Direction;
  title: string;
  targetDate?: ISODate;
  weight: number;
  status: 'active' | 'done' | 'dropped';
}

export interface Milestone {
  id: string;
  goalId: string;
  title: string;
  date?: ISODate;
  done: boolean;
}

export interface ExperienceCard {
  id: string;
  type: 'course-project' | 'contest' | 'research' | 'internship' | 'club' | 'volunteer' | 'other';
  title: string;
  startDate?: ISODate;
  endDate?: ISODate;
  role?: string;
  background?: string;
  work?: string;
  result?: string;
  skillTags: string[];
  attachmentId?: string;
  direction?: Direction;
  sourceTaskId?: string;
}

export interface IngestDraft {
  id: string;
  source: IngestSource;
  rawText: string;
  parserVersion: string;
  candidate: TaskInput;
  confidence: number;
  status: 'pending' | 'confirmed' | 'discarded';
  createdAt: ISODateTime;
}

export interface LocalCounter {
  date: ISODate;
  sessionId: string;
  featureId: string;
  eventType: string;
  count: number;
}

export interface AppDirs {
  dataDir: string;
  backupDir: string;
  resourceDir: string;
  tempDir: string;
}

export interface OcrResult {
  text: string;
  confidence: number;
  engine: string;
  elapsedMs: number;
}

export interface AiTaskDraft {
  title: string;
  startDate?: ISODate;
  dueDate?: ISODate;
  /** 时段型（time-block）必填：结束时间 */
  endDate?: ISODate;
  form?: TaskForm;
  typeName?: string;
  planMinutes?: number;
  confidence: number;
  rawJson?: string;
}

export type ModulePermission =
  | 'task:read'
  | 'task:write'
  | 'semester:read'
  | 'course:read'
  | 'stats:read'
  | 'settings:write';

export interface ModuleDefinition {
  id: string;
  name: string;
  icon?: string;
  order?: number;
  route?: string;
  permissions?: ModulePermission[];
  component: unknown;
}

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: '0.1';
  icon?: string;
  entry: string;
  defaultSize?: { w: number; h: number };
  configSchema?: unknown;
  permissions: ModulePermission[];
  networkAllowed?: false;
  author?: string;
}
