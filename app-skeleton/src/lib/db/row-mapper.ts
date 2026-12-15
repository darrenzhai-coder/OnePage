// 行 <-> 实体映射（A1 / hhy）
// 数据库用 snake_case + INTEGER 布尔 + JSON 文本（见 contracts/db-schema.sql），
// 实体用 contracts/types.ts 的 camelCase。所有转换集中在这里，repository 不手写字段名。

import type {
  Task,
  TaskInput,
  TaskPatch,
  TaskStatus,
  TaskForm,
  Priority,
  CarryoverState,
  Subtask,
} from '../../../../contracts/types.ts';

/** 数据库原始行（仅声明用到的列；未识别列因 SQLite 宽松类型保持 unknown） */
export interface TaskRow {
  id: string;
  title: string;
  form: string;
  start_date: string | null;
  end_date: string | null;
  due_date: string | null;
  plan_minutes: number | null;
  duration_source: string | null;
  type_id: string;
  direction: string | null;
  investment: string | null;
  weight: number;
  skill_tags: string;
  settled: number;
  semester_id: string | null;
  cross_semester: number;
  source_semester_id: string | null;
  original_due_date: string | null;
  carryover: string;
  carryover_target_semester_id: string | null;
  carryover_reason: string | null;
  status: string;
  priority: string;
  progress: number;
  subtasks_json: string;
  tags: string;
  repeat_rule: string | null;
  series_id: string | null;
  reminder_minutes: number | null;
  notes: string | null;
  attachment_id: string | null;
  ingest_source: string | null;
  parser_version: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function parseJsonArray<T>(raw: string | null | undefined): T[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    // 数据损坏不应炸掉整页；返回空数组并在 DEV_NOTES 记录
    return [];
  }
}

function toBool(v: number | null | undefined): boolean {
  return v === 1 || v === 0 ? v === 1 : Boolean(v);
}

function toIntBool(v: boolean | undefined, fallback = false): number {
  return (v ?? fallback) ? 1 : 0;
}

export function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    title: row.title,
    form: row.form as TaskForm,
    startDate: row.start_date ?? undefined,
    endDate: row.end_date ?? undefined,
    dueDate: row.due_date ?? undefined,
    planMinutes: row.plan_minutes ?? undefined,
    durationSource: (row.duration_source ?? undefined) as Task['durationSource'],
    typeId: row.type_id,
    direction: (row.direction ?? undefined) as Task['direction'],
    investment: (row.investment ?? undefined) as Task['investment'],
    weight: row.weight,
    skillTags: parseJsonArray<string>(row.skill_tags),
    settled: toBool(row.settled),
    semesterId: row.semester_id ?? undefined,
    crossSemester: toBool(row.cross_semester),
    sourceSemesterId: row.source_semester_id ?? undefined,
    originalDueDate: row.original_due_date ?? undefined,
    carryover: (row.carryover ?? 'normal') as CarryoverState,
    carryoverTargetSemesterId: row.carryover_target_semester_id ?? undefined,
    carryoverReason: row.carryover_reason ?? undefined,
    status: row.status as TaskStatus,
    priority: row.priority as Priority,
    progress: row.progress,
    subtasks: parseJsonArray<Subtask>(row.subtasks_json),
    tags: parseJsonArray<string>(row.tags),
    repeatRule: row.repeat_rule ?? undefined,
    seriesId: row.series_id ?? undefined,
    reminderMinutes: row.reminder_minutes ?? undefined,
    notes: row.notes ?? undefined,
    attachmentId: row.attachment_id ?? undefined,
    ingestSource: (row.ingest_source ?? undefined) as Task['ingestSource'],
    parserVersion: row.parser_version ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? undefined,
  };
}

/** 插入用：TaskInput -> 列值（id/时间戳由 repository 补） */
export function taskInputToColumns(
  input: TaskInput,
  id: string,
  now: string,
): { columns: string[]; values: unknown[] } {
  const columns = [
    'id',
    'title',
    'form',
    'start_date',
    'end_date',
    'due_date',
    'plan_minutes',
    'duration_source',
    'type_id',
    'direction',
    'investment',
    'weight',
    'skill_tags',
    'settled',
    'semester_id',
    'cross_semester',
    'source_semester_id',
    'original_due_date',
    'carryover',
    'carryover_target_semester_id',
    'carryover_reason',
    'status',
    'priority',
    'progress',
    'subtasks_json',
    'tags',
    'repeat_rule',
    'series_id',
    'reminder_minutes',
    'notes',
    'attachment_id',
    'ingest_source',
    'parser_version',
    'created_at',
    'updated_at',
    'deleted_at',
  ];
  const values: unknown[] = [
    id,
    input.title,
    input.form,
    input.startDate ?? null,
    input.endDate ?? null,
    input.dueDate ?? null,
    input.planMinutes ?? null,
    input.durationSource ?? null,
    input.typeId,
    input.direction ?? null,
    input.investment ?? null,
    input.weight ?? 1.0,
    JSON.stringify(input.skillTags ?? []),
    0, // settled：新建任务一律「未沉淀」（F2.1 沉淀状态为自动字段）
    input.semesterId ?? null,
    toIntBool(input.crossSemester),
    input.sourceSemesterId ?? null,
    input.originalDueDate ?? null,
    'normal', // carryover：新建任务为「正常」（F2.1 结转标记为自动字段，不由 TaskInput 传入）
    input.carryoverTargetSemesterId ?? null,
    input.carryoverReason ?? null,
    input.status ?? 'not-started',
    input.priority ?? 'medium',
    input.progress ?? 0,
    JSON.stringify(input.subtasks ?? []),
    JSON.stringify(input.tags ?? []),
    input.repeatRule ?? null,
    input.seriesId ?? null,
    input.reminderMinutes ?? null,
    input.notes ?? null,
    input.attachmentId ?? null,
    input.ingestSource ?? null,
    input.parserVersion ?? null,
    now,
    now,
    null,
  ];
  return { columns, values };
}

const PATCH_COLUMN_MAP: Record<string, string> = {
  title: 'title',
  form: 'form',
  startDate: 'start_date',
  endDate: 'end_date',
  dueDate: 'due_date',
  planMinutes: 'plan_minutes',
  durationSource: 'duration_source',
  typeId: 'type_id',
  direction: 'direction',
  investment: 'investment',
  weight: 'weight',
  skillTags: 'skill_tags',
  settled: 'settled',
  semesterId: 'semester_id',
  crossSemester: 'cross_semester',
  sourceSemesterId: 'source_semester_id',
  originalDueDate: 'original_due_date',
  carryover: 'carryover',
  carryoverTargetSemesterId: 'carryover_target_semester_id',
  carryoverReason: 'carryover_reason',
  status: 'status',
  priority: 'priority',
  progress: 'progress',
  subtasks: 'subtasks_json',
  tags: 'tags',
  repeatRule: 'repeat_rule',
  seriesId: 'series_id',
  reminderMinutes: 'reminder_minutes',
  notes: 'notes',
  attachmentId: 'attachment_id',
  ingestSource: 'ingest_source',
  parserVersion: 'parser_version',
  deletedAt: 'deleted_at',
};

const JSON_FIELDS = new Set(['skillTags', 'subtasks', 'tags']);
const BOOL_FIELDS = new Set(['settled', 'crossSemester']);

/** 部分更新用：TaskPatch -> SET 片段（只含有定义的字段） */
export function patchToSet(patch: TaskPatch): { assignments: string[]; values: unknown[] } {
  const assignments: string[] = [];
  const values: unknown[] = [];
  for (const [key, col] of Object.entries(PATCH_COLUMN_MAP)) {
    if (!(key in patch)) continue;
    const raw = (patch as Record<string, unknown>)[key];
    if (raw === undefined) continue; // undefined 表示「不改」，null 表示「清空」
    assignments.push(`${col} = $${values.length + 1}`);
    if (JSON_FIELDS.has(key)) values.push(JSON.stringify(raw ?? []));
    else if (BOOL_FIELDS.has(key)) values.push(toIntBool(raw as boolean));
    else values.push(raw);
  }
  return { assignments, values };
}
