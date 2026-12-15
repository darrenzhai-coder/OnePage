// B3 · 数据层适配（A1 接管）：Tauri 运行时走 hhy 真实仓库（getRepos → SQLite），
// 浏览器预览 / 数据层不可用时回退 localStorage mock，演示链路不断。
//
// 接口与 task-repo-port.ts 的 TaskRepository 对齐（另加 count 供状态徽标）。
// createBatch 说明：A1 暂无单事务批量接口（接口确认单遗留项），先逐条 create，
// 任一条失败即向上抛，生成链路靠 seriesId 幂等兜一致性。

import type { ISODate, Task, TaskInput } from '@contracts/types';
import type { TaskRepository } from './task-repo-port';
import { getRepos } from '../../lib/db/index.ts';
import { mockTaskStore } from './mock-task-store';

type Repos = Awaited<ReturnType<typeof getRepos>>;

async function liveRepos(): Promise<Repos | null> {
  try {
    return await getRepos();
  } catch {
    return null;
  }
}

/** 占位 typeId 撞外键时落「未分类」（与外壳 repo-port 同一规则） */
async function withValidTypeId(repos: Repos, input: TaskInput): Promise<TaskInput> {
  const types = await repos.taskTypes.list();
  if (types.some((t) => t.id === input.typeId)) return input;
  const fallback =
    types.find((t) => t.name === '未分类') ??
    (await repos.taskTypes.create({ name: '未分类', color: '#9ca3af' }));
  return { ...input, typeId: fallback.id };
}

export async function isLive(): Promise<boolean> {
  return (await liveRepos()) !== null;
}

export interface TaskStore extends TaskRepository {
  count(): Promise<number>;
}

export const taskStore: TaskStore = {
  async create(input: TaskInput): Promise<Task> {
    const repos = await liveRepos();
    if (repos) return repos.tasks.create(await withValidTypeId(repos, input));
    return mockTaskStore.create(input);
  },

  async createBatch(inputs: TaskInput[]): Promise<Task[]> {
    const repos = await liveRepos();
    if (repos) {
      const out: Task[] = [];
      for (const input of inputs) {
        out.push(await repos.tasks.create(await withValidTypeId(repos, input)));
      }
      return out;
    }
    return mockTaskStore.createBatch(inputs);
  },

  async listByRange(start: ISODate, end: ISODate): Promise<Task[]> {
    const repos = await liveRepos();
    if (repos) {
      const list = await repos.tasks.listByRange(start, end);
      return list.filter((t) => !t.deletedAt);
    }
    return mockTaskStore.listByRange(start, end);
  },

  async findBySeries(seriesIds: string[]): Promise<Task[]> {
    const repos = await liveRepos();
    if (repos) {
      const wanted = new Set(seriesIds);
      const all = await repos.tasks.list();
      return all.filter((t) => !t.deletedAt && t.seriesId !== undefined && wanted.has(t.seriesId));
    }
    return mockTaskStore.findBySeries(seriesIds);
  },

  async count(): Promise<number> {
    const repos = await liveRepos();
    if (repos) {
      const all = await repos.tasks.list();
      return all.filter((t) => !t.deletedAt).length;
    }
    return mockTaskStore.count();
  },
};
