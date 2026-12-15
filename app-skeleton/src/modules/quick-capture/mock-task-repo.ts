// B1 · 假仓库（hhy 的 A1 未交付前，用它把闭环跑通；也可以直接拿去演示）
//
// 两条硬约束：
//   1. 签名必须和真实 TaskRepository 完全一致，将来替换不改 UI；
//   2. 浏览器 / Tauri / Node（Vitest）三处都能跑 —— 所以存储层做可选降级：
//      有 localStorage 就持久化，没有就纯内存。

import type { ISODate, Task, TaskInput } from '@contracts/types';
import type { TaskRepository } from './task-repo-port';

const STORAGE_KEY = 'jcy.quick-capture.mock-tasks';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 契约约定：时间戳统一 YYYY-MM-DDTHH:mm:ss，本地时间，不混 UTC。 */
export function nowStamp(d: Date = new Date()): string {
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
    // 隐私模式 / 存储被禁用 / JSON 损坏：降级为内存，绝不因为存储问题让录入失败
    return [];
  }
}

function writeStorage(tasks: Task[]): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    /* 同上，静默降级 */
  }
}

/** TaskInput → 完整 Task，补齐契约要求的必填字段。 */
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

export class MockTaskRepo implements TaskRepository {
  private tasks: Task[];
  private readonly persist: boolean;

  constructor(options: { seed?: Task[]; persist?: boolean } = {}) {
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
    // 真仓库这里必须是单事务；mock 也要保持「要么全成、要么全不成」的语义
    const created = inputs.map(materialize);
    this.tasks.push(...created);
    this.flush();
    return created;
  }

  async listByRange(start: ISODate, end: ISODate): Promise<Task[]> {
    return this.tasks.filter((t) => {
      const anchor = t.dueDate ?? t.startDate ?? t.endDate ?? t.createdAt.slice(0, 10);
      return anchor >= start && anchor <= end;
    });
  }

  async findBySeries(seriesIds: string[]): Promise<Task[]> {
    const wanted = new Set(seriesIds);
    return this.tasks.filter((t) => t.seriesId !== undefined && wanted.has(t.seriesId));
  }

  /** 仅测试与演示用：清空假数据。 */
  async reset(): Promise<void> {
    this.tasks = [];
    this.flush();
  }

  private flush(): void {
    if (this.persist) writeStorage(this.tasks);
  }
}

/** 单例：整条录入链共用一份内存，避免每次渲染重新读存储。 */
export const mockTaskRepo = new MockTaskRepo();
