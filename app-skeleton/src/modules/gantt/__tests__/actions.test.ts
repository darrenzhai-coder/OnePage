// A3-1「甘特空白处拖拽新建」落库自测：真实 SQLite + 真实 repository
// 覆盖任务书 A3-1 的第三种创建入口，以及 A2-2 第 5 步「拖出新任务后出现在甘特」。

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import { createMigratedDb, seedTaskType } from '../../../lib/db/__tests__/sqlite-executor.ts';
import { createTaskRepo } from '../../../lib/db/repositories/task-repo.ts';
import { createTaskTypeRepo } from '../../../lib/db/repositories/aux-repos.ts';
import { createTaskInRange, ensureTaskTypeId, normalizeRange, taskInputFromRange } from '../actions.ts';
import type { TaskWritePort } from '../actions.ts';

interface Harness {
  port: TaskWritePort;
  count: () => Promise<number>;
  close: () => void;
}

function setup(withType: boolean): Harness {
  const db = createMigratedDb();
  // 迁移 004 会兜底注入 default-type；本文件用例需要「无类型 / 仅 tt」前提，
  // 显式清空以复原前提（ensureTaskTypeId 的无类型兜底分支仍由下方用例覆盖）。
  db.raw.prepare('DELETE FROM task_types').run();
  if (withType) seedTaskType(db.raw, 'tt', '课程作业');
  const tasks = createTaskRepo(db.exec);
  return {
    port: { tasks, taskTypes: createTaskTypeRepo(db.exec) },
    count: () => tasks.count(),
    close: db.close,
  };
}

test('空白拖拽新建：区间落库为截止型任务，且按范围查得到', async () => {
  const { port, close } = setup(true);
  try {
    const { task } = await createTaskInRange(port, { typeId: 'tt', start: '2025-10-20', end: '2025-10-22' });
    assert.equal(task.title, '新任务');
    assert.equal(task.form, 'deadline');
    assert.equal(task.typeId, 'tt');
    assert.equal(task.startDate, '2025-10-20');
    assert.equal(task.dueDate, '2025-10-22');
    assert.equal(task.status, 'not-started');
    assert.equal(task.progress, 0);

    const inRange = await port.tasks.listByRange('2025-10-01', '2025-10-31');
    assert.deepEqual(inRange.map((t) => t.id), [task.id], '甘特按范围取数应能看到它');
  } finally {
    close();
  }
});

test('空白拖拽新建：数据库没有类型时自动建「默认类型」（首启可用）', async () => {
  const { port, close } = setup(false);
  try {
    const typesBefore = await port.taskTypes.list();
    assert.equal(typesBefore.length, 0);

    const { task, typeId } = await createTaskInRange(port, { start: '2025-10-20', end: '2025-10-20' });
    assert.ok(typeId.length > 0);
    assert.equal(task.typeId, typeId);

    const typesAfter = await port.taskTypes.list();
    assert.equal(typesAfter.length, 1);
    assert.equal(typesAfter[0].name, '默认类型');
  } finally {
    close();
  }
});

test('空白拖拽新建：没传 typeId 时退回已有类型，不会新建重复类型', async () => {
  const { port, close } = setup(true);
  try {
    const typeId = await ensureTaskTypeId(port);
    assert.equal(typeId, 'tt');

    await createTaskInRange(port, { start: '2025-10-20', end: '2025-10-21' });
    await createTaskInRange(port, { start: '2025-11-01', end: '2025-11-02' });
    const types = await port.taskTypes.list();
    assert.equal(types.length, 1, '两个任务应共用一个类型');
  } finally {
    close();
  }
});

test('空白拖拽新建：起止颠倒自动交换，不产生非法数据', async () => {
  assert.deepEqual(normalizeRange('2025-10-22', '2025-10-20'), { start: '2025-10-20', end: '2025-10-22' });

  const input = taskInputFromRange({ typeId: 'tt', start: '2025-10-25', end: '2025-10-21' }, 'tt');
  assert.equal(input.startDate, '2025-10-21');
  assert.equal(input.dueDate, '2025-10-25');
  assert.equal(input.form, 'deadline');
});

test('空白拖拽新建：非法区间被数据层校验拦下（不静默写库）', async () => {
  const { port, count, close } = setup(true);
  try {
    const input = taskInputFromRange({ typeId: 'tt', start: '2025-10-20', end: '2025-10-20' }, 'tt');
    // 故意改成「截止早于开始」，模拟绕过 actions 的调用方
    await assert.rejects(() => port.tasks.create({ ...input, startDate: '2025-10-25', dueDate: '2025-10-20' }));
    assert.equal(await count(), 0, '校验失败不应留下半条数据');
  } finally {
    close();
  }
});
