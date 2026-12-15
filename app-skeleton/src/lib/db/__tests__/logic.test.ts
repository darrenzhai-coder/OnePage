// A1 纯逻辑自测：日期 / 依赖图 / 进度 / 校验
// 运行：node src/lib/db/selftest.ts（或单文件 node src/lib/db/__tests__/logic.test.ts）

import { test } from './harness.ts';
import assert from 'node:assert/strict';

import {
  toISODate,
  parseISODate,
  isISODate,
  addDays,
  diffDays,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  clampDate,
} from '../dates.ts';
import { findCycleIfAdded, findAllCycles, reachable, buildAdjacency } from '../graph.ts';
import type { DependencyEdge } from '../graph.ts';
import { progressFromSubtasks, resolveProgress, clampProgress } from '../progress.ts';
import {
  validateTaskInput,
  isOverdue,
  effectiveStartDate,
  effectiveEndDate,
  timeBlocksConflict,
} from '../validate.ts';
import type { TaskInput, Subtask } from '../../../../../contracts/types.ts';

const T = (p: Partial<TaskInput> & Pick<TaskInput, 'title' | 'typeId'>): TaskInput => ({
  form: 'deadline',
  weight: 1,
  skillTags: [],
  crossSemester: false,
  priority: 'medium',
  subtasks: [],
  tags: [],
  ...p,
});

/* ----------------------------- 日期 ----------------------------- */

test('日期：toISODate / parseISODate 往返一致（本地时区不偏移）', () => {
  const d = new Date(2025, 9, 20, 15, 4, 5);
  assert.equal(toISODate(d), '2025-10-20');
  const back = parseISODate('2025-10-20');
  assert.equal(back.getFullYear(), 2025);
  assert.equal(back.getMonth(), 9);
  assert.equal(back.getDate(), 20);
  assert.equal(back.getHours(), 0, '应为本地零点');
});

test('日期：isISODate 拒绝非法格式与不存在日期', () => {
  assert.equal(isISODate('2025-10-20'), true);
  assert.equal(isISODate('2025-13-01'), false, '13 月应被拒绝');
  assert.equal(isISODate('2025-02-30'), false, '2 月 30 日应被拒绝');
  assert.equal(isISODate('2025-1-1'), false, '必须零填充');
  assert.equal(isISODate(20251020), false);
});

test('日期：addDays 跨月跨年正确', () => {
  assert.equal(addDays('2025-10-31', 1), '2025-11-01');
  assert.equal(addDays('2025-12-31', 1), '2026-01-01');
  assert.equal(addDays('2025-03-01', -1), '2025-02-28');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29', '闰年');
});

test('日期：diffDays 不受夏令时影响', () => {
  // 若用毫秒差 /86400000，某些时区在夏令时切换日会出现 0.96 天
  assert.equal(diffDays('2025-03-09', '2025-03-10'), 1);
  assert.equal(diffDays('2025-10-20', '2025-10-20'), 0);
  assert.equal(diffDays('2025-10-20', '2025-10-19'), -1);
  assert.equal(diffDays('2025-01-01', '2026-01-01'), 365);
});

test('日期：周/月边界以周一为起点', () => {
  assert.equal(startOfWeek('2025-10-20'), '2025-10-20', '周一本身');
  assert.equal(endOfWeek('2025-10-20'), '2025-10-26');
  assert.equal(startOfWeek('2025-10-19'), '2025-10-13', '周日应归到上一周');
  assert.equal(startOfMonth('2025-10-20'), '2025-10-01');
  assert.equal(endOfMonth('2025-02-10'), '2025-02-28');
  assert.equal(endOfMonth('2024-02-10'), '2024-02-29');
});

test('日期：clampDate 夹紧越界值', () => {
  assert.equal(clampDate('2025-01-01', '2025-02-01', '2025-03-01'), '2025-02-01');
  assert.equal(clampDate('2025-04-01', '2025-02-01', '2025-03-01'), '2025-03-01');
  assert.equal(clampDate('2025-02-15', '2025-02-01', '2025-03-01'), '2025-02-15');
});

/* ----------------------------- 依赖环 ----------------------------- */

test('依赖：A→B→A 被识别为成环，并返回路径', () => {
  const edges: DependencyEdge[] = [
    { taskId: 'A', dependsOnId: 'B' },
    { taskId: 'B', dependsOnId: 'C' },
  ];
  // 往「C 依赖 A」加边 → A→B→C→A 闭环
  const cycle = findCycleIfAdded(edges, 'C', 'A');
  assert.notEqual(cycle, null);
  assert.ok(cycle && cycle.length >= 3, `应返回至少 3 个节点，实际 ${JSON.stringify(cycle)}`);
  assert.equal(cycle?.[0], 'C', '环应从被添加的依赖方起始');
  assert.equal(cycle?.[cycle.length - 1], 'C', '闭环应回到起点');
});

test('依赖：自依赖立即成环', () => {
  assert.deepEqual(findCycleIfAdded([], 'A', 'A'), ['A', 'A']);
});

test('依赖：正常链不成环', () => {
  const edges: DependencyEdge[] = [{ taskId: 'A', dependsOnId: 'B' }];
  assert.equal(findCycleIfAdded(edges, 'C', 'A'), null, 'C 依赖 A 合法');
});

test('依赖：重复添加同一条边不报环', () => {
  const edges: DependencyEdge[] = [{ taskId: 'A', dependsOnId: 'B' }];
  assert.equal(findCycleIfAdded(edges, 'A', 'B'), null);
});

test('依赖：菱形结构本身不是环（但反向闭合会被识别）', () => {
  // D 依赖 B、C；B、C 都依赖 A —— 这是一个合法的菱形 DAG
  const edges: DependencyEdge[] = [
    { taskId: 'D', dependsOnId: 'B' },
    { taskId: 'D', dependsOnId: 'C' },
    { taskId: 'B', dependsOnId: 'A' },
    { taskId: 'C', dependsOnId: 'A' },
  ];
  assert.equal(findAllCycles(edges).length, 0, '菱形 DAG 不应有环');

  // 新增与图无关的依赖：不成环
  assert.equal(findCycleIfAdded(edges, 'E', 'D'), null);

  // 但让 A 依赖 D 会把菱形闭合成环（A→D→B→A），必须被识别
  const closes = findCycleIfAdded(edges, 'A', 'D');
  assert.notEqual(closes, null, 'A 依赖 D 应构成环');
});

test('依赖：findAllCycles 能发现既有环', () => {
  const edges: DependencyEdge[] = [
    { taskId: 'A', dependsOnId: 'B' },
    { taskId: 'B', dependsOnId: 'A' },
  ];
  const cycles = findAllCycles(edges);
  assert.ok(cycles.length > 0);
});

test('依赖：reachable 传递可达', () => {
  const adj = buildAdjacency([
    { taskId: 'A', dependsOnId: 'B' },
    { taskId: 'B', dependsOnId: 'C' },
  ]);
  assert.equal(reachable(adj, 'A', 'C'), true);
  assert.equal(reachable(adj, 'C', 'A'), false);
  assert.equal(reachable(adj, 'A', 'A'), true);
});

/* ----------------------------- 进度 ----------------------------- */

test('进度：子任务完成比例四舍五入', () => {
  const subs: Subtask[] = [
    { id: '1', title: 'a', done: true },
    { id: '2', title: 'b', done: false },
    { id: '3', title: 'c', done: false },
  ];
  assert.equal(progressFromSubtasks(subs), 33);
  subs[1].done = true;
  assert.equal(progressFromSubtasks(subs), 67);
  subs[2].done = true;
  assert.equal(progressFromSubtasks(subs), 100);
});

test('进度：无子任务返回 null，交给手动值', () => {
  assert.equal(progressFromSubtasks([]), null);
  assert.equal(progressFromSubtasks(undefined), null);
  assert.equal(resolveProgress([], 42), 42);
});

test('进度：有子任务时自动值优先，手动覆盖优先于自动', () => {
  const subs: Subtask[] = [
    { id: '1', title: 'a', done: true },
    { id: '2', title: 'b', done: false },
  ];
  assert.equal(resolveProgress(subs, 99), 50, '自动计算应压过手动值');
  assert.equal(resolveProgress(subs, 99, true), 99, '显式手动覆盖应生效');
});

test('进度：clampProgress 夹在 0~100 且为整数', () => {
  assert.equal(clampProgress(-5), 0);
  assert.equal(clampProgress(105), 100);
  assert.equal(clampProgress(33.6), 34);
  assert.equal(clampProgress(Number.NaN), 0);
});

/* ----------------------------- 校验 ----------------------------- */

test('校验：截止型必须填截止时间', () => {
  const issues = validateTaskInput(T({ title: '作业', typeId: 'tt' }));
  assert.ok(issues.some((i) => i.field === 'dueDate'));

  const ok = validateTaskInput(T({ title: '作业', typeId: 'tt', dueDate: '2025-10-20' }));
  assert.deepEqual(ok, []);
});

test('校验：时间块型必须填开始+结束，且结束不早于开始', () => {
  const missing = validateTaskInput(T({ title: '课', typeId: 'tt', form: 'time-block' }));
  assert.ok(missing.some((i) => i.field === 'startDate'));
  assert.ok(missing.some((i) => i.field === 'endDate'));

  const reversed = validateTaskInput(
    T({ title: '课', typeId: 'tt', form: 'time-block', startDate: '2025-10-21', endDate: '2025-10-20' }),
  );
  assert.ok(reversed.some((i) => i.field === 'endDate'));

  const ok = validateTaskInput(
    T({ title: '课', typeId: 'tt', form: 'time-block', startDate: '2025-10-20', endDate: '2025-10-20' }),
  );
  assert.deepEqual(ok, []);
});

test('校验：长期型需「重复规则」或「跨学期」至少一项', () => {
  const base = { title: '长期', typeId: 'tt', form: 'long-term' as const, startDate: '2025-09-01', dueDate: '2026-01-01' };
  const neither = validateTaskInput(T(base));
  assert.ok(neither.some((i) => i.field === 'repeatRule'));

  assert.deepEqual(validateTaskInput(T({ ...base, repeatRule: 'daily' })), []);
  assert.deepEqual(validateTaskInput(T({ ...base, crossSemester: true })), []);
});

test('校验：开始不得晚于截止（非时间块型）', () => {
  const issues = validateTaskInput(
    T({ title: 'x', typeId: 'tt', startDate: '2025-10-25', dueDate: '2025-10-20' }),
  );
  assert.ok(issues.some((i) => i.field === 'dueDate'));
});

test('校验：投入权重范围 0.5~2.0', () => {
  const low = validateTaskInput(T({ title: 'x', typeId: 'tt', dueDate: '2025-10-20', weight: 0.4 }));
  assert.ok(low.some((i) => i.field === 'weight'));
  assert.deepEqual(validateTaskInput(T({ title: 'x', typeId: 'tt', dueDate: '2025-10-20', weight: 1.5 })), []);
});

test('校验：标题为空与非法日期格式被拦', () => {
  const issues = validateTaskInput(T({ title: '   ', typeId: 'tt', dueDate: '2025/10/20' }));
  assert.ok(issues.some((i) => i.field === 'title'));
  assert.ok(issues.some((i) => i.field === 'dueDate'));
});

test('校验：isOverdue 只认未完成且已过期', () => {
  const today = '2025-10-20';
  assert.equal(isOverdue({ form: 'deadline', status: 'in-progress', dueDate: '2025-10-19' }, today), true);
  assert.equal(isOverdue({ form: 'deadline', status: 'done', dueDate: '2025-10-19' }, today), false);
  assert.equal(isOverdue({ form: 'deadline', status: 'not-started', dueDate: '2025-10-20' }, today), false);
  assert.equal(isOverdue({ form: 'deadline', status: 'not-started', dueDate: '2025-10-21' }, today), false);
  // 时间块型看结束时间
  assert.equal(
    isOverdue({ form: 'time-block', status: 'not-started', endDate: '2025-10-19' }, today),
    true,
  );
});

test('校验：甘特左右端推算符合 F1.2', () => {
  // 截止型无开始时间：左端 = 截止 − 计划时长（默认 1 天）
  assert.equal(effectiveStartDate({ form: 'deadline', dueDate: '2025-10-20' }), '2025-10-19');
  assert.equal(
    effectiveStartDate({ form: 'deadline', dueDate: '2025-10-20', planMinutes: 4320 }),
    '2025-10-17',
    '3 天计划时长',
  );
  // 时间块型右端 = 结束时间
  assert.equal(effectiveEndDate({ form: 'time-block', endDate: '2025-10-22' }), '2025-10-22');
  // 截止型右端 = 截止时间
  assert.equal(effectiveEndDate({ form: 'deadline', dueDate: '2025-10-20' }), '2025-10-20');
});

test('校验：时间块冲突检测', () => {
  assert.equal(
    timeBlocksConflict({ startDate: '2025-10-20', endDate: '2025-10-21' }, { startDate: '2025-10-21', endDate: '2025-10-22' }),
    true,
  );
  assert.equal(
    timeBlocksConflict({ startDate: '2025-10-20', endDate: '2025-10-20' }, { startDate: '2025-10-21', endDate: '2025-10-21' }),
    false,
  );
  assert.equal(timeBlocksConflict({ startDate: '2025-10-20' }, { startDate: '2025-10-20' }), false, '缺字段不算冲突');
});
