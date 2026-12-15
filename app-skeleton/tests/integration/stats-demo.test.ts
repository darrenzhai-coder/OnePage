// 集成自测：用交付的演示 fixtures（30 个任务 / 2 周）跑通 D1 的全部口径，
// 数字是手算后写死的期望值 —— 改动 fixtures 或口径必须同步改这里，防止「数字悄悄变了」。
import { describe, expect, it } from 'vitest';
import {
  DEMO_ANCHOR,
  createDemoCounters,
  createDemoTasks,
  createDemoTaskTypes,
} from '../../src/modules/stats/data/demo';
import { computeDataQuality, computeOverview, computeWeekCompletion } from '../../src/modules/stats/lib/metrics';
import { computeTypeDuration } from '../../src/modules/stats/lib/duration';
import { summarizeCounters } from '../../src/modules/stats/lib/counters';
import {
  buildWeeklySummaryCsv,
  buildWeeklyTaskCsv,
  parseWeeklySummaryCsv,
  parseWeeklyTaskCsv,
} from '../../src/modules/stats/lib/csv';
import { weekWindow, formatWeekLabel } from '../../src/modules/stats/lib/dates';

const TODAY = DEMO_ANCHOR; // 2025-03-05（周三）
const WEEK = weekWindow(TODAY);
const TASKS = createDemoTasks(TODAY);
const TYPES = createDemoTaskTypes();
const OPTIONS = { week: WEEK, today: TODAY, taskTypes: TYPES };

describe('演示 fixtures 结构', () => {
  it('30 个任务、6 个类型、2 周数据（含逾期与无截止任务）', () => {
    expect(TASKS).toHaveLength(30);
    expect(TYPES).toHaveLength(6);
    expect(TASKS.filter((task) => task.deletedAt)).toHaveLength(0);
    expect(TASKS.filter((task) => !task.dueDate)).toHaveLength(3);
    expect(TASKS.every((task) => task.id.startsWith('demo-'))).toBe(true);
  });

  it('锚点周为 2025-03-03 ~ 2025-03-09', () => {
    expect(WEEK).toEqual({ start: '2025-03-03', end: '2025-03-09' });
    expect(formatWeekLabel(WEEK)).toBe('3月3日 – 3月9日');
  });
});

describe('本周数字（固定期望值）', () => {
  const weekStats = computeWeekCompletion(TASKS, WEEK, TODAY);

  it('本周截止 12 个、完成 7 个、完成率 58.3%', () => {
    expect(weekStats.dueCount).toBe(12);
    expect(weekStats.completedCount).toBe(7);
    expect(weekStats.completionRate).toBeCloseTo(7 / 12, 10);
  });

  it('本周新增 10 个（按 createdAt 所在周，含下周任务在本周创建）', () => {
    expect(weekStats.createdCount).toBe(10);
  });

  it('当前逾期 5 个，逾期最久 8 天', () => {
    const overview = computeOverview(TASKS, { today: TODAY, taskTypes: TYPES });
    expect(overview.overdueTotalCount).toBe(5);
    expect(overview.overdue).toHaveLength(5);
    expect(overview.overdue[0]?.daysOverdue).toBe(8);
    expect(overview.overdue.map((item) => item.id)).toEqual([
      'demo-15',
      'demo-17',
      'demo-19',
      'demo-21',
      'demo-03',
    ]);
  });

  it('本周截止任务达到出图门槛', () => {
    expect(computeOverview(TASKS, { today: TODAY, taskTypes: TYPES }).hasEnoughData).toBe(true);
  });
});

describe('近 4 周趋势', () => {
  const overview = computeOverview(TASKS, { today: TODAY, taskTypes: TYPES, weeks: 4 });

  it('4 个窗口，最近两周边有数据', () => {
    expect(overview.trend).toHaveLength(4);
    expect(overview.trend[0]?.completionRate).toBeNull();
    expect(overview.trend[1]?.completionRate).toBeNull();
    expect(overview.trend[2]?.completionRate).toBeCloseTo(0.6, 10); // 上周 10 截止 6 完成
    expect(overview.trend[3]?.completionRate).toBeCloseTo(7 / 12, 10);
  });

  it('上周逾期 4 个（按当前状态回算）', () => {
    expect(overview.trend[2]?.overdueCount).toBe(4);
  });
});

describe('计划时长分布（估算不计入占比）', () => {
  const duration = computeTypeDuration(TASKS, TYPES);

  it('真实填写合计 4050 分钟 / 25 个任务', () => {
    expect(duration.measuredMinutes).toBeCloseTo(4050, 6);
    expect(duration.measuredTaskCount).toBe(25);
  });

  it('5 个任务按同类型中位数估算，合计 495 分钟，单独展示', () => {
    expect(duration.estimatedTaskCount).toBe(5);
    expect(duration.estimatedMinutes).toBeCloseTo(495, 6);
    expect(duration.missingTaskCount).toBe(0);
  });

  it('类型占比之和为 1，且课程作业为 550 分钟', () => {
    const sum = duration.slices.reduce((total, slice) => total + slice.ratio, 0);
    expect(sum).toBeCloseTo(1, 10);
    const course = duration.slices.find((slice) => slice.typeId === 'type-course');
    expect(course?.minutes).toBeCloseTo(550, 6);
    expect(course?.ratio).toBeCloseTo(550 / 4050, 10);
  });
});

describe('数据质量', () => {
  const quality = computeDataQuality(TASKS, TYPES);

  it('未填时长 5 / 30', () => {
    expect(quality.missingMinutes.count).toBe(5);
    expect(quality.missingMinutes.ratio).toBeCloseTo(5 / 30, 10);
  });

  it('未标注方向 5 / 30', () => {
    expect(quality.missingDirection.count).toBe(5);
    expect(quality.missingDirection.ratio).toBeCloseTo(5 / 30, 10);
  });

  it('没有类型缺失', () => {
    expect(quality.unknownType.count).toBe(0);
  });
});

describe('周报导出（演示数据）', () => {
  it('明细 21 行（本周截止 12 + 仅逾期 4 + 仅新增 5），回读一致', () => {
    const csv = buildWeeklyTaskCsv(TASKS, OPTIONS);
    const rows = parseWeeklyTaskCsv(csv);
    expect(rows).toHaveLength(21);
    expect(rows.filter((row) => row.dueThisWeek === '是')).toHaveLength(12);
    expect(rows.filter((row) => row.overdue === '是')).toHaveLength(5);
  });

  it('汇总包含完成率与数据质量口径', () => {
    const rows = parseWeeklySummaryCsv(buildWeeklySummaryCsv(TASKS, OPTIONS));
    const byLabel = new Map(rows.map((row) => [row.label, row.value]));
    expect(byLabel.get('本周完成率(%)')).toBe('58.3');
    expect(byLabel.get('计划时长合计(分钟)')).toBe('4050');
    expect(byLabel.get('估算时长合计(分钟)')).toBe('495');
    expect(byLabel.get('数据不足')).toBe('否');
  });
});

describe('本地计数器（演示数据）', () => {
  it('有数据且包含任务创建/完成计数', () => {
    const summary = summarizeCounters(createDemoCounters(TODAY));
    expect(summary.hasData).toBe(true);
    expect(summary.taskCreated).toBeGreaterThan(0);
    expect(summary.taskCompleted).toBeGreaterThan(0);
    expect(summary.launchDays).toBeGreaterThan(0);
    expect(summary.featureOpens.length).toBeGreaterThan(0);
  });
});
