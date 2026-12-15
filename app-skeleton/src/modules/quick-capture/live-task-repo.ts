// B1 · 数据层适配（A1 接管）：Tauri 运行时走 hhy 真实仓库（getRepos → SQLite），
// 浏览器预览 / 数据层不可用时回退 localStorage mock，演示链路不断。
//
// 接口与 task-repo-port.ts 的 TaskRepository 完全一致，UI 只换 import 来源。
// createBatch 说明：A1 暂无单事务批量接口（接口确认单遗留项），先逐条 create，
// 任一条失败即向上抛（已成功的不会回滚，幂等去重由 findBySeries 侧兜）。

import type { ISODate, Task, TaskInput } from '@contracts/types';
import type { TaskRepository } from './task-repo-port';
import { getRepos } from '../../lib/db/index.ts';
import { trackUsage } from '../../app/usage-tracker.ts';
import { mockTaskRepo } from './mock-task-repo';

type Repos = Awaited<ReturnType<typeof getRepos>>;

/** 数据层可用则返回 repos，不可用（非 Tauri 环境）返回 null → 调用方走 mock */
async function liveRepos(): Promise<Repos | null> {
  try {
    return await getRepos();
  } catch {
    return null;
  }
}

/** 占位 typeId（如快速录入的 type-other）会撞 task.type_id 外键：解析不到就落「未分类」 */
async function withValidTypeId(repos: Repos, input: TaskInput): Promise<TaskInput> {
  const types = await repos.taskTypes.list();
  if (types.some((t) => t.id === input.typeId)) return input;
  const fallback =
    types.find((t) => t.name === '未分类') ??
    (await repos.taskTypes.create({ name: '未分类', color: '#9ca3af' }));
  return { ...input, typeId: fallback.id };
}

/** 真实数据层是否已接管（false = mock 兜底中，UI 可据此显示/隐藏 mock 工具按钮） */
export async function isLive(): Promise<boolean> {
  return (await liveRepos()) !== null;
}

export const taskRepo: TaskRepository = {
  async create(input: TaskInput): Promise<Task> {
    const repos = await liveRepos();
    if (repos) {
      const created = await repos.tasks.create(await withValidTypeId(repos, input));
      trackUsage('quick-capture.create');
      return created;
    }
    return mockTaskRepo.create(input);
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
    return mockTaskRepo.createBatch(inputs);
  },

  async listByRange(start: ISODate, end: ISODate): Promise<Task[]> {
    const repos = await liveRepos();
    if (repos) {
      const list = await repos.tasks.listByRange(start, end);
      return list.filter((t) => !t.deletedAt);
    }
    return mockTaskRepo.listByRange(start, end);
  },

  async findBySeries(seriesIds: string[]): Promise<Task[]> {
    const repos = await liveRepos();
    if (repos) {
      const wanted = new Set(seriesIds);
      const all = await repos.tasks.list();
      return all.filter((t) => !t.deletedAt && t.seriesId !== undefined && wanted.has(t.seriesId));
    }
    return mockTaskRepo.findBySeries(seriesIds);
  },
};
