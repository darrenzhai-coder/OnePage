// 演示数据灌库（A1 / hhy）
// 幂等：重复调用不会产生重复数据（以 settings 里的 seed 标记 + 是否已有类型判断）。

import type { SqlExecutor } from './exec.ts';
import { runInTransaction } from './exec.ts';
import type { Repos } from './index.ts';
import { DEMO_COURSES, DEMO_DEPENDENCIES, DEMO_SEMESTER, DEMO_TASKS, DEMO_TASK_TYPES } from '../../../fixtures/demo-data.ts';

const SEED_FLAG_KEY = 'db.seed.completed';

export async function isSeeded(exec: SqlExecutor): Promise<boolean> {
  const rows = await exec.select<{ value: string }[]>(
    'SELECT value FROM settings WHERE key = $1 LIMIT 1',
    [SEED_FLAG_KEY],
  );
  return rows.length > 0;
}

/**
 * 写入一套演示数据（学期 / 课程 / 任务类型 / 任务 / 依赖）。
 * @returns 实际写入的任务数；已灌过则返回 0。
 */
export async function seedDemoData(repos: Repos, exec: SqlExecutor): Promise<number> {
  if (await isSeeded(exec)) return 0;

  // 学期（固定 id，便于演示脚本引用）
  await repos.semesters.create({
    id: DEMO_SEMESTER.id,
    name: DEMO_SEMESTER.name,
    academicYear: DEMO_SEMESTER.academicYear,
    index: DEMO_SEMESTER.index,
    startDate: DEMO_SEMESTER.startDate,
    endDate: DEMO_SEMESTER.endDate,
    totalWeeks: DEMO_SEMESTER.totalWeeks,
    status: 'active',
  });

  for (const t of DEMO_TASK_TYPES) {
    await repos.taskTypes.create({
      id: t.id,
      name: t.name,
      color: t.color,
      direction: t.direction,
      investment: t.investment,
      typeCoefficient: t.typeCoefficient,
    });
  }

  for (const c of DEMO_COURSES) {
    await repos.courses.create({ ...c });
  }

  const created = await repos.tasks.createMany(DEMO_TASKS);

  // 依赖按索引映射到实际 id（环检测也会在这里被验证一次）
  for (const d of DEMO_DEPENDENCIES) {
    const task = created[d.taskIndex];
    const dep = created[d.dependsOnIndex];
    if (task && dep) {
      await repos.tasks.addDependency(task.id, dep.id);
    }
  }

  await repos.settings.set(SEED_FLAG_KEY, new Date().toISOString());
  return created.length;
}

/** mock 模式首启时调用：没有用户数据才灌演示数据 */
export async function ensureDemoData(
  repos: Repos,
  exec: SqlExecutor,
): Promise<{ seeded: boolean; count: number }> {
  const existing = await repos.tasks.count();
  if (existing > 0) return { seeded: false, count: 0 };
  const count = await seedDemoData(repos, exec);
  return { seeded: count > 0, count };
}

/** 清空全部业务数据（仅开发/自测用，不做备份） */
export async function wipeAll(exec: SqlExecutor): Promise<void> {
  const tables = [
    'task_dependencies',
    'task_relations',
    'tasks',
    'courses',
    'semesters',
    'task_types',
    'goals',
    'milestones',
    'experience_cards',
    'ingest_drafts',
    'local_counters',
    'module_configs',
    'settings',
  ];
  await runInTransaction(exec, async (tx) => {
    for (const t of tables) await tx.execute(`DELETE FROM ${t}`);
  });
}
