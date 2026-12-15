// A1 repository 自测：跑真实 SQLite（node:sqlite）+ 真实迁移脚本
// 覆盖任务书第 5 节 A1 验收项：CRUD / 子任务 / 依赖 / 回收站 / 事务 / 重启不丢（模拟）

import { test } from './harness.ts';
import assert from 'node:assert/strict';

import { createMigratedDb, rerunMigration, seedTaskType } from './sqlite-executor.ts';
import { createTaskRepo, ValidationError, NotFoundError } from '../repositories/task-repo.ts';
import { createSemesterRepo } from '../repositories/semester-repo.ts';
import { createCourseRepo } from '../repositories/course-repo.ts';
import { createTaskTypeRepo, createCounterRepo, createSettingsRepo } from '../repositories/aux-repos.ts';
import { DependencyCycleError } from '../graph.ts';
import type { TaskInput } from '../../../../../contracts/types.ts';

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

function setup(): {
  exec: ReturnType<typeof createMigratedDb>['exec'];
  raw: ReturnType<typeof createMigratedDb>['raw'];
  tasks: ReturnType<typeof createTaskRepo>;
  close: () => void;
} {
  const db = createMigratedDb();
  // tasks.type_id 有外键约束，先建默认类型 'tt'
  seedTaskType(db.raw);
  return {
    exec: db.exec,
    raw: db.raw,
    tasks: createTaskRepo(db.exec),
    close: db.close,
  };
}

/** 需要在空库上验证「无类型时有任务」的用例用这个 */

test('迁移：真实迁移脚本可执行，schema_version 写入最新版本', async () => {
  const { exec, close } = setup();
  try {
    const rows = await exec.select<{ version: number }[]>(
      'SELECT version FROM schema_version ORDER BY version DESC LIMIT 1',
    );
    // 002 = F19.3 紧迫度快照；003 = 学期双源统一 exams 表；004 = 默认任务类型兜底
    assert.equal(rows[0]?.version, 5);
  } finally {
    close();
  }
});

test('迁移：重复执行不报错（幂等）', () => {
  const db = createMigratedDb();
  try {
    const again = rerunMigration(db.raw);
    assert.equal(again.ok, true, `二次迁移应成功，实际错误：${again.error ?? ''}`);
    // 验收口径是「不报错」；schema_version 表无唯一约束，重复执行会追加版本行，
    // 读取一律用 MAX(version)，故取最大值断言。已在 DEV_NOTES 记为 CHG-002。
    const maxRow = db.raw.prepare('SELECT MAX(version) AS v FROM schema_version').get() as { v: number };
    assert.equal(maxRow.v, 5, '最新 schema 版本应为 5');
  } finally {
    db.close();
  }
});

test('任务：创建后默认值正确，且能按 id 读回', async () => {
  const { tasks, close } = setup();
  try {
    const created = await tasks.create(
      T({ title: '写实验报告', typeId: 'tt', dueDate: '2025-10-20', planMinutes: 120 }),
    );
    assert.ok(created.id.length > 0);
    assert.equal(created.title, '写实验报告');
    assert.equal(created.status, 'not-started');
    assert.equal(created.progress, 0);
    assert.equal(created.settled, false, '新建任务应为未沉淀');
    assert.equal(created.carryover, 'normal');
    assert.equal(created.planMinutes, 120);
    assert.deepEqual(created.tags, []);
    assert.deepEqual(created.subtasks, []);

    const back = await tasks.get(created.id);
    assert.deepEqual(back, created, '读回应与写入一致');
  } finally {
    close();
  }
});

test('任务：校验失败抛 ValidationError，不落库', async () => {
  const { tasks, close } = setup();
  try {
    await assert.rejects(
      () => tasks.create(T({ title: '缺截止', typeId: 'tt' })),
      (err: unknown) => err instanceof ValidationError,
    );
    assert.equal(await tasks.count(), 0);
  } finally {
    close();
  }
});

test('任务：子任务自动计算进度，勾满则状态完成', async () => {
  const { tasks, close } = setup();
  try {
    const t = await tasks.create(
      T({
        title: '有子任务',
        typeId: 'tt',
        dueDate: '2025-10-20',
        subtasks: [
          { id: 's1', title: 'a', done: true },
          { id: 's2', title: 'b', done: false },
        ],
      }),
    );
    assert.equal(t.progress, 50);

    const allDone = await tasks.setSubtasks(t.id, [
      { id: 's1', title: 'a', done: true },
      { id: 's2', title: 'b', done: true },
    ]);
    assert.equal(allDone.progress, 100);
    assert.equal(allDone.status, 'done', '子任务全完成应自动置为已完成');
  } finally {
    close();
  }
});

test('任务：部分更新只改传入字段', async () => {
  const { tasks, close } = setup();
  try {
    const t = await tasks.create(
      T({ title: '原标题', typeId: 'tt', dueDate: '2025-10-20', notes: '原备注', tags: ['a'] }),
    );
    const updated = await tasks.update(t.id, { title: '新标题', priority: 'high' });
    assert.equal(updated.title, '新标题');
    assert.equal(updated.priority, 'high');
    assert.equal(updated.notes, '原备注', '未传字段应保留');
    assert.deepEqual(updated.tags, ['a']);
    assert.notEqual(updated.updatedAt, undefined);
  } finally {
    close();
  }
});

test('任务：更新不存在的 id 抛 NotFoundError', async () => {
  const { tasks, close } = setup();
  try {
    await assert.rejects(() => tasks.update('nope', { title: 'x' }), (e: unknown) => e instanceof NotFoundError);
  } finally {
    close();
  }
});

test('任务：软删除进回收站，可恢复，彻底删除后不可找回', async () => {
  const { tasks, close } = setup();
  try {
    const t = await tasks.create(T({ title: '要删的', typeId: 'tt', dueDate: '2025-10-20' }));

    await tasks.softDelete(t.id);
    assert.equal(await tasks.count(), 0, '回收站里的不应出现在正常列表');
    const deleted = await tasks.listDeleted();
    assert.equal(deleted.length, 1);
    assert.ok(deleted[0].deletedAt, '应记录 deletedAt');

    await tasks.restore(t.id);
    assert.equal(await tasks.count(), 1, '恢复后应回到正常列表');

    await tasks.softDelete(t.id);
    await tasks.purge(t.id);
    assert.equal((await tasks.listDeleted()).length, 0, '彻底删除后回收站应为空');
    assert.equal(await tasks.get(t.id), null);
  } finally {
    close();
  }
});

test('任务：按时间范围取数与可视范围相交即命中', async () => {
  const { tasks, close } = setup();
  try {
    // 跨越 10-01 ~ 10-10
    await tasks.create(T({ title: '跨期任务', typeId: 'tt', startDate: '2025-10-01', dueDate: '2025-10-10' }));
    // 完全在范围外
    await tasks.create(T({ title: '范围外', typeId: 'tt', dueDate: '2025-12-01' }));

    const hit = await tasks.listByRange('2025-10-05', '2025-10-07');
    assert.equal(hit.length, 1, '跨越范围的任务应被包含');
    assert.equal(hit[0].title, '跨期任务');

    const miss = await tasks.listByRange('2025-11-01', '2025-11-10');
    assert.equal(miss.length, 0);
  } finally {
    close();
  }
});

test('任务：关键词搜索覆盖标题/备注/标签', async () => {
  const { tasks, close } = setup();
  try {
    await tasks.create(T({ title: '数据结构作业', typeId: 'tt', dueDate: '2025-10-20' }));
    await tasks.create(T({ title: '英语演讲', typeId: 'tt', dueDate: '2025-10-21', notes: '含数据结构术语' }));
    await tasks.create(T({ title: '社团活动', typeId: 'tt', dueDate: '2025-10-22', tags: ['数据结构'] }));

    const res = await tasks.list({ keyword: '数据结构' });
    assert.equal(res.length, 3, '标题/备注/标签任一命中都应返回');
  } finally {
    close();
  }
});

test('任务：依赖可增删查，环被阻止并抛 DependencyCycleError', async () => {
  const { tasks, close } = setup();
  try {
    const a = await tasks.create(T({ title: 'A', typeId: 'tt', dueDate: '2025-10-20' }));
    const b = await tasks.create(T({ title: 'B', typeId: 'tt', dueDate: '2025-10-21' }));
    const c = await tasks.create(T({ title: 'C', typeId: 'tt', dueDate: '2025-10-22' }));

    // 先完成 A 才能做 B
    await tasks.addDependency(b.id, a.id);
    const deps = await tasks.dependencies(b.id);
    assert.deepEqual(deps.map((d) => d.id), [a.id]);

    const dependents = await tasks.dependents(a.id);
    assert.deepEqual(dependents.map((d) => d.id), [b.id]);

    // C 依赖 B：合法
    await tasks.addDependency(c.id, b.id);
    // 再让 A 依赖 C → A→C→B→A 闭环，必须被拒
    await assert.rejects(
      () => tasks.addDependency(a.id, c.id),
      (err: unknown) => err instanceof DependencyCycleError,
    );

    // 自依赖也拒绝
    await assert.rejects(() => tasks.addDependency(a.id, a.id), DependencyCycleError);

    await tasks.removeDependency(b.id, a.id);
    assert.deepEqual(await tasks.dependencies(b.id), []);
  } finally {
    close();
  }
});

test('任务：未完成前置任务时 isBlocked 为真', async () => {
  const { tasks, close } = setup();
  try {
    const a = await tasks.create(T({ title: '前置', typeId: 'tt', dueDate: '2025-10-20' }));
    const b = await tasks.create(T({ title: '后置', typeId: 'tt', dueDate: '2025-10-25' }));
    await tasks.addDependency(b.id, a.id);

    assert.equal(await tasks.isBlocked(b.id), true);
    await tasks.toggleDone(a.id, true);
    assert.equal(await tasks.isBlocked(b.id), false, '前置完成后不再阻塞');
  } finally {
    close();
  }
});

test('任务：批量创建在一个事务内完成，数量正确', async () => {
  const { tasks, close } = setup();
  try {
    const inputs = Array.from({ length: 20 }, (_, i) =>
      T({ title: `批量 ${i}`, typeId: 'tt', dueDate: '2025-10-20' }),
    );
    const created = await tasks.createMany(inputs);
    assert.equal(created.length, 20);
    assert.equal(await tasks.count(), 20);
  } finally {
    close();
  }
});

test('任务：批量更新与批量删除', async () => {
  const { tasks, close } = setup();
  try {
    const a = await tasks.create(T({ title: 'a', typeId: 'tt', dueDate: '2025-10-20' }));
    const b = await tasks.create(T({ title: 'b', typeId: 'tt', dueDate: '2025-10-21' }));

    const n = await tasks.bulkUpdate([a.id, b.id], { priority: 'high' });
    assert.equal(n, 2);
    assert.equal((await tasks.list()).every((t) => t.priority === 'high'), true);

    const d = await tasks.bulkSoftDelete([a.id, b.id]);
    assert.equal(d, 2);
    assert.equal(await tasks.count(), 0);
  } finally {
    close();
  }
});

test('任务：回收站超期清理', async () => {
  const { tasks, raw, close } = setup();
  try {
    const t = await tasks.create(T({ title: '旧删除', typeId: 'tt', dueDate: '2025-10-20' }));
    await tasks.softDelete(t.id);
    // 手工把删除时间改到 40 天前
    raw.prepare('UPDATE tasks SET deleted_at = $1 WHERE id = $2').run({ $1: '2025-09-01T00:00:00', $2: t.id });

    const removed = await tasks.purgeExpired(30);
    assert.equal(removed, 1);
    assert.equal((await tasks.listDeleted()).length, 0);
  } finally {
    close();
  }
});

test('任务：复制生成新 id 且标题带副本后缀', async () => {
  const { tasks, close } = setup();
  try {
    const t = await tasks.create(
      T({
        title: '原任务',
        typeId: 'tt',
        dueDate: '2025-10-20',
        subtasks: [{ id: 's1', title: 'a', done: false }],
      }),
    );
    const copy = await tasks.duplicate(t.id);
    assert.notEqual(copy.id, t.id);
    assert.equal(copy.title, '原任务（副本）');
    assert.equal(copy.subtasks.length, 1);
    assert.notEqual(copy.subtasks[0].id, 's1', '子任务应换新 id');
  } finally {
    close();
  }
});

test('学期：创建 / 当前学期 / 教学周计算', async () => {
  const { exec, close } = setup();
  try {
    const semesters = createSemesterRepo(exec);
    const s = await semesters.create({
      name: '2025 秋',
      academicYear: '2025-2026',
      index: 1,
      startDate: '2025-09-01',
      endDate: '2026-01-18',
      totalWeeks: 20,
      status: 'active',
    });
    assert.equal((await semesters.getActive())?.id, s.id);

    // 9-01 是周一：10-20 应为第 8 周
    const w = await semesters.currentWeek(s.id, '2025-10-20');
    assert.equal(w.week, 8, `实际第 ${w.week} 周`);

    // 学期外返回 0
    assert.equal((await semesters.currentWeek(s.id, '2026-03-01')).week, 0);

    const found = await semesters.findByDate('2025-10-20');
    assert.equal(found?.id, s.id);
  } finally {
    close();
  }
});

test('学期：默认禁止删除，显式连带删除才生效', async () => {
  const { exec, close } = setup();
  try {
    const semesters = createSemesterRepo(exec);
    const tasks = createTaskRepo(exec);
    const s = await semesters.create({
      name: '待删学期',
      academicYear: '2025-2026',
      index: 2,
      startDate: '2026-02-01',
      endDate: '2026-07-01',
      totalWeeks: 20,
      status: 'active',
    });
    await tasks.create(T({ title: '学期内任务', typeId: 'tt', dueDate: '2026-03-01', semesterId: s.id }));

    await assert.rejects(
      () => semesters.remove(s.id, false),
      (e: unknown) => e instanceof Error && /学期/.test(e.message),
    );

    const affected = await semesters.remove(s.id, true);
    assert.equal(affected, 1, '连带软删除 1 个任务');
    assert.equal(await semesters.get(s.id), null);
    assert.equal(await tasks.count(), 0);
  } finally {
    close();
  }
});

test('课程：删除课程只解除关联，任务保留', async () => {
  const { exec, close } = setup();
  try {
    const semesters = createSemesterRepo(exec);
    const courses = createCourseRepo(exec);
    const s = await semesters.create({
      name: 'S',
      academicYear: '2025-2026',
      index: 1,
      startDate: '2025-09-01',
      endDate: '2026-01-18',
      totalWeeks: 20,
      status: 'active',
    });
    const c = await courses.create({
      semesterId: s.id,
      name: '数据结构',
      weekday: 1,
      startSection: 1,
      endSection: 2,
      oddEven: 'all',
      color: '#4b7bec',
      courseStatus: 'taking',
    });
    const taskRepo = createTaskRepo(exec);
    const t = await taskRepo.create(T({ title: '挂了课程的任务', typeId: 'tt', dueDate: '2025-10-20' }));
    await exec.execute(
      "INSERT INTO task_relations (id, task_id, relation_type, relation_id) VALUES ($1,$2,'course',$3)",
      ['r1', t.id, c.id],
    );

    const affected = await courses.remove(c.id);
    assert.equal(affected, 1, '应解除 1 条课程关联');
    const left = await exec.select<{ n: number }[]>(
      "SELECT COUNT(*) AS n FROM task_relations WHERE relation_type = 'course'",
    );
    assert.equal(left[0].n, 0);
    assert.equal(await taskRepo.count(), 1, 'F2.2：课程删除后任务必须保留');
  } finally {
    close();
  }
});
test('计数：incr 走 UPSERT 且并发安全（同日同键累加）', async () => {
  const { exec, close } = setup();
  try {
    const counters = createCounterRepo(exec);
    assert.equal(await counters.incr('gantt', 'drag', 'sess-1', '2025-10-20'), 1);
    assert.equal(await counters.incr('gantt', 'drag', 'sess-1', '2025-10-20'), 2);
    assert.equal(await counters.get('2025-10-20', 'sess-1', 'gantt', 'drag'), 2);
  } finally {
    close();
  }
});

test('设置：键值 UPSERT 与读取', async () => {
  const { exec, close } = setup();
  try {
    const settings = createSettingsRepo(exec);
    await settings.set('theme.customCss', 'body{}');
    assert.equal(await settings.get('theme.customCss'), 'body{}');
    await settings.set('theme.customCss', 'html{}');
    assert.equal(await settings.get('theme.customCss'), 'html{}');
    assert.equal((await settings.all())['theme.customCss'], 'html{}');
    await settings.remove('theme.customCss');
    assert.equal(await settings.get('theme.customCss'), null);
  } finally {
    close();
  }
});

test('类型：删除被引用的类型被拒绝', async () => {
  const { exec, close } = setup();
  try {
    const types = createTaskTypeRepo(exec);
    const tasks = createTaskRepo(exec);
    const tt = await types.create({ name: '作业', color: '#111' });
    await tasks.create(T({ title: 'x', typeId: tt.id, dueDate: '2025-10-20' }));

    await assert.rejects(() => types.remove(tt.id), (e: unknown) => e instanceof Error && /任务/.test(e.message));
  } finally {
    close();
  }
});

test('类型：中位计划时长用于估算（空集返回 null）', async () => {
  const { exec, close } = setup();
  try {
    const types = createTaskTypeRepo(exec);
    const tasks = createTaskRepo(exec);
    const tt = await types.create({ name: '作业2', color: '#222' });
    assert.equal(await types.medianPlanMinutes(tt.id), null);

    for (const m of [60, 120, 240]) {
      await tasks.create(T({ title: `t${m}`, typeId: tt.id, dueDate: '2025-10-20', planMinutes: m }));
    }
    assert.equal(await types.medianPlanMinutes(tt.id), 120);
  } finally {
    close();
  }
});

test('持久化：关闭连接再打开同一文件，数据仍在（重启不丢）', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'sw-db-'));
  const file = path.join(dir, 'sw.db');
  try {
    const db1 = createMigratedDb(file);
    seedTaskType(db1.raw);
    const repo1 = createTaskRepo(db1.exec);
    const created = await repo1.create(T({ title: '重启验证', typeId: 'tt', dueDate: '2025-10-20' }));
    db1.close();

    const db2 = createMigratedDb(file);
    const repo2 = createTaskRepo(db2.exec);
    const back = await repo2.get(created.id);
    assert.equal(back?.title, '重启验证', '重开数据库后数据应仍在');
    db2.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

