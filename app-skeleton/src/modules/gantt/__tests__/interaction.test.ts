// A2 拖拽状态机自测（SELF_TEST A2-2 的自动化证据）
// 运行：node src/lib/db/selftest.ts（已包含本文件）

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import type { Bar } from '../layout.ts';
import { createScale } from '../scale.ts';
import {
  beginBarDrag,
  beginCreateDrag,
  canDrag,
  commitBarDrag,
  ghostFor,
  isBarDrag,
  isCreateDrag,
  makeUndoEntry,
  marqueeFor,
  popUndo,
  pushUndo,
  updateDrag,
} from '../interaction.ts';
import type { Task } from '../../../../../contracts/types.ts';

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

function mkBar(p: Partial<Bar> = {}): Bar {
  return {
    taskId: 't1',
    laneIndex: 0,
    typeId: 'tt',
    x: 100,
    w: 108,
    y: 10,
    h: 22,
    color: '#4b7bec',
    progress: 0,
    overdue: false,
    highPriority: false,
    locked: false,
    status: 'in-progress',
    title: '任务',
    form: 'deadline',
    ...p,
  };
}

const SCALE = createScale('week', '2025-10-20'); // pxPerDay = 36

test('拖拽：位移跨过吸附步长才更新状态（0.5 天精度）', () => {
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', startDate: '2025-10-20', dueDate: '2025-10-22' });
  const drag = beginBarDrag('move', task, mkBar(), 200);
  assert.equal(drag.deltaPrecise, 0);

  // 0.4 天 → 吸附到 0.5 天
  const moved = updateDrag(drag, 200 + SCALE.pxPerDay * 0.4, SCALE);
  assert.ok(moved && isBarDrag(moved));
  assert.equal(moved.deltaPrecise, 0.5);
  assert.equal(moved.deltaDays, 1, '落库按整天取整（CHG-003）');

  // 位移没跨刻度 → 引用相等，调用方可跳过重绘
  const again = updateDrag(moved, 200 + SCALE.pxPerDay * 0.45, SCALE);
  assert.equal(again, moved);
});

test('拖拽：日/周视图 0.5 天吸附，月视图按天吸附', () => {
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', startDate: '2025-10-20', dueDate: '2025-10-22' });
  const weekDrag = beginBarDrag('move', task, mkBar(), 0);
  const week = updateDrag(weekDrag, SCALE.pxPerDay * 2.2, SCALE);
  assert.ok(week && isBarDrag(week));
  assert.equal(week.deltaPrecise, 2, '周视图 2.2 → 2.0');

  const monthScale = createScale('month', '2025-10-20');
  const monthDrag = beginBarDrag('move', task, mkBar(), 0);
  const month = updateDrag(monthDrag, monthScale.pxPerDay * 2.6, monthScale);
  assert.ok(month && isBarDrag(month));
  assert.equal(month.deltaPrecise, 3, '月视图 2.6 → 3');
});

test('拖拽：空白拖拽只更新 currentX，并生成选区框', () => {
  const create = beginCreateDrag('tt', 40, 44, 120);
  assert.ok(isCreateDrag(create));
  const moved = updateDrag(create, 300, SCALE);
  assert.ok(moved && isCreateDrag(moved));
  assert.equal(moved.currentX, 300);

  const marquee = marqueeFor(moved);
  assert.deepEqual(marquee, { x: 120, y: 40, w: 180, h: 44 });

  // 反向拖拽时选区仍从左侧起算
  const backward = updateDrag(create, 60, SCALE);
  assert.deepEqual(marqueeFor(backward), { x: 60, y: 40, w: 60, h: 44 });
});

test('预览：平移到预览框右移，拉端只改一端', () => {
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', startDate: '2025-10-20', dueDate: '2025-10-22' });
  const bar = mkBar();
  const move = beginBarDrag('move', task, bar, 0);
  const moving = updateDrag(move, SCALE.pxPerDay * 2, SCALE);
  const ghost = ghostFor(moving, SCALE);
  assert.equal(ghost?.x, bar.x + 2 * SCALE.pxPerDay);
  assert.equal(ghost?.w, bar.w);
  assert.match(ghost?.label ?? '', /平移 \+2 天/);

  const resizeStart = updateDrag(beginBarDrag('resize-start', task, bar, 0), SCALE.pxPerDay * 1, SCALE);
  const gs = ghostFor(resizeStart, SCALE);
  assert.equal(gs?.x, bar.x + SCALE.pxPerDay);
  assert.equal(gs?.w, bar.w - SCALE.pxPerDay);
  assert.match(gs?.label ?? '', /开始/);

  const resizeEnd = updateDrag(beginBarDrag('resize-end', task, bar, 0), SCALE.pxPerDay * 1, SCALE);
  const ge = ghostFor(resizeEnd, SCALE);
  assert.equal(ge?.x, bar.x);
  assert.equal(ge?.w, bar.w + SCALE.pxPerDay);
});

test('落库：平移同时移动起止与结束日期', () => {
  const task = mkTask({
    id: 't1',
    title: 'A',
    typeId: 'tt',
    startDate: '2025-10-20',
    dueDate: '2025-10-22',
    endDate: '2025-10-23',
  });
  const drag = updateDrag(beginBarDrag('move', task, mkBar(), 0), SCALE.pxPerDay * 2, SCALE);
  const commit = commitBarDrag(drag);
  assert.ok(commit);
  assert.deepEqual(commit.patch, { startDate: '2025-10-22', dueDate: '2025-10-24', endDate: '2025-10-25' });
  assert.equal(commit.requiresConfirm, false);
  assert.match(commit.label, /平移「A」2 天/);
});

test('落库：时间块整体平移需二次确认（F1.6）', () => {
  const task = mkTask({
    id: 'tb',
    title: '面试',
    typeId: 'tt',
    form: 'time-block',
    startDate: '2025-10-20',
    endDate: '2025-10-21',
  });
  const drag = updateDrag(beginBarDrag('move', task, mkBar({ locked: true }), 0), SCALE.pxPerDay, SCALE);
  const commit = commitBarDrag(drag);
  assert.ok(commit);
  assert.equal(commit.requiresConfirm, true);
});

test('落库：时间块不可拉伸两端（F1.6）', () => {
  const task = mkTask({
    id: 'tb',
    title: '面试',
    typeId: 'tt',
    form: 'time-block',
    startDate: '2025-10-20',
    endDate: '2025-10-21',
  });
  assert.equal(canDrag('resize-start', task), false);
  assert.equal(canDrag('resize-end', task), false);
  assert.equal(canDrag('move', task), true);

  const drag = updateDrag(beginBarDrag('resize-end', task, mkBar({ locked: true }), 0), SCALE.pxPerDay, SCALE);
  assert.equal(commitBarDrag(drag), null, '时间块拉端一律不写库');
});

test('落库：拉端不会越过另一端（开始 ≤ 结束）', () => {
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', startDate: '2025-10-20', dueDate: '2025-10-22' });

  const growStart = updateDrag(beginBarDrag('resize-start', task, mkBar(), 0), SCALE.pxPerDay * 10, SCALE);
  assert.deepEqual(commitBarDrag(growStart)?.patch, { startDate: '2025-10-22' }, '最多夹到截止日');

  const shrinkEnd = updateDrag(beginBarDrag('resize-end', task, mkBar(), 0), -SCALE.pxPerDay * 10, SCALE);
  assert.deepEqual(commitBarDrag(shrinkEnd)?.patch, { dueDate: '2025-10-20' }, '最多夹到开始日');
});

test('落库：只有截止日的任务，右端按「截止 − 计划时长」夹取（不会拉不动）', () => {
  // 有效开始 = 截止 − 1 天 = 10-21
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', dueDate: '2025-10-22', planMinutes: 1440 });

  const back = updateDrag(beginBarDrag('resize-end', task, mkBar(), 300), 300 - SCALE.pxPerDay * 2, SCALE);
  assert.deepEqual(commitBarDrag(back)?.patch, { dueDate: '2025-10-21' }, '最多收到有效开始日');

  const forward = updateDrag(beginBarDrag('resize-end', task, mkBar(), 300), 300 + SCALE.pxPerDay * 2, SCALE);
  assert.deepEqual(commitBarDrag(forward)?.patch, { dueDate: '2025-10-24' }, '往右正常放大');
});

test('落库：拉左端不会越过有效结束日', () => {
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', dueDate: '2025-10-22' }); // 有效开始 10-21
  const drag = updateDrag(beginBarDrag('resize-start', task, mkBar(), 0), SCALE.pxPerDay * 3, SCALE);
  assert.deepEqual(commitBarDrag(drag)?.patch, { startDate: '2025-10-22' }, '最多夹到有效结束日');
});

test('落库：位移为 0 或状态为空时不写库', () => {
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', startDate: '2025-10-20', dueDate: '2025-10-22' });
  assert.equal(commitBarDrag(beginBarDrag('move', task, mkBar(), 0)), null);
  assert.equal(commitBarDrag(null), null);
});

test('撤销栈：记录还原补丁、支持出栈与容量上限', () => {
  const task = mkTask({ id: 't1', title: 'A', typeId: 'tt', startDate: '2025-10-20', dueDate: '2025-10-22' });
  const drag = updateDrag(beginBarDrag('move', task, mkBar(), 0), SCALE.pxPerDay * 2, SCALE);
  const commit = commitBarDrag(drag);
  assert.ok(commit);

  const entry = makeUndoEntry(task, commit);
  assert.deepEqual(entry.before, { startDate: '2025-10-20', dueDate: '2025-10-22', endDate: undefined });
  assert.deepEqual(entry.after, commit.patch);

  let stack = pushUndo([], entry);
  stack = pushUndo(stack, { ...entry, label: '第二次' });
  stack = pushUndo(stack, { ...entry, label: '第三次' }, 2);
  assert.equal(stack.length, 2, '超过上限丢最旧的');
  assert.equal(stack[1].label, '第三次');

  const [top, rest] = popUndo(stack);
  assert.equal(top?.label, '第三次');
  assert.equal(rest.length, 1);

  const [empty, stillEmpty] = popUndo([]);
  assert.equal(empty, null);
  assert.deepEqual(stillEmpty, []);
});
