// A2 甘特内核自测：坐标换算 / 吸附 / 刻度 / 布局 / 命中测试
// 运行：node src/lib/db/selftest.ts（已包含本文件）

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import {
  rangeFor,
  createScale,
  dateToX,
  xToDate,
  snapDelta,
  snapStepDays,
  buildTicks,
  overlapsRange,
  VIEW_MODES,
} from '../scale.ts';
import type { ViewMode } from '../scale.ts';
import {
  buildLanes,
  layoutBars,
  layoutBands,
  conflictTaskIds,
  hitTestBand,
  hitTestBar,
  hitTestZone,
  hitTestLane,
  orderTypesByPreference,
  rectToDateRange,
  todayLineX,
  barGeometry,
  LANE_HEIGHT,
  LANE_GAP,
  BAR_HEIGHT,
} from '../layout.ts';
import type { Task, TaskType } from '../../../../../contracts/types.ts';
import { applyFilters, EMPTY_FILTERS } from '../filters.ts';

const TYPES: TaskType[] = [
  { id: 'tt-a', name: '作业', color: '#4b7bec', typeCoefficient: 1.1 },
  { id: 'tt-b', name: '考试', color: '#e74c3c', typeCoefficient: 1.3 },
  { id: 'tt-c', name: '社团', color: '#8e44ad', typeCoefficient: 0.9 },
];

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

/* ----------------------------- 可视范围 ----------------------------- */

test('范围：日视图为 7 天窗口', () => {
  const r = rangeFor('day', '2025-10-20');
  assert.equal(r.start, '2025-10-17');
  assert.equal(r.end, '2025-10-23');
});

test('范围：周视图以周一为锚，向前 2 周向后 3 周（共 6 周 42 天）', () => {
  const r = rangeFor('week', '2025-10-20'); // 周一
  assert.equal(r.start, '2025-10-06');
  assert.equal(r.end, '2025-11-16');
  const s = createScale('week', '2025-10-20');
  assert.equal(s.totalDays, 42);
});

test('范围：月视图跨 6 个自然月', () => {
  const r = rangeFor('month', '2025-10-20');
  assert.equal(r.start, '2025-09-01', '向前 1 个月的头一天');
  assert.equal(r.end, '2026-02-28', '向后 4 个月末');
});

test('范围：学期视图优先用传入学期起止', () => {
  const r = rangeFor('semester', '2025-10-20', {
    semesterStart: '2025-09-01',
    semesterEnd: '2026-01-18',
  });
  assert.equal(r.start, '2025-09-01');
  assert.equal(r.end, '2026-01-18');
});

test('范围：学期视图无学期数据时前后各 70 天', () => {
  const r = rangeFor('semester', '2025-10-20');
  assert.equal(r.start, '2025-08-11');
  assert.equal(r.end, '2025-12-29');
});

/* ----------------------------- 比例尺 ----------------------------- */

test('比例尺：四档都能建立，宽度与天数一致', () => {
  for (const mode of VIEW_MODES) {
    const s = createScale(mode, '2025-10-20');
    assert.ok(s.totalDays > 0, `${mode} 应有天数`);
    assert.ok(s.width > 0, `${mode} 应有宽度`);
    assert.equal(Math.round(s.width), Math.round(s.totalDays * s.pxPerDay), `${mode} 宽度=天数×密度`);
  }
});

test('比例尺：学期档给定视口宽度时铺满', () => {
  const s = createScale('semester', '2025-10-20', {
    semesterStart: '2025-09-01',
    semesterEnd: '2026-01-18',
    viewportWidth: 1400,
  });
  assert.ok(Math.abs(s.width - 1400) <= 1, `宽度应贴齐视口，实际 ${s.width}`);
});

test('比例尺：日期与像素互转一致', () => {
  const s = createScale('week', '2025-10-20');
  const x = dateToX(s, '2025-10-22');
  assert.equal(x, 16 * s.pxPerDay, '10-06 起算第 16 天');
  assert.equal(xToDate(s, x), '2025-10-22');
  assert.equal(xToDate(s, 0), s.start);
});

test('比例尺：负向像素按 floor 落到范围起点之前一天', () => {
  const s = createScale('week', '2025-10-20');
  assert.equal(xToDate(s, -s.pxPerDay * 2), '2025-10-04');
});

/* ----------------------------- 吸附 ----------------------------- */

test('吸附：日/周视图粒度 0.5 天，月/学期为 1 天', () => {
  assert.equal(snapStepDays('day'), 0.5);
  assert.equal(snapStepDays('week'), 0.5);
  assert.equal(snapStepDays('month'), 1);
  assert.equal(snapStepDays('semester'), 1);
});

test('吸附：0.5 天粒度按最近刻度取整', () => {
  assert.equal(snapDelta(0.2, 'week'), 0);
  assert.equal(snapDelta(0.3, 'week'), 0.5);
  assert.equal(snapDelta(0.7, 'week'), 0.5);
  assert.equal(snapDelta(0.8, 'week'), 1);
  assert.equal(snapDelta(-0.3, 'week'), -0.5);
  assert.equal(snapDelta(2.4, 'week'), 2.5);
});

test('吸附：1 天粒度把半天并入整天', () => {
  assert.equal(snapDelta(0.4, 'month'), 0);
  assert.equal(snapDelta(0.5, 'month'), 1);
  assert.equal(snapDelta(1.4, 'month'), 1);
  assert.equal(snapDelta(-0.6, 'month'), -1);
});

/* ----------------------------- 刻度 ----------------------------- */

test('刻度：日视图每天一个主刻度', () => {
  const s = createScale('day', '2025-10-20');
  const ticks = buildTicks(s);
  assert.equal(ticks.length, s.totalDays);
  assert.ok(ticks.every((t) => t.major));
  assert.ok(ticks[0].label.includes('周'), '标签应带星期');
});

test('刻度：周视图只有周一为主刻度', () => {
  const s = createScale('week', '2025-10-20');
  const ticks = buildTicks(s);
  const majors = ticks.filter((t) => t.major);
  assert.equal(majors.length, Math.ceil(s.totalDays / 7));
  for (const t of majors) {
    assert.equal(t.label !== '', true);
  }
});

test('刻度：月视图每个自然月一个主刻度，宽度合计等于总宽', () => {
  const s = createScale('month', '2025-10-20');
  const ticks = buildTicks(s);
  assert.ok(ticks.length >= 6, `应有约 6 个月刻度，实际 ${ticks.length}`);
  const sum = ticks.reduce((acc, t) => acc + t.width, 0);
  assert.ok(Math.abs(sum - s.width) < 1e-6, `刻度宽度合计应等于画布宽，diff=${sum - s.width}`);
});

/* ----------------------------- 任务条几何 ----------------------------- */

test('几何：截止型无开始时间时左端 = 截止 − 计划时长', () => {
  const s = createScale('week', '2025-10-20');
  const g = barGeometry(s, { form: 'deadline', dueDate: '2025-10-22', planMinutes: 4320 });
  assert.equal(g.startDate, '2025-10-19', '3 天计划时长');
  assert.equal(g.endDate, '2025-10-22');
  // 含结束当天，4 天宽
  assert.equal(g.w, s.pxPerDay * 4);
});

test('几何：单日任务宽度为一个像素日', () => {
  const s = createScale('week', '2025-10-20');
  const g = barGeometry(s, { form: 'deadline', startDate: '2025-10-21', dueDate: '2025-10-21' });
  assert.equal(g.w, s.pxPerDay);
});

test('几何：时间块型右端取结束时间', () => {
  const s = createScale('week', '2025-10-20');
  const g = barGeometry(s, { form: 'time-block', startDate: '2025-10-21', endDate: '2025-10-23' });
  assert.equal(g.endDate, '2025-10-23');
  assert.equal(g.w, s.pxPerDay * 3);
});

/* ----------------------------- 泳道与布局 ----------------------------- */

test('泳道：只为有任务的类型建泳道，并依次排布 y', () => {
  const tasks = [
    mkTask({ id: 't1', title: 'a', typeId: 'tt-a', dueDate: '2025-10-20' }),
    mkTask({ id: 't2', title: 'b', typeId: 'tt-b', dueDate: '2025-10-20' }),
  ];
  const lanes = buildLanes(TYPES, tasks);
  assert.equal(lanes.length, 2, 'tt-c 无任务，不应出泳道');
  assert.equal(lanes[0].typeId, 'tt-a');
  assert.equal(lanes[0].y, 0);
  assert.equal(lanes[1].y, LANE_HEIGHT + LANE_GAP);
});

test('泳道：无任务时退回全部类型，避免空白画布', () => {
  const lanes = buildLanes(TYPES, []);
  assert.equal(lanes.length, TYPES.length);
});

test('布局：范围外的任务不生成 bar（只渲染可视范围）', () => {
  const s = createScale('day', '2025-10-20');
  const tasks = [
    mkTask({ id: 'in', title: '范围内', typeId: 'tt-a', dueDate: '2025-10-20' }),
    mkTask({ id: 'out', title: '范围外', typeId: 'tt-a', dueDate: '2025-12-20' }),
  ];
  const lanes = buildLanes(TYPES, tasks);
  const bars = layoutBars(tasks, lanes, s, { today: '2025-10-20' });
  assert.equal(bars.length, 1);
  assert.equal(bars[0].taskId, 'in');
});

test('布局：逾期与高优先级被正确标记', () => {
  const s = createScale('week', '2025-10-20');
  const tasks = [
    mkTask({ id: 'late', title: '逾期', typeId: 'tt-a', dueDate: '2025-10-10', priority: 'high' }),
    mkTask({ id: 'done', title: '已完成', typeId: 'tt-a', dueDate: '2025-10-10', status: 'done', priority: 'high' }),
  ];
  const lanes = buildLanes(TYPES, tasks);
  const bars = layoutBars(tasks, lanes, s, { today: '2025-10-20' });
  const late = bars.find((b) => b.taskId === 'late');
  const done = bars.find((b) => b.taskId === 'done');
  assert.equal(late?.overdue, true);
  assert.equal(late?.highPriority, true);
  assert.equal(done?.overdue, false, '已完成不算逾期');
});

test('布局：时间块型标为锁定块', () => {
  const s = createScale('week', '2025-10-20');
  const tasks = [
    mkTask({ id: 'tb', title: '上课', typeId: 'tt-a', form: 'time-block', startDate: '2025-10-20', endDate: '2025-10-20' }),
  ];
  const lanes = buildLanes(TYPES, tasks);
  const bars = layoutBars(tasks, lanes, s, { today: '2025-10-20' });
  assert.equal(bars[0].locked, true);
});

test('布局：bar 的 y 在泳道内垂直居中', () => {
  const s = createScale('week', '2025-10-20');
  const tasks = [mkTask({ id: 't', title: 'x', typeId: 'tt-a', dueDate: '2025-10-20' })];
  const lanes = buildLanes(TYPES, tasks);
  const bars = layoutBars(tasks, lanes, s, { today: '2025-10-20' });
  assert.equal(bars[0].y, (LANE_HEIGHT - BAR_HEIGHT) / 2);
});

/* ----------------------------- 命中测试 ----------------------------- */

test('命中：点在条内命中，点在外不命中', () => {
  const s = createScale('week', '2025-10-20');
  const tasks = [mkTask({ id: 't', title: 'x', typeId: 'tt-a', dueDate: '2025-10-22', planMinutes: 2880 })];
  const lanes = buildLanes(TYPES, tasks);
  const bars = layoutBars(tasks, lanes, s, { today: '2025-10-20' });
  const b = bars[0];
  assert.equal(hitTestBar(bars, b.x + b.w / 2, b.y + b.h / 2)?.taskId, 't');
  assert.equal(hitTestBar(bars, b.x + b.w + 100, b.y), null);
});

test('命中：端点区域判定，锁定块一律 middle', () => {
  const s = createScale('week', '2025-10-20');
  const tasks = [
    mkTask({ id: 'free', title: '可拉伸', typeId: 'tt-a', startDate: '2025-10-20', dueDate: '2025-10-25' }),
    mkTask({ id: 'locked', title: '锁定', typeId: 'tt-a', form: 'time-block', startDate: '2025-10-20', endDate: '2025-10-25' }),
  ];
  const lanes = buildLanes(TYPES, tasks);
  const bars = layoutBars(tasks, lanes, s, { today: '2025-10-20' });
  const free = bars.find((b) => b.taskId === 'free')!;
  const locked = bars.find((b) => b.taskId === 'locked')!;

  assert.equal(hitTestZone(free, free.x + 1), 'start');
  assert.equal(hitTestZone(free, free.x + free.w - 1), 'end');
  assert.equal(hitTestZone(free, free.x + free.w / 2), 'middle');
  assert.equal(hitTestZone(locked, locked.x + 1), 'middle', '时间块不可拉伸');
});

test('命中：泳道判定与空白拖拽建区间的日期换算', () => {
  const s = createScale('week', '2025-10-20');
  const lanes = buildLanes(TYPES, []);
  assert.equal(hitTestLane(lanes, 0)?.index, 0);
  assert.equal(hitTestLane(lanes, LANE_HEIGHT + LANE_GAP + 1)?.index, 1);
  assert.equal(hitTestLane(lanes, 99999), null);

  const range = rectToDateRange(s, 0, s.pxPerDay * 3);
  assert.equal(range.start, s.start);
  assert.equal(range.end, dateToX(s, range.start) === 0 ? '2025-10-08' : range.end);
});

/* ----------------------------- 今日线 ----------------------------- */

test('今日线：范围内给出 x，范围外返回 null', () => {
  const s = createScale('week', '2025-10-20');
  const x = todayLineX(s, '2025-10-20');
  assert.equal(x, 14 * s.pxPerDay);
  assert.equal(todayLineX(s, '2027-01-01'), null);
  assert.equal(todayLineX(s, '2020-01-01'), null);
});

test('相交判定：overlapsRange 覆盖跨界与单点任务', () => {
  const s = createScale('week', '2025-10-20');
  assert.equal(overlapsRange('2025-10-01', '2025-10-10', s), true);
  assert.equal(overlapsRange('2025-12-01', '2025-12-02', s), false);
  assert.equal(overlapsRange(undefined, '2025-10-10', s), true, '只有截止时间的任务');
});

/* ----------------------------- 筛选 ----------------------------- */

test('筛选：按类型 / 状态 / 关键词，且条件之间为 AND', () => {
  const tasks = [
    mkTask({ id: 'a', title: '数据结构作业', typeId: 'tt-a', dueDate: '2025-10-20' }),
    mkTask({ id: 'b', title: '英语演讲', typeId: 'tt-b', dueDate: '2025-10-21', notes: '含数据结构术语' }),
    mkTask({ id: 'c', title: '社团海报', typeId: 'tt-c', dueDate: '2025-10-22', tags: ['设计'], status: 'done' }),
  ];

  assert.equal(applyFilters(tasks, EMPTY_FILTERS).length, 3, '无条件时全返回');
  assert.deepEqual(applyFilters(tasks, { ...EMPTY_FILTERS, typeIds: ['tt-a'] }).map((t) => t.id), ['a']);
  assert.deepEqual(
    applyFilters(tasks, { ...EMPTY_FILTERS, statuses: ['done'] }).map((t) => t.id),
    ['c'],
  );
  assert.deepEqual(
    applyFilters(tasks, { ...EMPTY_FILTERS, keyword: '数据结构' }).map((t) => t.id),
    ['a', 'b'],
    '标题与备注都要命中',
  );
  assert.deepEqual(
    applyFilters(tasks, { ...EMPTY_FILTERS, keyword: '设计' }).map((t) => t.id),
    ['c'],
    '标签命中',
  );
  assert.deepEqual(
    applyFilters(tasks, { ...EMPTY_FILTERS, keyword: '数据结构', typeIds: ['tt-b'] }).map((t) => t.id),
    ['b'],
    '类型 + 关键词取交集',
  );
  assert.equal(applyFilters(tasks, { ...EMPTY_FILTERS, keyword: '不存在的词' }).length, 0);
});

test('筛选：关键词大小写不敏感且忽略首尾空格', () => {
  const tasks = [mkTask({ id: 'x', title: 'DataStructure Lab', typeId: 'tt-a', dueDate: '2025-10-20' })];
  assert.equal(applyFilters(tasks, { ...EMPTY_FILTERS, keyword: '  datastructure ' }).length, 1);
});

/* ----------------- 负载视图（F1.6）/ 泳道顺序（F1.4）/ 筛选补全 ----------------- */

test('负载视图：默认不画时间块条，只留底色带；可切换为同时显示', () => {
  const s = createScale('week', '2025-10-20');
  const tasks = [
    mkTask({ id: 'd', title: '作业', typeId: 'tt-a', dueDate: '2025-10-22' }),
    mkTask({ id: 'b', title: '上课', typeId: 'tt-a', form: 'time-block', startDate: '2025-10-21', endDate: '2025-10-21' }),
  ];
  const lanes = buildLanes(TYPES, tasks);

  const deadlineBars = layoutBars(tasks, lanes, s, { today: '2025-10-20', showTimeBlocks: false });
  assert.deepEqual(deadlineBars.map((b) => b.taskId), ['d'], '默认视图只画截止型');

  const bands = layoutBands(tasks, lanes, s);
  assert.deepEqual(bands.map((b) => b.taskId), ['b'], '时间块以底色带呈现');
  assert.equal(bands[0].h, LANE_HEIGHT, '底色带贯穿泳道高度');

  const loadBars = layoutBars(tasks, lanes, s, { today: '2025-10-20', showTimeBlocks: true });
  assert.deepEqual(loadBars.map((b) => b.taskId).sort(), ['b', 'd'], '负载视图两类都画');
});

test('负载视图：底色带可点击、带冲突标记（F3 冲突提示）', () => {
  const s = createScale('week', '2025-10-20');
  const tasks = [
    mkTask({ id: 'b1', title: '课1', typeId: 'tt-a', form: 'time-block', startDate: '2025-10-21', endDate: '2025-10-22' }),
    mkTask({ id: 'b2', title: '课2', typeId: 'tt-a', form: 'time-block', startDate: '2025-10-22', endDate: '2025-10-23' }),
    mkTask({ id: 'd1', title: '作业', typeId: 'tt-a', dueDate: '2025-10-22' }),
  ];
  const conflictIds = conflictTaskIds(tasks);
  assert.deepEqual([...conflictIds].sort(), ['b1', 'b2'], '只有重叠的时间块算冲突');

  const lanes = buildLanes(TYPES, tasks);
  const bands = layoutBands(tasks, lanes, s, { conflictIds });
  const b1 = bands.find((b) => b.taskId === 'b1');
  assert.ok(b1);
  assert.equal(b1.conflict, true);
  assert.equal(hitTestBand(bands, b1.x + 6, b1.y + b1.h / 2)?.taskId, 'b1', '点在 b1 内（未与 b2 重叠处）');
  assert.equal(hitTestBand(bands, 1, 1), null, '点在无任务的空白处不命中');
});

test('泳道顺序：按保存的顺序排列，未列出的类型追加在后（F1.4）', () => {
  const tasks = [
    mkTask({ id: 't1', title: 'a', typeId: 'tt-a', dueDate: '2025-10-20' }),
    mkTask({ id: 't2', title: 'b', typeId: 'tt-b', dueDate: '2025-10-20' }),
    mkTask({ id: 't3', title: 'c', typeId: 'tt-c', dueDate: '2025-10-20' }),
  ];
  const lanes = buildLanes(TYPES, tasks, ['tt-c', 'tt-a']);
  assert.deepEqual(lanes.map((l) => l.typeId), ['tt-c', 'tt-a', 'tt-b']);
  assert.deepEqual(lanes.map((l) => l.y), [0, LANE_HEIGHT + LANE_GAP, 2 * (LANE_HEIGHT + LANE_GAP)]);

  // 没有保存顺序时退回类型默认顺序
  assert.deepEqual(buildLanes(TYPES, tasks).map((l) => l.typeId), ['tt-a', 'tt-b', 'tt-c']);
  assert.deepEqual(
    orderTypesByPreference(TYPES, ['tt-b']).map((t) => t.id),
    ['tt-b', 'tt-a', 'tt-c'],
  );
});

test('筛选：逾期是派生状态（需要 today），已完成不算逾期', () => {
  const tasks = [
    mkTask({ id: 'late', title: '逾期', typeId: 'tt-a', dueDate: '2025-10-10' }),
    mkTask({ id: 'ok', title: '未到期', typeId: 'tt-a', dueDate: '2025-10-30' }),
    mkTask({ id: 'done', title: '已完成', typeId: 'tt-a', dueDate: '2025-10-10', status: 'done' }),
  ];
  assert.deepEqual(
    applyFilters(tasks, { ...EMPTY_FILTERS, statuses: ['overdue'] }, '2025-10-20').map((t) => t.id),
    ['late'],
  );
  assert.deepEqual(
    applyFilters(tasks, { ...EMPTY_FILTERS, statuses: ['overdue'] }).map((t) => t.id),
    [],
    '没有 today 时不做逾期判断（不静默给错结果）',
  );
  assert.deepEqual(
    applyFilters(tasks, { ...EMPTY_FILTERS, statuses: ['done', 'overdue'] }, '2025-10-20').map((t) => t.id),
    ['late', 'done'],
    '同一维度内取并集',
  );
});

test('筛选：按标签精确匹配（大小写不敏感、忽略首尾空格）', () => {
  const tasks = [
    mkTask({ id: 'a', title: 'x', typeId: 'tt-a', dueDate: '2025-10-20', tags: ['设计', '期末'] }),
    mkTask({ id: 'b', title: 'y', typeId: 'tt-a', dueDate: '2025-10-20', tags: ['设计稿'] }),
  ];
  assert.deepEqual(applyFilters(tasks, { ...EMPTY_FILTERS, tag: '设计' }).map((t) => t.id), ['a']);
  assert.deepEqual(applyFilters(tasks, { ...EMPTY_FILTERS, tag: ' 设计 ' }).map((t) => t.id), ['a']);
  assert.deepEqual(applyFilters(tasks, { ...EMPTY_FILTERS, tag: '设计稿' }).map((t) => t.id), ['b']);
  assert.equal(applyFilters(tasks, { ...EMPTY_FILTERS, tag: '不存在' }).length, 0);
});
