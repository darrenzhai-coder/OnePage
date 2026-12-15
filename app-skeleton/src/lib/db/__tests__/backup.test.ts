// A1 备份/恢复自测：真实 SQLite 下验证导出→清空→导入后数据一致

import { test } from './harness.ts';
import assert from 'node:assert/strict';

import { createMigratedDb, seedTaskType } from './sqlite-executor.ts';
import { createTaskRepo } from '../repositories/task-repo.ts';
import { createSettingsRepo } from '../repositories/aux-repos.ts';
import { exportAll, importAll, isSecretKey, validateBackup, BACKUP_TABLES, compareRowCounts } from '../backup.ts';
import { wipeAll } from '../seed.ts';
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

test('备份：密钥键识别', () => {
  assert.equal(isSecretKey('secret.aiKey'), true);
  assert.equal(isSecretKey('ai.apiKey'), true);
  assert.equal(isSecretKey('theme.customCss'), false);
  assert.equal(isSecretKey('secretary.name'), false, '不是以 secret. 开头的普通键不应误杀');
});

test('备份：导出包含 schemaVersion，且默认剔除密钥', async () => {
  const db = createMigratedDb();
  try {
    const settings = createSettingsRepo(db.exec);
    await settings.set('theme.customCss', 'body{color:red}');
    await settings.set('secret.aiKey', 'sk-should-not-leak');

    const payload = await exportAll(db.exec);
    assert.equal(payload.format, 'student-workbench-backup');
    assert.equal(payload.version, 1);
    assert.equal(payload.schemaVersion, 5);

    const keys = (payload.tables.settings ?? []).map((r) => String(r.key));
    assert.ok(keys.includes('theme.customCss'));
    assert.ok(!keys.includes('secret.aiKey'), '密钥不得出现在备份里');
    assert.deepEqual(payload.excludedKeys, ['secret.aiKey']);
  } finally {
    db.close();
  }
});

test('备份：includeSecrets 时才导出密钥', async () => {
  const db = createMigratedDb();
  try {
    const settings = createSettingsRepo(db.exec);
    await settings.set('secret.aiKey', 'sk-x');
    const payload = await exportAll(db.exec, { includeSecrets: true });
    const keys = (payload.tables.settings ?? []).map((r) => String(r.key));
    assert.ok(keys.includes('secret.aiKey'));
  } finally {
    db.close();
  }
});

test('备份：导出→清空→导入后任务数量与字段一致', async () => {
  const db = createMigratedDb();
  seedTaskType(db.raw);
  try {
    const tasks = createTaskRepo(db.exec);
    await tasks.create(T({ title: '任务一', typeId: 'tt', dueDate: '2025-10-20', planMinutes: 90 }));
    await tasks.create(
      T({
        title: '任务二',
        typeId: 'tt',
        dueDate: '2025-10-25',
        subtasks: [{ id: 's1', title: '子', done: true }],
        tags: ['标签'],
      }),
    );
    const before = await tasks.list();
    const payload = await exportAll(db.exec);

    await wipeAll(db.exec);
    assert.equal(await tasks.count(), 0, '清空后应为 0');

    const counts = await importAll(db.exec, payload);
    assert.equal(counts.tasks, 2);

    const after = await tasks.list();
    assert.equal(after.length, before.length);
    assert.deepEqual(
      after.map((t) => [t.title, t.dueDate, t.planMinutes ?? null, t.progress]),
      before.map((t) => [t.title, t.dueDate, t.planMinutes ?? null, t.progress]),
      '抽查字段应一致',
    );
  } finally {
    db.close();
  }
});

test('备份：merge 模式跳过主键冲突', async () => {
  const db = createMigratedDb();
  seedTaskType(db.raw);
  try {
    const tasks = createTaskRepo(db.exec);
    await tasks.create(T({ title: '唯一任务', typeId: 'tt', dueDate: '2025-10-20' }));
    const payload = await exportAll(db.exec);

    await importAll(db.exec, payload, { mode: 'merge' });
    assert.equal(await tasks.count(), 1);
  } finally {
    db.close();
  }
});

test('备份：非法文件被拒绝', () => {
  assert.throws(() => validateBackup({}), /格式标识/);
  assert.throws(() => validateBackup({ format: 'student-workbench-backup' }), /版本/);
  assert.throws(() => validateBackup({ format: 'student-workbench-backup', version: 1 }), /tables/);
});

test('备份：表清单覆盖全部业务表', () => {
  const required = [
    'tasks',
    'task_types',
    'semesters',
    'courses',
    'task_dependencies',
    'task_relations',
    'goals',
    'milestones',
    'experience_cards',
    'ingest_drafts',
    'local_counters',
    'module_configs',
    'settings',
    'schema_version',
  ];
  for (const t of required) {
    assert.ok((BACKUP_TABLES as readonly string[]).includes(t), `备份表清单缺少 ${t}`);
  }
});
test('备份：导出记录每表行数，导入后逐表比对一致', async () => {
  const db = createMigratedDb();
  seedTaskType(db.raw);
  try {
    const tasks = createTaskRepo(db.exec);
    await tasks.create(T({ title: '行数校验', typeId: 'tt', dueDate: '2025-10-20' }));

    const payload = await exportAll(db.exec);
    assert.ok(payload.rowCounts, '导出应带 rowCounts');
    assert.equal(payload.rowCounts?.tasks, 1);
    // 迁移 004 自带 default-type，seedTaskType 再加一个 → 至少 1 个，不硬编码具体数量
    assert.ok((payload.rowCounts?.task_types ?? 0) >= 1);

    await wipeAll(db.exec);
    const counts = await importAll(db.exec, payload);
    assert.deepEqual(compareRowCounts(payload, counts), [], '行数应逐表一致');
  } finally {
    db.close();
  }
});

test('备份：导入丢行能被 compareRowCounts 检出', () => {
  const payload = {
    format: 'student-workbench-backup' as const,
    version: 1 as const,
    exportedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 5,
    tables: {},
    rowCounts: { tasks: 3, courses: 2, schema_version: 1 },
  };
  const diffs = compareRowCounts(payload, { tasks: 2, courses: 2 });
  assert.deepEqual(diffs, [{ table: 'tasks', expected: 3, actual: 2 }]);
});

test('备份：旧备份没有 rowCounts 时返回 null（不误报失败）', () => {
  const payload = {
    format: 'student-workbench-backup' as const,
    version: 1 as const,
    exportedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 5,
    tables: {},
  };
  assert.equal(compareRowCounts(payload, { tasks: 99 }), null);
});
