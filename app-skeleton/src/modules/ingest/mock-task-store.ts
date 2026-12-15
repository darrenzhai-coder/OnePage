// B2 · 假任务仓库（A1 未交付前用来证明「抽取 → 去重 → 批量入库」这条链路）
//
// storage key 与 B1 / B3 分开存：三个模块不共享内部实现（module-entry.md 第 2 条）。
// 接上 hhy 的真实 TaskRepo 后，本文件整个删掉。

import type { ISODate, Task, TaskInput } from '@contracts/types';
import type { TaskRepository } from './task-repo-port';
import type { ExistingTaskLite } from './dedupe';

const STORAGE_KEY = 'jcy.ingest.mock-tasks';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function stamp(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(
    d.getMinutes(),
  )}:${pad2(d.getSeconds())}`;
}

function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `t-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function read(): Task[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Task[]) : [];
  } catch {
    return [];
  }
}

function write(tasks: Task[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    /* 存储不可用时降级为内存 */
  }
}

function materialize(input: TaskInput): Task {
  const t = stamp();
  return {
    id: newId(),
    title: input.title,
    form: input.form,
    startDate: input.startDate,
    endDate: input.endDate,
    dueDate: input.dueDate,
    planMinutes: input.planMinutes,
    durationSource: input.durationSource,
    typeId: input.typeId,
    direction: input.direction,
    investment: input.investment,
    weight: input.weight,
    skillTags: input.skillTags,
    settled: false,
    semesterId: input.semesterId,
    crossSemester: input.crossSemester,
    sourceSemesterId: input.sourceSemesterId,
    originalDueDate: input.originalDueDate,
    carryover: 'normal',
    status: input.status ?? 'not-started',
    priority: input.priority,
    progress: input.progress ?? 0,
    subtasks: input.subtasks,
    tags: input.tags,
    repeatRule: input.repeatRule,
    seriesId: input.seriesId,
    reminderMinutes: input.reminderMinutes,
    notes: input.notes,
    attachmentId: input.attachmentId,
    ingestSource: input.ingestSource,
    parserVersion: input.parserVersion,
    createdAt: t,
    updatedAt: t,
  };
}

/** 从 tags 里的 `课程:xxx` 反推课程名（Task 没有 courseId 字段，见交付文档的契约讨论）。 */
export function courseOfTask(task: Task): string | undefined {
  const tag = task.tags.find((t) => t.startsWith('课程:'));
  return tag ? tag.slice('课程:'.length) : undefined;
}

export function toExistingLite(tasks: Task[]): ExistingTaskLite[] {
  return tasks.map((t) => ({
    id: t.id,
    title: t.title,
    dueDate: t.dueDate,
    courseName: courseOfTask(t),
  }));
}

export class IngestMockStore implements TaskRepository {
  private tasks: Task[];
  private readonly persist: boolean;

  constructor(options: { persist?: boolean; seed?: Task[] } = {}) {
    this.persist = options.persist ?? true;
    const stored = this.persist ? read() : [];
    this.tasks = stored.length > 0 ? stored : [...(options.seed ?? [])];
  }

  async createBatch(inputs: TaskInput[]): Promise<Task[]> {
    // 真仓库这里必须是单事务：任一条失败整体回滚
    const created = inputs.map(materialize);
    this.tasks.push(...created);
    this.flush();
    return created;
  }

  async listByRange(start: ISODate, end: ISODate): Promise<Task[]> {
    return this.tasks.filter((t) => {
      const anchor = t.dueDate ?? t.startDate ?? t.createdAt.slice(0, 10);
      return anchor >= start && anchor <= end;
    });
  }

  async findBySeries(seriesIds: string[]): Promise<Task[]> {
    const wanted = new Set(seriesIds);
    return this.tasks.filter((t) => t.seriesId !== undefined && wanted.has(t.seriesId));
  }

  async listAll(): Promise<Task[]> {
    return [...this.tasks];
  }

  async count(): Promise<number> {
    return this.tasks.length;
  }

  async reset(): Promise<void> {
    this.tasks = [];
    this.flush();
  }

  private flush(): void {
    if (this.persist) write(this.tasks);
  }
}

export const ingestMockStore = new IngestMockStore();
