// 数据层适配端口：业务代码不直接写 SQL（契约：SQL 只在 src/lib/db）。
// hhy 的 repository（A1，getRepos()）就位后自动接管；VITE_USE_MOCK=1 或数据层不可用时
// 用 fixtures 兜底，保证外壳/插件宿主/AI 在非 Tauri 环境也能演示。
// 仅 @/app/shell-api 与插件桥可调用。

import type { Task, TaskInput, TaskFilter, Semester, Course, TaskType } from '@contracts/types';
import type { UrgencySnapshot, UrgencySnapshotInput } from '@/lib/db/repositories/urgency-repo';
import { trackUsage } from './usage-tracker';

const isMock = import.meta.env.VITE_USE_MOCK === '1';

// ---- fixtures（独立演示用，数据层不可用时的最小样本）----
const today = () => new Date().toISOString().slice(0, 10);
const now = () => new Date().toISOString().slice(0, 19);

const fixtureTasks: Task[] = [
  {
    id: 'demo-1',
    title: '示例：高数作业第 3 章',
    form: 'deadline',
    dueDate: today(),
    planMinutes: 120,
    typeId: 'demo-coursework',
    weight: 1,
    skillTags: [],
    settled: false,
    crossSemester: false,
    carryover: 'normal',
    status: 'in-progress',
    priority: 'high',
    progress: 40,
    subtasks: [],
    tags: ['示例'],
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'demo-2',
    title: '示例：英语单词复习',
    form: 'time-block',
    startDate: today(),
    endDate: today(),
    planMinutes: 30,
    typeId: 'demo-study',
    weight: 1,
    skillTags: [],
    settled: false,
    crossSemester: false,
    carryover: 'normal',
    status: 'not-started',
    priority: 'low',
    progress: 0,
    subtasks: [],
    tags: ['示例'],
    createdAt: now(),
    updatedAt: now(),
  },
];

// 非 Tauri 预览环境的最小类型集（系数按规格默认值，保证紧迫度可算）
const fixtureTypes: TaskType[] = [
  { id: 'demo-coursework', name: '课程作业', color: '#4b7bec', typeCoefficient: 1.1 },
  { id: 'demo-exam', name: '考试', color: '#e74c3c', typeCoefficient: 1.3 },
  { id: 'demo-study', name: '自习', color: '#16a085', typeCoefficient: 1.1 },
  { id: 'demo-life', name: '生活', color: '#95a5a6', typeCoefficient: 0.8 },
];

// ---- hhy A1 repository 的最小接口面 ----
interface Repos {
  tasks: {
    list(filter?: TaskFilter): Promise<Task[]>;
    create(input: TaskInput): Promise<Task>;
    update(id: string, patch: Partial<Task>): Promise<Task>;
  };
  semesters: { list(): Promise<Semester[]> };
  courses: { listBySemester(semesterId: string): Promise<Course[]> };
  taskTypes: {
    list(): Promise<TaskType[]>;
    create(input: { name: string; color: string }): Promise<TaskType>;
    update(id: string, patch: { typeCoefficient?: number }): Promise<TaskType>;
  };
  urgencySnapshots: {
    insertMany(rows: readonly UrgencySnapshotInput[]): Promise<void>;
    list(taskId: string, limit?: number): Promise<UrgencySnapshot[]>;
    prune(keepDays?: number): Promise<number>;
  };
}

interface DbModule {
  getRepos?: () => Promise<Repos>;
}

let livePromise: Promise<Repos | null> | null = null;

/** 探测并缓存 hhy 数据层；失败（非 Tauri 环境/库未就绪）返回 null 并允许下次重试 */
function tryRepos(): Promise<Repos | null> {
  if (!livePromise) {
    livePromise = (async () => {
      try {
        const mod = (await import('@/lib/db')) as DbModule;
        if (typeof mod.getRepos !== 'function') return null;
        return await mod.getRepos();
      } catch {
        livePromise = null;
        return null;
      }
    })();
  }
  return livePromise;
}

export const repoPort = {
  /** 数据层是否已接管（未接管时走 fixtures） */
  async isLive(): Promise<boolean> {
    if (isMock) return false;
    return (await tryRepos()) !== null;
  },

  async getTasks(filter?: TaskFilter): Promise<Task[]> {
    if (!isMock) {
      const repos = await tryRepos();
      if (repos) {
        const list = await repos.tasks.list(filter);
        return list.filter((t) => !t.deletedAt);
      }
    }
    return fixtureTasks.filter((t) => !t.deletedAt);
  },

  async createTask(input: TaskInput): Promise<Task> {
    if (!isMock) {
      const repos = await tryRepos();
      // P0：真实环境数据库不可用时必须报错——写入内存 fixtures 会让用户以为已保存，
      // 重启后数据丢失（假成功比失败更坏）。fixtures 仅供 VITE_USE_MOCK=1 显式演示。
      if (!repos) {
        throw new Error('数据库不可用：任务未保存。请重启应用或检查数据目录权限后重试。');
      }
      // 调用方（AI 草稿/插件）可能给的是占位 typeId：解析不到就落一个「未分类」类型，
      // 否则会被 task.type_id 外键拦下
      const types = await repos.taskTypes.list();
      let typeId = types.find((t) => t.id === input.typeId)?.id;
      if (!typeId) {
        const fallback =
          types.find((t) => t.name === '未分类') ??
          (await repos.taskTypes.create({ name: '未分类', color: '#9ca3af' }));
        typeId = fallback.id;
      }
      return repos.tasks.create({ ...input, typeId }).then((created) => {
        trackUsage('task.create');
        return created;
      });
    }
    const task: Task = {
      ...input,
      id: `demo-${Date.now()}`,
      status: input.status ?? 'not-started',
      progress: input.progress ?? 0,
      settled: false,
      carryover: 'normal',
      createdAt: now(),
      updatedAt: now(),
    };
    fixtureTasks.push(task);
    return task;
  },

  async updateTask(id: string, patch: Partial<Task>): Promise<Task | null> {
    if (!isMock) {
      const repos = await tryRepos();
      if (!repos) {
        throw new Error('数据库不可用：任务修改未保存。请重启应用或检查数据目录权限后重试。');
      }
      // P0：写失败（含 id 不存在）直接抛给调用方，不再吞错返回 null 伪装成功
      const updated = await repos.tasks.update(id, patch);
      if (patch.status === 'done') trackUsage('task.complete');
      return updated;
    }
    const t = fixtureTasks.find((x) => x.id === id);
    if (!t) return null;
    Object.assign(t, patch, { updatedAt: now() });
    return t;
  },

  async getSemesters(): Promise<Semester[]> {
    if (!isMock) {
      const repos = await tryRepos();
      if (repos) return repos.semesters.list();
    }
    return [
      {
        id: 'demo-sem',
        name: '示例学期',
        academicYear: '2025-2026',
        index: 5,
        startDate: '2026-02-23',
        endDate: '2026-07-05',
        totalWeeks: 19,
        status: 'active',
      },
    ];
  },

  /** F19.3 紧迫度快照：浏览器预览无数据库时静默跳过 */
  async saveUrgencySnapshots(rows: readonly UrgencySnapshotInput[]): Promise<void> {
    if (isMock) return;
    const repos = await tryRepos();
    if (!repos) return;
    await repos.urgencySnapshots.insertMany(rows);
    // 每次写入顺带清理 30 天前的快照（失败不影响计算结果）
    await repos.urgencySnapshots.prune(30).catch(() => 0);
  },

  async listUrgencySnapshots(taskId: string, limit = 10): Promise<UrgencySnapshot[]> {
    if (isMock) return [];
    const repos = await tryRepos();
    if (!repos) return [];
    return repos.urgencySnapshots.list(taskId, limit);
  },

  async getTaskTypes(): Promise<TaskType[]> {
    if (!isMock) {
      const repos = await tryRepos();
      if (repos) return repos.taskTypes.list();
    }
    return fixtureTypes;
  },

  /** F19.1：类型系数（t）可在设置修改；预览环境改 fixture 内存值 */
  async updateTaskTypeCoefficient(id: string, coefficient: number): Promise<TaskType> {
    const value = Math.max(0.5, Math.min(2, coefficient));
    if (!isMock) {
      const repos = await tryRepos();
      if (repos) return repos.taskTypes.update(id, { typeCoefficient: value });
    }
    const found = fixtureTypes.find((t) => t.id === id);
    if (!found) throw new Error('任务类型不存在');
    found.typeCoefficient = value;
    return found;
  },

  async getCourses(): Promise<Course[]> {
    if (!isMock) {
      const repos = await tryRepos();
      if (repos) {
        const semesters = await repos.semesters.list();
        const lists = await Promise.all(
          semesters.map((s) => repos.courses.listBySemester(s.id).catch(() => [] as Course[]))
        );
        return lists.flat();
      }
    }
    return [];
  },
};
