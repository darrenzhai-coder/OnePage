// 固定 fixtures：所有单测都用这套手写数据，数字可逐项手算核对。
// 锚点周：2025-03-03（周一）～ 2025-03-09（周日），今天假设为 2025-03-05（周三）。
import type { StatsTask, TaskTypeInfo } from '../../src/modules/stats/lib/metrics';

export const TODAY = '2025-03-05';
export const WEEK_START = '2025-03-03';
export const WEEK_END = '2025-03-09';

export const TASK_TYPES: TaskTypeInfo[] = [
  { id: 'type-course', name: '课程作业', color: '#111111' },
  { id: 'type-exam', name: '考试复习', color: '#222222' },
];

export function makeTask(overrides: Partial<StatsTask> & { id: string }): StatsTask {
  return {
    title: `任务 ${overrides.id}`,
    typeId: 'type-course',
    status: 'not-started',
    weight: 1,
    createdAt: '2025-02-20T09:00:00',
    ...overrides,
  };
}

/** 本周（03-03~03-09）4 个截止任务，其中 2 个已完成。 */
export const WEEKLY_TASKS: StatsTask[] = [
  makeTask({ id: 'w1', title: '本周已完成 A', dueDate: '2025-03-04', status: 'done' }),
  makeTask({ id: 'w2', title: '本周已完成 B', dueDate: '2025-03-09', status: 'done' }),
  makeTask({ id: 'w3', title: '本周未完成（今天截止）', dueDate: '2025-03-05', status: 'in-progress' }),
  makeTask({ id: 'w4', title: '本周未完成（未来截止）', dueDate: '2025-03-08', status: 'not-started' }),
  // 上周：1 个已完成、1 个逾期未完成
  makeTask({ id: 'p1', title: '上周已完成', dueDate: '2025-02-28', status: 'done' }),
  makeTask({ id: 'p2', title: '上周逾期', dueDate: '2025-02-26', status: 'not-started' }),
  // 无截止日期
  makeTask({ id: 'n1', title: '长期任务', status: 'in-progress' }),
  // 已删除：任何统计都不应包含
  makeTask({ id: 'd1', title: '已删除任务', dueDate: '2025-03-04', deletedAt: '2025-03-04T10:00:00' }),
];
