// F19.3：紧迫度快照写读与 30 天清理（真实 SQLite + 真实迁移）
import { test } from './harness.ts';
import assert from 'node:assert/strict';

import { createMigratedDb } from './sqlite-executor.ts';
import { createUrgencySnapshotRepo } from '../repositories/urgency-repo.ts';

test('紧迫度快照：写入后可回读最新一条，并按任务列出', async () => {
  const db = createMigratedDb();
  try {
    const repo = createUrgencySnapshotRepo(db.exec);
    await repo.insertMany([
      {
        taskId: 't1',
        formulaVersion: 'U-v1',
        calculatedAt: '2026-10-20T09:00:00',
        u: 0.85,
        c: 0.5,
        w: 1.3,
        t: 1.3,
        level: 'orange',
        availableMinutes: 480,
        planMinutes: 240,
        estimated: false,
        overdue: false,
        blocked: false,
      },
      {
        taskId: 't1',
        formulaVersion: 'U-v1',
        calculatedAt: '2026-10-21T09:00:00',
        u: 1.1,
        c: 1,
        w: 1.3,
        t: 1.3,
        level: 'red',
        availableMinutes: 180,
        planMinutes: 240,
        estimated: true,
        overdue: false,
        blocked: true,
      },
      {
        taskId: 't2',
        formulaVersion: 'U-v1',
        calculatedAt: '2026-10-21T10:00:00',
        u: null,
        c: null,
        w: 1,
        t: 1.1,
        level: 'pending',
        availableMinutes: 600,
        estimated: false,
        overdue: false,
        blocked: false,
      },
    ]);

    const latest = await repo.latest('t1');
    assert.equal(latest?.level, 'red');
    assert.equal(latest?.u, 1.1);
    assert.equal(latest?.estimated, true);
    assert.equal(latest?.blocked, true);

    const list = await repo.list('t1', 10);
    assert.equal(list.length, 2);
    assert.equal(list[0].calculatedAt, '2026-10-21T09:00:00');
    assert.equal(list[1].calculatedAt, '2026-10-20T09:00:00');

    const pending = await repo.latest('t2');
    assert.equal(pending?.level, 'pending');
    assert.equal(pending?.u, null);
  } finally {
    db.close();
  }
});

test('紧迫度快照：prune 删除 30 天前的记录', async () => {
  const db = createMigratedDb();
  try {
    const repo = createUrgencySnapshotRepo(db.exec);
    const old = new Date(Date.now() - 40 * 86_400_000).toISOString().slice(0, 19);
    await repo.insertMany([
      {
        taskId: 't1',
        formulaVersion: 'U-v1',
        calculatedAt: old,
        u: 0.2,
        c: 0.2,
        w: 1,
        t: 1,
        level: 'green',
        availableMinutes: 600,
        estimated: false,
        overdue: false,
        blocked: false,
      },
      {
        taskId: 't1',
        formulaVersion: 'U-v1',
        u: 0.3,
        c: 0.3,
        w: 1,
        t: 1,
        level: 'green',
        availableMinutes: 600,
        estimated: false,
        overdue: false,
        blocked: false,
      },
    ]);
    const deleted = await repo.prune(30);
    assert.equal(deleted, 1);
    assert.equal((await repo.list('t1', 10)).length, 1);
  } finally {
    db.close();
  }
});
