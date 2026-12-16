// B3 · 学期/课程/考试/作息 的 async 门面（双源统一，T-20/T-26）
//
// 规则与任务数据一致：
//   - Tauri 运行时 → 真实 SQLite（semesters / courses / exams 表 + settings 键）；
//   - 浏览器预览 / 数据层不可用 → 回退 semester-store 的 localStorage 纯函数实现。
//
// 首次进入 Tauri 环境时，把旧 localStorage 状态一次性迁入 SQLite（幂等 upsert），
// 完成后打 settings 标记并改名旧 key 留底；之后再启动直接读库。
//
// 调用方约定：读一律走 loadLiveState()；写在 live 模式下直发本模块的 persist* 动作，
// 非 live 模式下由调用方改 state 后走 semester-store 的 saveState（现状机制不变）。

import type { Course, Semester } from '@contracts/types';
import { getRepos } from '../../lib/db/index.ts';
import { DEFAULT_SCHEDULE, normalizeSchedule } from './sections.ts';
import type { ScheduleConfig } from './sections.ts';
import type { ExamEntry } from './exams.ts';
import { loadState, saveState, seedState } from './semester-store.ts';
import type { SemesterState } from './semester-store.ts';

const LEGACY_KEY = 'jcy.semester.state.v1';
const MIGRATED_FLAG = 'semester.localMigrated';
const KEY_ACTIVE = 'semester.activeId';
const KEY_SCHEDULE = 'semester.schedule';

type Repos = Awaited<ReturnType<typeof getRepos>>;

let lastLiveDbError: string | null = null;

/** 最近一次数据层初始化失败的真实原因（供首启错误提示与诊断读取） */
export function getLastLiveDbError(): string | null {
  return lastLiveDbError;
}

async function liveRepos(): Promise<Repos | null> {
  try {
    return await getRepos();
  } catch (e) {
    // 数据层失败不得静默吞错：console + 经 settings-port 的 Store 兜底落盘
    // （DB 故障时 settings-fallback.json 仍可写，是启动后唯一可读的诊断通道）
    lastLiveDbError = e instanceof Error ? e.message : String(e);
    console.error('[db] 数据层初始化失败:', e);
    void import('@/app/settings-port')
      .then((p) => p.setSettingValue('debug.lastDbError', lastLiveDbError ?? 'unknown'))
      .catch(() => undefined);
    return null;
  }
}

export async function isLiveSemester(): Promise<boolean> {
  return (await liveRepos()) !== null;
}

/* ---------------- 一次性迁移 ---------------- */

function readLegacyState(): SemesterState | null {
  try {
    const raw = globalThis.localStorage?.getItem(LEGACY_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const state = parsed as Partial<SemesterState>;
    if (!Array.isArray(state.semesters) || state.semesters.length === 0) return null;
    return {
      semesters: state.semesters,
      courses: Array.isArray(state.courses) ? state.courses : [],
      exams: Array.isArray(state.exams) ? state.exams : [],
      activeSemesterId: state.activeSemesterId ?? state.semesters[0].id,
      schedule: normalizeSchedule(state.schedule ?? {}),
    };
  } catch {
    return null;
  }
}

/** 迁移完成后旧 key 改名留底（不删，出问题可人工回滚） */
function retireLegacyKey(): void {
  try {
    const raw = globalThis.localStorage?.getItem(LEGACY_KEY);
    if (raw !== null && raw !== undefined) {
      globalThis.localStorage?.setItem(`${LEGACY_KEY}.migrated`, raw);
      globalThis.localStorage?.removeItem(LEGACY_KEY);
    }
  } catch {
    /* 留底失败不影响迁移结果 */
  }
}

/**
 * localStorage → SQLite 一次性迁移。
 * 跳过条件：已迁过（flag）、无旧数据、或库里已有学期（不覆盖正式数据）。
 * upsert 语义保证中途失败后重试幂等。
 */
async function maybeMigrateFromLocal(repos: Repos): Promise<boolean> {
  if ((await repos.settings.get(MIGRATED_FLAG)) === '1') return false;
  const legacy = readLegacyState();
  if (!legacy) {
    await repos.settings.set(MIGRATED_FLAG, '1');
    return false;
  }
  const existing = await repos.semesters.list();
  if (existing.length > 0) {
    await repos.settings.set(MIGRATED_FLAG, '1');
    retireLegacyKey();
    return false;
  }
  for (const s of legacy.semesters) await persistSemester(s);
  for (const c of legacy.courses) await persistCourse(c);
  for (const e of legacy.exams) await persistExam(e);
  await repos.settings.set(KEY_ACTIVE, legacy.activeSemesterId);
  await repos.settings.set(KEY_SCHEDULE, JSON.stringify(legacy.schedule));
  await repos.settings.set(MIGRATED_FLAG, '1');
  retireLegacyKey();
  return true;
}

/* ---------------- 读 ---------------- */

export interface LiveSemesterSnapshot {
  state: SemesterState;
  /** true = 数据层（SQLite）已接管；false = localStorage 兜底中 */
  live: boolean;
  /** true = 本次加载发生了 localStorage → SQLite 一次性迁移 */
  migrated: boolean;
}

async function resolveActiveId(repos: Repos, semesters: Semester[]): Promise<string | null> {
  if (semesters.length === 0) return null;
  const saved = await repos.settings.get(KEY_ACTIVE);
  if (saved && semesters.some((s) => s.id === saved)) return saved;
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const byDate = await repos.semesters.findByDate(iso);
  if (byDate && semesters.some((s) => s.id === byDate.id)) return byDate.id;
  const active = await repos.semesters.getActive();
  if (active && semesters.some((s) => s.id === active.id)) return active.id;
  return semesters[0].id;
}

async function loadFromRepos(repos: Repos): Promise<{ state: SemesterState; migrated: boolean }> {
  const migrated = await maybeMigrateFromLocal(repos);

  let semesters = await repos.semesters.list();
  if (semesters.length === 0) {
    // 空库：落一个不带演示课程的默认学期，保证页面可渲染、课程可添加
    const seed = seedState();
    await repos.semesters.create({ ...seed.semesters[0], id: seed.semesters[0].id });
    await repos.settings.set(KEY_ACTIVE, seed.semesters[0].id);
    await repos.settings.set(KEY_SCHEDULE, JSON.stringify(DEFAULT_SCHEDULE));
    semesters = await repos.semesters.list();
  }

  const activeId = (await resolveActiveId(repos, semesters)) ?? semesters[0].id;
  const [courses, exams, scheduleRaw] = await Promise.all([
    repos.courses.listBySemester(activeId),
    repos.exams.listBySemester(activeId),
    repos.settings.get(KEY_SCHEDULE),
  ]);

  let schedule: ScheduleConfig = DEFAULT_SCHEDULE;
  try {
    if (scheduleRaw) schedule = normalizeSchedule(JSON.parse(scheduleRaw) as Partial<ScheduleConfig>);
  } catch {
    /* 配置损坏时回默认 */
  }

  // SemesterState.courses/exams 语义是「全部学期」集合，页面按 activeSemesterId 过滤；
  // 为保持同一形状，这里装入当前学期子集（其余学期数据在切学期时随 loadLiveState 重新拉取）
  return { state: { semesters, courses, exams, activeSemesterId: activeId, schedule }, migrated };
}

export async function loadLiveState(): Promise<LiveSemesterSnapshot> {
  const repos = await liveRepos();
  if (!repos) return { state: loadState(), live: false, migrated: false };
  try {
    const { state, migrated } = await loadFromRepos(repos);
    return { state, live: true, migrated };
  } catch {
    return { state: loadState(), live: false, migrated: false };
  }
}

/** 摄入管道的课程名来源（替代原来直读 localStorage 的 loadCourseNames） */
export async function liveCourseNames(): Promise<string[] | null> {
  const snapshot = await loadLiveState();
  const names = snapshot.state.courses
    .filter((c) => c.semesterId === snapshot.state.activeSemesterId)
    .map((c) => c.name.trim())
    .filter((n) => n !== '');
  return names.length > 0 ? names : null;
}

/* ---------------- 写（仅 live 模式直写库；非 live 返回 false 由调用方走 state） ---------------- */

async function withRepos<T>(fn: (repos: Repos) => Promise<T>): Promise<T | null> {
  const repos = await liveRepos();
  if (!repos) return null;
  return fn(repos);
}

/** 只读：库里已有学期的 id。向导首次写库前用它识别「空库兜底学期」并复用。 */
export async function listLiveSemesterIds(): Promise<string[]> {
  const done = await withRepos(async (repos) => (await repos.semesters.list()).map((s) => s.id));
  return done ?? [];
}

/** upsert 语义：存在即更新，否则按给定 id 插入（迁移与页面新建共用） */
export async function persistSemester(semester: Semester): Promise<boolean> {
  const done = await withRepos(async (repos) => {
    const cur = await repos.semesters.get(semester.id);
    if (cur) await repos.semesters.update(semester.id, semester);
    else await repos.semesters.create({ ...semester, id: semester.id });
  });
  return done !== null;
}

export async function persistCourse(course: Course): Promise<boolean> {
  const done = await withRepos(async (repos) => {
    const cur = await repos.courses.get(course.id);
    if (cur) await repos.courses.update(course.id, course);
    else await repos.courses.create({ ...course, id: course.id });
  });
  return done !== null;
}

export async function persistExam(exam: ExamEntry): Promise<boolean> {
  const done = await withRepos(async (repos) => {
    const cur = await repos.exams.get(exam.id);
    if (cur) await repos.exams.update(exam.id, exam);
    else await repos.exams.create({ ...exam, id: exam.id });
  });
  return done !== null;
}

export async function persistCourseRemove(id: string): Promise<boolean> {
  const done = await withRepos((repos) => repos.courses.remove(id));
  return done !== null;
}

export async function persistExamRemove(id: string): Promise<boolean> {
  const done = await withRepos((repos) => repos.exams.remove(id));
  return done !== null;
}

/** 删除学期：连带软删其中任务、删除课程与考试（F2.2，调用方已完成二次确认） */
export async function persistSemesterRemove(id: string): Promise<boolean> {
  const done = await withRepos((repos) => repos.semesters.remove(id, true));
  return done !== null;
}

export async function persistActiveSemester(id: string): Promise<boolean> {
  const done = await withRepos((repos) => repos.settings.set(KEY_ACTIVE, id));
  return done !== null;
}

export async function persistSchedule(config: ScheduleConfig): Promise<boolean> {
  const done = await withRepos((repos) => repos.settings.set(KEY_SCHEDULE, JSON.stringify(config)));
  return done !== null;
}

/** 非 live 模式的整体持久化（委托 semester-store，保持现状机制一个出口） */
export function persistLocalState(state: SemesterState): void {
  saveState(state);
}
