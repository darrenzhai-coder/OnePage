// B3 · 假任务仓库（A1 未交付前，用来证明「生成 → 幂等 → 再生成」这条链路）
//
// 与 B1 的 mock 有意分开存（不同 storage key）：两个模块不共享内部实现，
// 将来一起换成 hhy 的真实 repository，这两个文件都会被删掉。

import type { ISODate, Task, TaskInput } from '@contracts/types';
import type { TaskRepository } from './task-repo-port';

const STORAGE_KEY = 'jcy.semester.mock-tasks';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function nowStamp(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(
    d.getMinutes(),
  )}:${pad2(d.getSeconds())}`;
}

function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `t-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

function readStorage(): Task[] {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Task[]) : [];
  } catch {
    return [];
  }
}

function writeStorage(tasks: Task[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    /* 存储不可用时降级为内存 */
  }
}

function materialize(input: TaskInput): Task {
  const stamp = nowStamp();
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
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export class MockTaskStore implements TaskRepository {
  private tasks: Task[];
  private readonly persist: boolean;

  constructor(options: { persist?: boolean; seed?: Task[] } = {}) {
    this.persist = options.persist ?? true;
    const stored = this.persist ? readStorage() : [];
    this.tasks = stored.length > 0 ? stored : [...(options.seed ?? [])];
  }

  async create(input: TaskInput): Promise<Task> {
    const task = materialize(input);
    this.tasks.push(task);
    this.flush();
    return task;
  }

  async createBatch(inputs: TaskInput[]): Promise<Task[]> {
    const created = inputs.map(materialize);
    this.tasks.push(...created);
    this.flush();
    return created;
  }

  async listByRange(start: ISODate, end: ISODate): Promise<Task[]> {
    return this.tasks.filter((t) => {
      const anchor = t.startDate ?? t.dueDate ?? t.endDate ?? t.createdAt.slice(0, 10);
      return anchor >= start && anchor <= end;
    });
  }

  async findBySeries(seriesIds: string[]): Promise<Task[]> {
    const wanted = new Set(seriesIds);
    return this.tasks.filter((t) => t.seriesId !== undefined && wanted.has(t.seriesId));
  }

  async count(): Promise<number> {
    return this.tasks.length;
  }

  async reset(): Promise<void> {
    this.tasks = [];
    this.flush();
  }

  private flush(): void {
    if (this.persist) writeStorage(this.tasks);
  }
}

export const mockTaskStore = new MockTaskStore();
