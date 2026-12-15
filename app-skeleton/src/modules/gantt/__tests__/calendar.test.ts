// A2 F1.4「周历 / 月历视图」布局自测

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import type { Task } from '../../../../../contracts/types.ts';
import {
  buildCalendar,
  buildMonthGrid,
  buildWeekGrid,
  CALENDAR_HEADERS,
  layoutCell,
  taskDayRange,
  tasksOnDate,
} from '../calendar.ts';

function mkTask(p: Partial<Task> & Pick<Task, 'id' | 'title' | 'typeId'>): Task {
  return {
    form: 'deadline',
    weight: 1,
    skillTags: [],
    settled: false,
    crossSemester: false,
    carryover: 'normal',
    status: 'not-started',
    priority: 'medium',
    progress: 0,
    subtasks: [],
    tags: [],
    createdAt: '2025-10-01T00:00:00',
    updatedAt: '2025-10-01T00:00:00',
    ...p,
  };
}

const TODAY = '2025-10-21';

test('周历：周一为起点，7 个格子且全部属于本周', () => {
  const grid = buildWeekGrid('2025-10-22', [], TODAY);
  assert.equal(grid.kind, 'week');
  assert.equal(grid.start, '2025-10-20', '周一');
  assert.equal(grid.end, '2025-10-26', '周日');
  assert.equal(grid.weeks.length, 1);
  assert.equal(grid.weeks[0].length, 7);
  assert.ok(grid.weeks[0].every((c) => c.inRange));
  assert.deepEqual(
    grid.weeks[0].map((c) => c.weekday),
    [1, 2, 3, 4, 5, 6, 7],
  );
  assert.equal(grid.weeks[0][1].today, true, '10-21 是今天');
});

test('月历：固定 6 行 × 7 列，覆盖整月并标出相邻月', () => {
  const grid = buildMonthGrid('2025-10-20', [], TODAY);
  assert.equal(grid.start, '2025-09-29', '10-01 是周三，网格从 09-29 周一起');
  assert.equal(grid.end, grid.weeks.flat()[41].date);
  assert.equal(grid.weeks.length, 6);
  assert.ok(grid.weeks.every((w) => w.length === 7));

  const cells = grid.weeks.flat();
  assert.equal(cells.length, 42);
  const inMonth = cells.filter((c) => c.inRange);
  assert.equal(inMonth.length, 31, '2025 年 10 月 31 天');
  assert.equal(inMonth[0].date, '2025-10-01');
  assert.equal(inMonth[inMonth.length - 1].date, '2025-10-31');
  assert.deepEqual(grid.headers, CALENDAR_HEADERS);
});

test('月历：任务按有效起止摊到每一天（跨天任务出现在多个格子）', () => {
  const task = mkTask({
    id: 't1',
    title: '写报告',
    typeId: 'tt',
    startDate: '2025-10-20',
    dueDate: '2025-10-22',
  });
  const grid = buildMonthGrid('2025-10-20', [task], TODAY);
  const cells = grid.weeks.flat().filter((c) => c.tasks.some((t) => t.id === 't1'));
  assert.deepEqual(
    cells.map((c) => c.date),
    ['2025-10-20', '2025-10-21', '2025-10-22'],
  );
  assert.equal(grid.taskCount, 1);
});

test('月历：只在网格外的任务不出现，且不计入命中数', () => {
  const inside = mkTask({ id: 'in', title: '本月', typeId: 'tt', dueDate: '2025-10-05' });
  const outside = mkTask({ id: 'out', title: '下月', typeId: 'tt', dueDate: '2026-01-05' });
  const grid = buildMonthGrid('2025-10-20', [inside, outside], TODAY);
  assert.equal(grid.taskCount, 1);
  assert.deepEqual(
    tasksOnDate([inside, outside], '2025-10-05').map((t) => t.id),
    ['in'],
  );
  assert.equal(
    grid.weeks.flat().some((c) => c.tasks.some((t) => t.id === 'out')),
    false,
    '网格外的任务不进入任何格子',
  );
});

test('日历：截止型无开始时间时按「截止 − 计划时长」占位（与甘特一致）', () => {
  const task = mkTask({ id: 't1', title: '作业', typeId: 'tt', dueDate: '2025-10-22', planMinutes: 4320 });
  assert.deepEqual(taskDayRange(task), { start: '2025-10-19', end: '2025-10-22' });
  assert.equal(tasksOnDate([task], '2025-10-20').length, 1);
  assert.equal(tasksOnDate([task], '2025-10-18').length, 0);
});

test('日历：时间块优先、再按优先级排序', () => {
  const low = mkTask({ id: 'low', title: '低', typeId: 'tt', dueDate: '2025-10-21', priority: 'low' });
  const high = mkTask({ id: 'high', title: '高', typeId: 'tt', dueDate: '2025-10-21', priority: 'high' });
  const block = mkTask({
    id: 'block',
    title: '上课',
    typeId: 'tt',
    form: 'time-block',
    startDate: '2025-10-21',
    endDate: '2025-10-21',
  });
  const list = tasksOnDate([low, high, block], '2025-10-21');
  assert.deepEqual(list.map((t) => t.id), ['block', 'high', 'low']);
});

test('日历：格子内超过上限折叠为 +N', () => {
  const tasks = ['a', 'b', 'c', 'd'].map((k) =>
    mkTask({ id: k, title: k, typeId: 'tt', dueDate: '2025-10-21' }),
  );
  const layout = layoutCell(tasks);
  assert.equal(layout.visible.length, 3);
  assert.equal(layout.hiddenCount, 1);
  assert.equal(layoutCell(tasks, 5).hiddenCount, 0);
});

test('日历：buildCalendar 按 kind 分派', () => {
  assert.equal(buildCalendar('week', '2025-10-22', [], TODAY).kind, 'week');
  assert.equal(buildCalendar('month', '2025-10-22', [], TODAY).kind, 'month');
});
