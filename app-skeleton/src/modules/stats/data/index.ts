// 数据源入口：决定用真实 repository 还是 fixtures，并保证失败时页面仍可演示。
import { todayISODate, weekWindow, type WeekWindow } from '../lib/dates';
import { MockStatsSource } from './mock-source';
import { RepositoryStatsSource } from './repository-source';
import {
  StatsRepositoryUnavailableError,
  type StatsDataSource,
  type StatsDataset,
  type StatsLoadRequest,
  type StatsSourceKind,
} from './types';

export { MockStatsSource } from './mock-source';
export { RepositoryStatsSource } from './repository-source';
export * from './types';
export { createDemoCounters, createDemoTasks, createDemoTaskTypes, DEMO_ANCHOR } from './demo';

export function isMockRequested(): boolean {
  // VITE_USE_MOCK=1：任务书约定的 mock 开关，可脱离数据层独立开发。
  const flag = import.meta.env.VITE_USE_MOCK;
  return typeof flag === 'string' && (flag === '1' || flag.toLowerCase() === 'true');
}

export interface LoadStatsResult {
  dataset: StatsDataset;
  /** 真实数据源失败时的回退原因，页面顶部以警告条展示。 */
  fallbackReason: string | null;
}

export interface LoadStatsOptions {
  request: StatsLoadRequest;
  /** 强制指定来源（测试与「演示模式」按钮用）。 */
  forceSource?: StatsSourceKind;
}

export async function loadStatsDataset(options: LoadStatsOptions): Promise<LoadStatsResult> {
  const { request, forceSource } = options;
  const wantMock = forceSource === 'mock' || (forceSource !== 'repository' && isMockRequested());

  if (wantMock) {
    const dataset = await new MockStatsSource(request.today).load(request);
    return { dataset, fallbackReason: null };
  }

  try {
    const dataset = await new RepositoryStatsSource().load(request);
    return { dataset, fallbackReason: null };
  } catch (error) {
    if (!(error instanceof StatsRepositoryUnavailableError)) throw error;
    const dataset = await new MockStatsSource(request.today).load(request);
    return {
      dataset,
      fallbackReason: `${error.message}（已回退到演示数据，页面仍可验收）`,
    };
  }
}

/** 当前周窗口（供页面初始化）。 */
export function currentWeek(today: string = todayISODate()): WeekWindow {
  return weekWindow(today);
}

export type StatsDataSourceFactory = () => StatsDataSource;
