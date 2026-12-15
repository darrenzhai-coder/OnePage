// A1 性能自测：1000 条任务的写入与范围查询
// 任务书 A1 验收：1000 条任务查询与列表加载 < 1s；批量写入用事务且无锁错误。
// 注意：本机（Node + node:sqlite）数字仅作回归基线；正式验收数字记录在 SELF_TEST.md，
// 并需在目标机（Tauri + sqlx）复测。

import { test } from './harness.ts';
import assert from 'node:assert/strict';

import { createMigratedDb, timeIt, seedDemoTaskTypes } from './sqlite-executor.ts';
import { createTaskRepo } from '../repositories/task-repo.ts';
import { buildLargeDataset } from '../../../../fixtures/demo-data.ts';

/** 建库 + 预置演示任务类型（buildLargeDataset 会引用这些 type id） */
function setup() {
  const db = createMigratedDb();
  seedDemoTaskTypes(db.raw);
  return { exec: db.exec, raw: db.raw, tasks: createTaskRepo(db.exec), close: db.close };
}

test('性能：1000 条任务批量写入（单事务）在 5s 内完成', async () => {
  const { tasks, close } = setup();
  try {
    const inputs = buildLargeDataset(1000);

    const { value, ms } = await timeIt(() => tasks.createMany(inputs));
    assert.equal(value.length, 1000);
    console.log(`    [perf] createMany(1000) = ${ms.toFixed(1)}ms`);
    assert.ok(ms < 5000, `批量写入 ${Math.round(ms)}ms，超出 5s 预算`);
    assert.equal(await tasks.count(), 1000);
  } finally {
    close();
  }
});

test('性能：1000 条任务下按范围查询 < 1s（验收项）', async () => {
  const { tasks, close } = setup();
  try {
    await tasks.createMany(buildLargeDataset(1000));

    const { value, ms } = await timeIt(() => tasks.listByRange('2025-10-01', '2025-10-31'));
    assert.ok(value.length > 0, '范围内应有数据');
    console.log(`    [perf] listByRange(1 个月窗口) = ${ms.toFixed(1)}ms，命中 ${value.length} 条`);
    assert.ok(ms < 1000, `范围查询 ${Math.round(ms)}ms，超出 1s 验收线`);
  } finally {
    close();
  }
});

test('性能：全量列表与关键词查询 < 1s', async () => {
  const { tasks, close } = setup();
  try {
    await tasks.createMany(buildLargeDataset(1000));

    const all = await timeIt(() => tasks.list());
    console.log(`    [perf] list(全量 ${all.value.length} 条) = ${all.ms.toFixed(1)}ms`);
    assert.ok(all.ms < 1000, `全量列表 ${Math.round(all.ms)}ms`);

    const kw = await timeIt(() => tasks.list({ keyword: '压测任务 5' }));
    console.log(`    [perf] list(keyword) = ${kw.ms.toFixed(1)}ms，命中 ${kw.value.length} 条`);
    assert.ok(kw.ms < 1000, `关键词查询 ${Math.round(kw.ms)}ms`);
  } finally {
    close();
  }
});

test('性能：范围查询命中率合理（不是全表返回）', async () => {
  const { tasks, close } = setup();
  try {
    await tasks.createMany(buildLargeDataset(1000));
    const week = await tasks.listByRange('2025-10-01', '2025-10-07');
    assert.ok(week.length < 300, `一周窗口命中 ${week.length} 条，疑似未按范围过滤`);
  } finally {
    close();
  }
});
