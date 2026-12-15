// 数据层入口（A1 / hhy）—— 唯一允许出现 SQL 的目录之对外门面
//
// 使用约定（契约 contracts/README.md 第 30 行）：
//   - 其他模块只能 import 本目录导出的 repository，不得自行写 SQL 或打开数据库文件；
//   - 数据库文件由 tauri-plugin-sql 打开为 sqlite:sw.db，迁移在 Rust 侧注册执行；
//   - 所有查询函数返回 contracts/types.ts 中的类型。

import Database from '@tauri-apps/plugin-sql';

import type { SqlExecutor } from './exec.ts';
import { toExecutor, DbError } from './exec.ts';
import type { TaskRepo } from './repositories/task-repo.ts';
import { createTaskRepo } from './repositories/task-repo.ts';
import type { SemesterRepo } from './repositories/semester-repo.ts';
import { createSemesterRepo } from './repositories/semester-repo.ts';
import type { CourseRepo } from './repositories/course-repo.ts';
import { createCourseRepo } from './repositories/course-repo.ts';
import type { ExamRepo } from './repositories/exam-repo.ts';
import { createExamRepo } from './repositories/exam-repo.ts';
import type {
  TaskTypeRepo,
  CounterRepo,
  SettingsRepo,
  GoalRepo,
  ExperienceRepo,
  ModuleConfigRepo,
} from './repositories/aux-repos.ts';
import {
  createTaskTypeRepo,
  createCounterRepo,
  createSettingsRepo,
  createGoalRepo,
  createExperienceRepo,
  createModuleConfigRepo,
} from './repositories/aux-repos.ts';
import type { UrgencySnapshotRepo } from './repositories/urgency-repo.ts';
import { createUrgencySnapshotRepo } from './repositories/urgency-repo.ts';

export { DbError } from './exec.ts';
export { ValidationError, NotFoundError } from './repositories/task-repo.ts';
export { DependencyCycleError } from './graph.ts';
export type { ValidationIssue } from './validate.ts';
export {
  effectiveStartDate,
  effectiveEndDate,
  validateTaskInput,
  validateTaskPatch,
  isOverdue,
  timeBlocksConflict,
} from './validate.ts';
export { progressFromSubtasks, resolveProgress, clampProgress } from './progress.ts';
export { findCycleIfAdded, findAllCycles } from './graph.ts';
export {
  toISODate,
  toISODateTime,
  parseISODate,
  isISODate,
  addDays,
  diffDays,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
  todayISO,
  nowISODateTime,
  clampDate,
  minDate,
  maxDate,
  WEEKDAY_CN,
} from './dates.ts';
export { newId } from './ids.ts';
export type { SqlExecutor } from './exec.ts';

export const DB_URL = 'sqlite:sw.db';

let dbPromise: Promise<Database> | null = null;

/** 数据库连接单例。首次调用会触发 tauri-plugin-sql 的 Database.load（含迁移）。 */
export function getDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = Database.load(DB_URL).catch((err: unknown) => {
      dbPromise = null; // 加载失败后允许重试
      throw new DbError(
        'DB_LOAD_FAILED',
        `数据库加载失败：${err instanceof Error ? err.message : String(err)}`,
        err,
      );
    });
  }
  return dbPromise;
}

let executorPromise: Promise<SqlExecutor> | null = null;

export function getExecutor(): Promise<SqlExecutor> {
  if (!executorPromise) {
    executorPromise = getDb().then((db) => toExecutor(db));
  }
  return executorPromise;
}

let reposPromise: Promise<Repos> | null = null;

/**
 * 测试用的 repository 注入点（只给自测/组件测试用，生产代码不调用）。
 *
 * 为什么需要：组件里都是 `await getRepos()`，没有参数。要在 Node + DOM 里跑真实组件
 * （点击 → 抽屉、拖拽 → 写库），必须把数据层换成内存实现；否则一调用就要求 Tauri 运行时。
 * 这只是一个 setter，不改变生产路径：默认 null，走原来的 getExecutor()。
 */
let reposFactoryOverride: (() => Repos | Promise<Repos>) | null = null;

export function setReposFactoryForTest(factory: (() => Repos | Promise<Repos>) | null): void {
  reposFactoryOverride = factory;
  reposPromise = null;
}

/** 仅供测试或登出场景重置连接 */
export function resetDbHandle(): void {
  dbPromise = null;
  executorPromise = null;
  reposPromise = null;
  reposFactoryOverride = null;
}

/** 迁移是否已执行：读取 schema_version 最大值（骨架冒烟项） */
export async function getSchemaVersion(): Promise<number> {
  const db = await getDb();
  const rows = await db.select<{ version: number }[]>(
    'SELECT version FROM schema_version ORDER BY version DESC LIMIT 1',
  );
  return rows[0]?.version ?? 0;
}

export interface Repos {
  tasks: TaskRepo;
  semesters: SemesterRepo;
  courses: CourseRepo;
  exams: ExamRepo;
  taskTypes: TaskTypeRepo;
  counters: CounterRepo;
  settings: SettingsRepo;
  goals: GoalRepo;
  experiences: ExperienceRepo;
  moduleConfigs: ModuleConfigRepo;
  urgencySnapshots: UrgencySnapshotRepo;
}

/** 一次拿到全部 repository（同一 executor，便于跨 repo 事务） */
export function getRepos(): Promise<Repos> {
  if (!reposPromise) {
    const factory = reposFactoryOverride;
    reposPromise = factory
      ? Promise.resolve(factory())
      : getExecutor().then((exec) => buildRepos(exec));
  }
  return reposPromise;
}

/** 用指定 executor 构建一组 repo（单测注入内存实现时使用） */
export function buildRepos(exec: SqlExecutor): Repos {
  return {
    tasks: createTaskRepo(exec),
    semesters: createSemesterRepo(exec),
    courses: createCourseRepo(exec),
    exams: createExamRepo(exec),
    taskTypes: createTaskTypeRepo(exec),
    counters: createCounterRepo(exec),
    settings: createSettingsRepo(exec),
    goals: createGoalRepo(exec),
    experiences: createExperienceRepo(exec),
    moduleConfigs: createModuleConfigRepo(exec),
    urgencySnapshots: createUrgencySnapshotRepo(exec),
  };
}

/** 是否处于 mock 模式（VITE_USE_MOCK=1）：首启时写入演示数据，便于脱机演示 */
export function isMockMode(): boolean {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_USE_MOCK === '1';
}
