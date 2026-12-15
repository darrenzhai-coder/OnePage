import { describe, expect, it } from 'vitest';
import {
  MIN_MEASURED_TASKS,
  computeDataQuality,
  computeOverdue,
  computeOverview,
  computeTrend,
  computeWeekCompletion,
  isActiveTask,
} from '../../src/modules/stats/lib/metrics';
import { weekWindow } from '../../src/modules/stats/lib/dates';
import { TASK_TYPES, TODAY, WEEKLY_TASKS, makeTask } from '../fixtures/tasks';

const WEEK = weekWindow(TODAY);

describe('本周完成率', () => {
  it('分母为截止在本周的任务数，已删除任务不计入', () => {
    const stats = computeWeekCompletion(WEEKLY_TASKS, WEEK, TODAY);
    expect(stats.dueCount).toBe(4); // w1..w4，d1 已删除被排除
    expect(stats.completedCount).toBe(2);
    expect(stats.completionRate).toBeCloseTo(0.5, 10);
    expect(stats.createdCount).toBe(0); // createdAt 都在 2025-02-20
  });

  it('没有截止任务时返回 null 而不是 0', () => {
    const stats = computeWeekCompletion([], WEEK, TODAY);
    expect(stats.dueCount).toBe(0);
    expect(stats.completionRate).toBeNull();
    expect(stats.overdueRate).toBeNull();
  });

  it('本周新增按 createdAt 的日期部分统计', () => {
    const tasks = [
      makeTask({ id: 'c1', dueDate: '2025-03-04', createdAt: '2025-03-03T00:05:00' }),
      makeTask({ id: 'c2', dueDate: '2025-03-04', createdAt: '2025-03-04T23:59:59' }),
      makeTask({ id: 'c3', dueDate: '2025-03-04', createdAt: '2025-03-10T00:00:00' }),
    ];
    expect(computeWeekCompletion(tasks, WEEK, TODAY).createdCount).toBe(2);
  });
});

describe('逾期口径', () => {
  it('只统计截止日早于今天且未完成的任务', () => {
    const stats = computeWeekCompletion(WEEKLY_TASKS, WEEK, TODAY);
    expect(stats.overdueCount).toBe(0); // w3 今天截止，不算逾期
    const overdue = computeOverdue(WEEKLY_TASKS, TODAY, TASK_TYPES);
    expect(overdue.map((item) => item.id)).toEqual(['p2']);
    expect(overdue[0]?.daysOverdue).toBe(7);
  });

  it('逾期列表按逾期天数降序，并带类型名', () => {
    const tasks = [
      makeTask({ id: 'o1', dueDate: '2025-03-01', status: 'in-progress', typeId: 'type-exam' }),
      makeTask({ id: 'o2', dueDate: '2025-02-01', status: 'not-started' }),
      makeTask({ id: 'o3', dueDate: '2025-03-04', status: 'done' }),
    ];
    const overdue = computeOverdue(tasks, TODAY, TASK_TYPES);
    expect(overdue.map((item) => item.id)).toEqual(['o2', 'o1']);
    expect(overdue[0]?.typeName).toBe('课程作业');
    expect(overdue[1]?.typeName).toBe('考试复习');
  });

  it('类型未知时降级为「未知类型」而不是报错', () => {
    const tasks = [makeTask({ id: 'o1', dueDate: '2025-03-01', typeId: 'missing-type' })];
    expect(computeOverdue(tasks, TODAY, TASK_TYPES)[0]?.typeName).toBe('未知类型');
  });

  it('limit 截断但不影响总数', () => {
    const tasks = Array.from({ length: 8 }, (_, index) =>
      makeTask({ id: `o${index}`, dueDate: '2025-03-01' }),
    );
    const overview = computeOverview(tasks, { today: TODAY, taskTypes: TASK_TYPES, overdueLimit: 3 });
    expect(overview.overdue).toHaveLength(3);
    expect(overview.overdueTotalCount).toBe(8);
  });
});

describe('趋势（近 4 周）', () => {
  it('返回 4 个窗口，由旧到新，最后一个是本周', () => {
    const trend = computeTrend(WEEKLY_TASKS, TODAY, 4, TODAY);
    expect(trend).toHaveLength(4);
    expect(trend[3]?.week).toEqual(WEEK);
    expect(trend[2]?.dueCount).toBe(2); // 上周 p1/p2
    expect(trend[2]?.completionRate).toBeCloseTo(0.5, 10);
    expect(trend[0]?.completionRate).toBeNull();
  });

  it('本周为当前查看周时，趋势末端与单周结果一致', () => {
    const trend = computeTrend(WEEKLY_TASKS, TODAY, 4, TODAY);
    const single = computeWeekCompletion(WEEKLY_TASKS, WEEK, TODAY);
    expect(trend[3]).toEqual(single);
  });
});

describe('数据质量提示', () => {
  it('统计未填时长 / 未标注方向 / 类型缺失占比', () => {
    const tasks = [
      makeTask({ id: 'q1', planMinutes: 60, direction: 'kaoyan' }),
      makeTask({ id: 'q2' }), // 无时长、无方向
      makeTask({ id: 'q3', planMinutes: 30, direction: 'abroad', typeId: 'unknown' }),
      makeTask({ id: 'q4', deletedAt: '2025-03-01T00:00:00' }), // 不计入
    ];
    const quality = computeDataQuality(tasks, TASK_TYPES);
    expect(quality.totalTasks).toBe(3);
    expect(quality.missingMinutes.count).toBe(1);
    expect(quality.missingMinutes.ratio).toBeCloseTo(1 / 3, 10);
    expect(quality.missingDirection.count).toBe(1);
    expect(quality.unknownType.count).toBe(1);
  });

  it('没有任务时比率为 null（页面显示「数据不足」而不是 0%）', () => {
    const quality = computeDataQuality([], TASK_TYPES);
    expect(quality.totalTasks).toBe(0);
    expect(quality.missingMinutes.ratio).toBeNull();
  });

  it('已知类型为空时退化为检查 typeId 是否缺失', () => {
    const tasks = [makeTask({ id: 'a', typeId: '' }), makeTask({ id: 'b', typeId: 'type-course' })];
    expect(computeDataQuality(tasks, []).unknownType.count).toBe(1);
  });
});

describe('概览与门槛', () => {
  it('本周截止任务少于门槛时 hasEnoughData 为 false', () => {
    const tasks = [makeTask({ id: 'x1', dueDate: '2025-03-04' })];
    expect(computeOverview(tasks, { today: TODAY, taskTypes: TASK_TYPES }).hasEnoughData).toBe(false);
    expect(
      computeOverview(WEEKLY_TASKS, { today: TODAY, taskTypes: TASK_TYPES }).hasEnoughData,
    ).toBe(true);
  });

  it('门槛常量为 3（与 UI 提示一致）', () => {
    expect(MIN_MEASURED_TASKS).toBe(3);
  });

  it('isActiveTask 过滤已删除任务', () => {
    expect(WEEKLY_TASKS.filter(isActiveTask)).toHaveLength(7);
  });
});
