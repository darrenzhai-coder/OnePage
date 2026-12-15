// repository 数据源：调用 hhy 在 src/lib/db 暴露的 repository，绝不自己写 SQL。
// 合并后实际接口为 getRepos()：
//   repos.tasks.list(filter) -> Task[]
//   repos.taskTypes.list() -> TaskType[]
//   repos.counters.listByDate(date) -> LocalCounter[]
// 未就绪时抛出 StatsRepositoryUnavailableError，由上层回退到 mock 并提示。
import type { ISODate, LocalCounter } from '@contracts/types';
import type { StatsTask, TaskTypeInfo } from '../lib/metrics';
import { addDays, isISODate } from '../lib/dates';
import {
  StatsDataInvalidError,
  StatsRepositoryUnavailableError,
  type StatsDataSource,
  type StatsDataset,
  type StatsLoadRequest,
} from './types';

type RepositoryModule = {
  getRepos?: () => Promise<{
    tasks?: { list?: (filter?: Record<string, unknown>) => Promise<unknown> };
    taskTypes?: { list?: () => Promise<unknown> };
    counters?: { listByDate?: (date: ISODate) => Promise<unknown> };
  }>;
};

const TASK_STATUSES: readonly string[] = ['not-started', 'in-progress', 'done'];
const DIRECTIONS: readonly string[] = ['baoyan', 'kaoyan', 'employment', 'abroad', 'exploration', 'personal'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** 只取统计需要的字段；缺关键字段返回 null（整条跳过并记 warning）。 */
export function toStatsTask(raw: unknown): StatsTask | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id);
  const title = asString(raw.title);
  const typeId = asString(raw.typeId);
  const status = asString(raw.status);
  const createdAt = asString(raw.createdAt);
  const weight = asFiniteNumber(raw.weight);
  if (!id || !title || !typeId || !status || !createdAt) return null;
  if (!TASK_STATUSES.includes(status)) return null;

  const dueDateRaw = raw.dueDate;
  const dueDate = typeof dueDateRaw === 'string' && isISODate(dueDateRaw) ? dueDateRaw : undefined;
  const planMinutesRaw = asFiniteNumber(raw.planMinutes);
  const planMinutes =
    planMinutesRaw !== null && planMinutesRaw > 0 ? planMinutesRaw : undefined;
  const directionRaw = asString(raw.direction);
  const direction =
    directionRaw && DIRECTIONS.includes(directionRaw)
      ? (directionRaw as StatsTask['direction'])
      : undefined;
  const deletedAtRaw = raw.deletedAt;

  return {
    id,
    title,
    typeId,
    status: status as StatsTask['status'],
    weight: weight ?? 1,
    createdAt,
    dueDate,
    planMinutes,
    direction,
    deletedAt: typeof deletedAtRaw === 'string' && deletedAtRaw.length > 0 ? deletedAtRaw : undefined,
  };
}

export function toTaskTypeInfo(raw: unknown): TaskTypeInfo | null {
  if (!isRecord(raw)) return null;
  const id = asString(raw.id);
  const name = asString(raw.name);
  if (!id || !name) return null;
  const color = asString(raw.color) ?? 'var(--app-primary)';
  return { id, name, color };
}

export function toLocalCounter(raw: unknown): LocalCounter | null {
  if (!isRecord(raw)) return null;
  const date = asString(raw.date);
  const sessionId = asString(raw.sessionId);
  const featureId = asString(raw.featureId);
  const eventType = asString(raw.eventType);
  const count = asFiniteNumber(raw.count);
  if (!date || !isISODate(date) || !sessionId || !featureId || !eventType) return null;
  return { date, sessionId, featureId, eventType, count: count ?? 0 };
}

async function loadRepositoryModule(): Promise<RepositoryModule> {
  let module: unknown;
  try {
    // 静态可解析的路径，便于打包工具收集依赖；函数是否存在在运行时判断。
    module = await import('../../../lib/db/index');
  } catch (error) {
    throw new StatsRepositoryUnavailableError(
      `无法加载数据层模块 src/lib/db：${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!isRecord(module)) {
    throw new StatsRepositoryUnavailableError('数据层模块导出为空，repository 尚未实现');
  }
  return module as RepositoryModule;
}

export class RepositoryStatsSource implements StatsDataSource {
  readonly kind = 'repository' as const;

  async load(request: StatsLoadRequest): Promise<StatsDataset> {
    const module = await loadRepositoryModule();
    if (typeof module.getRepos !== 'function') {
      throw new StatsRepositoryUnavailableError(
        '数据层未导出 getRepos()，统计无法接入 repository（详见 DEV_NOTES 对接清单）',
      );
    }
    let repos: Awaited<ReturnType<NonNullable<RepositoryModule['getRepos']>>>;
    try {
      repos = await module.getRepos();
    } catch (error) {
      // 数据层存在但当前环境不可用（如单测/浏览器无 Tauri）→ 交由上层回退 mock
      throw new StatsRepositoryUnavailableError(
        `数据层 repository 不可用：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const listTasks = repos?.tasks?.list?.bind(repos.tasks);
    const getTaskTypes = repos?.taskTypes?.list?.bind(repos.taskTypes);
    const listByDate = repos?.counters?.listByDate?.bind(repos.counters);
    if (typeof listTasks !== 'function' || typeof getTaskTypes !== 'function') {
      throw new StatsRepositoryUnavailableError(
        '数据层缺少 tasks.list / taskTypes.list，等待 hhy 的 repository 合并（详见 DEV_NOTES 对接清单）',
      );
    }

    const warnings: string[] = [];
    const rawTasks = await listTasks({
      startDate: addDays(request.week.start, -35),
      endDate: addDays(request.week.end, 35),
      includeDeleted: false,
    });
    if (!Array.isArray(rawTasks)) {
      throw new StatsDataInvalidError('listTasks 未返回数组');
    }
    const tasks: StatsTask[] = [];
    let skippedTasks = 0;
    for (const raw of rawTasks) {
      const task = toStatsTask(raw);
      if (task) tasks.push(task);
      else skippedTasks += 1;
    }
    if (skippedTasks > 0) {
      warnings.push(`有 ${skippedTasks} 条任务数据字段不合法，已跳过（详见控制台/日志）`);
    }

    const rawTypes = await getTaskTypes();
    if (!Array.isArray(rawTypes)) {
      throw new StatsDataInvalidError('getTaskTypes 未返回数组');
    }
    const taskTypes = rawTypes
      .map(toTaskTypeInfo)
      .filter((type): type is TaskTypeInfo => type !== null);

    let counters: LocalCounter[] = [];
    if (typeof listByDate === 'function') {
      // hhy 的 CounterRepo 只提供按日查询：近 30 天逐日取回后合并
      const days: ISODate[] = [];
      for (let d = addDays(request.today, -29); d <= request.today; d = addDays(d, 1)) {
        days.push(d);
      }
      const rawCounters = (await Promise.all(days.map((d) => listByDate(d)))).flat();
      counters = rawCounters
        .map(toLocalCounter)
        .filter((counter): counter is LocalCounter => counter !== null);
    } else {
      warnings.push('数据层未提供 counters.listByDate（F16.5），本地计数面板将显示「数据不足」');
    }

    return {
      tasks,
      taskTypes,
      counters,
      source: 'repository',
      warnings,
      loadedAt: new Date().toISOString(),
    };
  }
}
