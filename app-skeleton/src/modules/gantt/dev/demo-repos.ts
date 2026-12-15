// 浏览器预览/压测用的内存数据层（A2 / hhy，仅开发用，不进生产构建）
//
// 用途：Tauri 需要 Rust + MSVC 才能起窗口，而本机没有。为了能在一个**真实浏览器**
// 里验证「1000 条任务下的滚动帧率」与「今日线/逾期/锁定块的真实像素」，
// 这里用 fixtures 的压测生成器造 1000 条任务，配一个最小 repository 实现，
// 让 `GanttPage` 在浏览器里跑真实的 Canvas 渲染与 rAF。
//
// 注意：这是**渲染层**的验证，数据层仍是内存数组（不是 SQLite）；A1 的性能与一致性
// 由 node:sqlite 用例覆盖，两者互补，不能互相替代。

import type { Task, TaskType, TaskInput } from '../../../../../contracts/types.ts';
import type { Repos } from '../../../lib/db/index.ts';
import { DEMO_TASK_TYPES, buildLargeDataset } from '../../../../fixtures/demo-data.ts';
import { addDays, nowISODateTime, todayISO } from '../../../lib/db/dates.ts';

export interface DemoRepos {
  repos: Repos;
  tasks: Task[];
  types: TaskType[];
}

function toTask(input: TaskInput, id: string): Task {
  const now = nowISODateTime();
  return {
    ...input,
    id,
    status: input.status ?? 'not-started',
    progress: input.progress ?? 0,
    settled: false,
    carryover: 'normal',
    createdAt: now,
    updatedAt: now,
  };
}

/** 造 n 条任务（默认 1000，构型同 fixtures：90% 截止型 / 10% 时间块，跨 180 天） */
export function createDemoRepos(n = 1000): DemoRepos {
  const anchor = todayISO();
  const inputs = buildLargeDataset(n, addDays(anchor, -90));
  const tasks = inputs.map((input, i) => toTask(input, `demo-${i}`));
  const types = DEMO_TASK_TYPES.map((t) => ({ ...t }));

  const touching = (t: Task, start: string, end: string): boolean => {
    const s = t.startDate ?? t.dueDate ?? t.endDate;
    const e = t.dueDate ?? t.endDate ?? t.startDate;
    if (!s || !e) return false;
    return s <= end && e >= start;
  };

  const repos = {
    tasks: {
      listByRange: async (start: string, end: string) => tasks.filter((t) => touching(t, start, end)),
      list: async () => tasks,
      count: async () => tasks.length,
      get: async (id: string) => tasks.find((t) => t.id === id) ?? null,
      create: async (input: TaskInput) => {
        const created = toTask(input, `demo-${tasks.length + 1}`);
        tasks.push(created);
        return created;
      },
      createMany: async (list: TaskInput[]) => {
        const created = list.map((input, i) => toTask(input, `demo-bulk-${tasks.length + i}`));
        tasks.push(...created);
        return created;
      },
      update: async (id: string, patch: Partial<Task>) => {
        const idx = tasks.findIndex((t) => t.id === id);
        if (idx < 0) throw new Error(`NOT_FOUND: ${id}`);
        tasks[idx] = { ...tasks[idx], ...patch, updatedAt: nowISODateTime() };
        return tasks[idx];
      },
      bulkUpdate: async () => 0,
      setSubtasks: async () => {
        throw new Error('预览模式不支持子任务');
      },
      toggleDone: async () => {
        throw new Error('预览模式不支持');
      },
      softDelete: async () => undefined,
      bulkSoftDelete: async () => 0,
      restore: async () => undefined,
      purge: async () => undefined,
      purgeExpired: async () => 0,
      listDeleted: async () => [],
      duplicate: async () => null,
      allDependencyEdges: async () => [],
      dependencies: async () => [],
      dependents: async () => [],
      addDependency: async () => undefined,
      removeDependency: async () => undefined,
      isBlocked: async () => false,
    },
    taskTypes: {
      list: async () => types,
      get: async (id: string) => types.find((t) => t.id === id) ?? null,
      create: async (input: TaskType) => {
        const created = { ...input, id: `tt-${types.length + 1}`, typeCoefficient: 1 } as TaskType;
        types.push(created);
        return created;
      },
      update: async () => {
        throw new Error('预览模式不支持');
      },
      remove: async () => {
        throw new Error('预览模式不支持');
      },
      medianPlanMinutes: async () => null,
    },
    semesters: {
      getActive: async () => null,
      list: async () => [],
      findByDate: async () => null,
      create: async () => {
        throw new Error('预览模式不支持');
      },
      update: async () => {
        throw new Error('预览模式不支持');
      },
      remove: async () => {
        throw new Error('预览模式不支持');
      },
      archive: async () => {
        throw new Error('预览模式不支持');
      },
      teachingWeek: async () => null,
    },
    courses: {},
    counters: {},
    goals: {},
    experiences: {},
    moduleConfigs: {},
    settings: {
      get: async () => null,
      set: async () => undefined,
      remove: async () => undefined,
      all: async () => ({}),
    },
  };

  return { repos: repos as unknown as Repos, tasks, types };
}
