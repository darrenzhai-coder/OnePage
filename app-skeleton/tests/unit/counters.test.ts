import { describe, expect, it } from 'vitest';
import { FEATURE_LABELS, summarizeCounters } from '../../src/modules/stats/lib/counters';
import type { LocalCounter } from '@contracts/types';

function counter(
  date: string,
  featureId: string,
  eventType: string,
  count: number,
  sessionId = `s-${date}`,
): LocalCounter {
  return { date, sessionId, featureId, eventType, count };
}

describe('本地使用计数汇总（F16.5）', () => {
  it('统计任务创建/完成次数与活跃日', () => {
    const counters: LocalCounter[] = [
      counter('2025-03-03', 'app', 'launch', 1),
      counter('2025-03-03', 'task', 'create', 2),
      counter('2025-03-04', 'app', 'launch', 1),
      counter('2025-03-04', 'task', 'create', 3),
      counter('2025-03-04', 'task', 'complete', 1),
      counter('2025-03-05', 'app', 'launch', 1),
      counter('2025-03-05', 'task', 'complete', 2),
    ];
    const summary = summarizeCounters(counters);
    expect(summary.taskCreated).toBe(5);
    expect(summary.taskCompleted).toBe(3);
    expect(summary.launchDays).toBe(3);
    expect(summary.hasData).toBe(true);
  });

  it('功能打开次数按次数降序，最多 5 项', () => {
    const counters: LocalCounter[] = [
      counter('2025-03-03', 'gantt', 'open', 7),
      counter('2025-03-03', 'stats', 'open', 2),
      counter('2025-03-04', 'quick-capture', 'open', 5),
      counter('2025-03-05', 'semester', 'open', 3),
      counter('2025-03-05', 'settings', 'open', 1),
    ];
    const summary = summarizeCounters(counters);
    expect(summary.featureOpens.map((item) => item.featureId)).toEqual([
      'gantt',
      'quick-capture',
      'semester',
      'stats',
      'settings',
    ]);
    expect(summary.featureOpens[0]?.label).toBe('甘特图');
  });

  it('同一功能多天打开次数会累加', () => {
    const counters: LocalCounter[] = [
      counter('2025-03-03', 'stats', 'open', 2),
      counter('2025-03-04', 'stats', 'open', 3),
    ];
    expect(summarizeCounters(counters).featureOpens).toEqual([
      { featureId: 'stats', label: '统计页', count: 5 },
    ]);
  });

  it('空计数器显示「数据不足」而不是 0', () => {
    const summary = summarizeCounters([]);
    expect(summary.hasData).toBe(false);
    expect(summary.totalCount).toBe(0);
    expect(summary.launchDays).toBe(0);
    expect(summary.featureOpens).toEqual([]);
  });

  it('未知功能 id 回退为原样显示', () => {
    const counters: LocalCounter[] = [counter('2025-03-03', 'plugin-x', 'open', 1)];
    expect(summarizeCounters(counters).featureOpens[0]?.label).toBe('plugin-x');
  });

  it('功能标签覆盖任务书要求的核心功能', () => {
    expect(FEATURE_LABELS.task).toBe('任务');
    expect(FEATURE_LABELS.stats).toBe('统计页');
    expect(FEATURE_LABELS['quick-capture']).toBe('快速录入');
  });
});
