// 本地使用计数器汇总（规格 F16.5：任务创建/完成数、功能打开次数；只读本地表，不外发）。
import type { LocalCounter } from '@contracts/types';

export const FEATURE_LABELS: Record<string, string> = {
  app: '应用启动',
  stats: '统计页',
  gantt: '甘特图',
  task: '任务',
  'quick-capture': '快速录入',
  ingest: '智能摄入',
  semester: '学期课表',
  ai: 'AI 助手',
  settings: '设置',
};

export interface FeatureOpenCount {
  featureId: string;
  label: string;
  count: number;
}

export interface CounterSummary {
  /** 任务创建次数（featureId=task, eventType=create）。 */
  taskCreated: number;
  /** 任务完成次数（featureId=task, eventType=complete）。 */
  taskCompleted: number;
  /** 活跃日 = 当日主程序启动 ≥1 次（F16.5 口径）。 */
  launchDays: number;
  /** 功能打开次数（eventType=open），按次数降序，最多 5 项。 */
  featureOpens: FeatureOpenCount[];
  totalCount: number;
  hasData: boolean;
}

function sumWhere(
  counters: readonly LocalCounter[],
  predicate: (counter: LocalCounter) => boolean,
): number {
  return counters.reduce((total, counter) => (predicate(counter) ? total + counter.count : total), 0);
}

export function summarizeCounters(
  counters: readonly LocalCounter[],
  maxFeatures = 5,
): CounterSummary {
  const launchDates = new Set(
    counters
      .filter((counter) => counter.featureId === 'app' && counter.eventType === 'launch' && counter.count > 0)
      .map((counter) => counter.date),
  );

  const openTotals = new Map<string, number>();
  for (const counter of counters) {
    if (counter.eventType !== 'open' || counter.count <= 0) continue;
    openTotals.set(counter.featureId, (openTotals.get(counter.featureId) ?? 0) + counter.count);
  }
  const featureOpens = [...openTotals.entries()]
    .map(([featureId, count]) => ({
      featureId,
      label: FEATURE_LABELS[featureId] ?? featureId,
      count,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-Hans-CN'))
    .slice(0, Math.max(0, Math.trunc(maxFeatures)));

  const totalCount = counters.reduce((total, counter) => total + counter.count, 0);

  return {
    taskCreated: sumWhere(
      counters,
      (counter) => counter.featureId === 'task' && counter.eventType === 'create',
    ),
    taskCompleted: sumWhere(
      counters,
      (counter) => counter.featureId === 'task' && counter.eventType === 'complete',
    ),
    launchDays: launchDates.size,
    featureOpens,
    totalCount,
    hasData: counters.length > 0 && totalCount > 0,
  };
}
