// 首启向导的纯逻辑层（不碰 React、不碰数据库，便于单测）。
//
// 设计目标（见交接的「首启向导设计」）：
//   90 秒内让用户看到「自己的课表和任务躺在甘特上」。
//   三条硬规则：能预填就不问 / 能选就不填 / 每步可跳过。
//
// 这个文件只负责三件事：
//   1. 按「今天」推算学期默认值（用户只需确认）
//   2. 按用户刚填的课表生成任务模板（不能是死数据）
//   3. 进度 / 示例数据标记的存取格式（存在 settings 表）
//
// 为什么示例任务用 settings 记 id、而不是给 tasks 加 is_demo 列：
//   本仓库的迁移是**幂等 SQL**（task-repo.test.ts 的「重复执行不报错」会重跑全部脚本），
//   而 SQLite 没有 `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`——实测重跑会报
//   `duplicate column name`。settings 表随备份导出（backup.ts 的 BACKUP_TABLES 含 settings），
//   所以用 id 列表同样能在备份/恢复后定位「向导建的示例任务」。
//   见 EVIDENCE E37 的说明与实测。

import type { TaskForm } from '@contracts/types';

/** 引导是否完成（沿用既有 key，避免老用户被重新弹一次） */
export const ONBOARDING_DONE_KEY = 'ui.onboarding.done';
/** 断点：中途关掉后下次能回到原步 */
export const ONBOARDING_PROGRESS_KEY = 'ui.onboarding.progress';
/** 向导建出来的任务 id 列表（「清除示例数据」只删这些） */
export const DEMO_TASK_IDS_KEY = 'onboarding.demoTaskIds';

export const DEFAULT_TOTAL_WEEKS = 18;

export interface SemesterDraft {
  name: string;
  academicYear: string;
  index: number;
  startDate: string;
  endDate: string;
  totalWeeks: number;
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** ISO 日期加减天数（本地日期字符串，不做时区换算） */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
}

/** 某天所在那一周的周一 */
export function mondayOf(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay(); // 0=周日
  const back = dow === 0 ? 6 : dow - 1;
  return addDays(iso, -back);
}

/**
 * 按今天推算学期默认值。用户只需要确认，不用填。
 * 8 月及以后算秋季（index=1），1–7 月算春季（index=2，学年回退一年）。
 */
export function defaultSemester(today: string, totalWeeks = DEFAULT_TOTAL_WEEKS): SemesterDraft {
  const [y, m] = today.split('-').map(Number);
  const autumn = m >= 8;
  const academicYear = autumn ? `${y}-${y + 1}` : `${y - 1}-${y}`;
  const index = autumn ? 1 : 2;
  const startDate = mondayOf(today);
  const endDate = addDays(startDate, totalWeeks * 7 - 1);
  return {
    name: `${academicYear} 学年 · ${autumn ? '秋季' : '春季'}学期`,
    academicYear,
    index,
    startDate,
    endDate,
    totalWeeks,
  };
}

/** 由开始日期与周数重算结课日期（用户改周数时要跟着变） */
export function recomputeEndDate(startDate: string, totalWeeks: number): string {
  const weeks = totalWeeks > 0 ? totalWeeks : DEFAULT_TOTAL_WEEKS;
  return addDays(startDate, weeks * 7 - 1);
}

export interface DemoCourseInput {
  name: string;
  /** 1=周一 … 7=周日 */
  weekday: number;
  startSection: number;
  endSection: number;
}

export interface TaskTemplate {
  key: string;
  title: string;
  form: TaskForm;
  /** 截止型必填 */
  dueDate?: string;
  /** 时间块型必填（起止同一天 = 这门课当天一节课） */
  startDate?: string;
  endDate?: string;
  /** 长期型必填二选一（另一条是 crossSemester） */
  repeatRule?: string;
  planMinutes?: number;
  /** 关联的课程名（有课程时才有） */
  courseName?: string;
  checkedByDefault: boolean;
}

const WEEKDAY_LABEL = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

/** 找到下一个指定星期几（含今天之后最近的） */
export function nextWeekday(today: string, weekday: number): string {
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(y, m - 1, d).getDay();
  const target = weekday % 7; // 1..7 -> 1..6,0
  let delta = (target - dow + 7) % 7;
  if (delta === 0) delta = 7;
  return addDays(today, delta);
}

/**
 * 按用户刚填的课表生成任务模板。
 * 有课程 → 第一门课的作业 + 该课的时间块；无课程 → 用通用两条。
 * 默认勾选前两条（设计文档：默认勾 2 条，0 条等于又回到空工作台）。
 */
export function buildTaskTemplates(opts: {
  today: string;
  courses: readonly DemoCourseInput[];
}): TaskTemplate[] {
  const { today, courses } = opts;
  const first = courses[0];
  const out: TaskTemplate[] = [];

  if (first) {
    out.push({
      key: 'course-homework',
      title: `${first.name}作业 · ${WEEKDAY_LABEL[first.weekday] ?? '本周'}交`,
      form: 'deadline',
      dueDate: nextWeekday(today, first.weekday),
      planMinutes: 60,
      courseName: first.name,
      checkedByDefault: true,
    });
    out.push({
      key: 'course-block',
      title: `${first.name} · ${WEEKDAY_LABEL[first.weekday] ?? '本周'}第 ${first.startSection}-${first.endSection} 节`,
      form: 'time-block',
      // 时间块型：校验要求 startDate + endDate（当天一节课，起止同日）
      startDate: nextWeekday(today, first.weekday),
      endDate: nextWeekday(today, first.weekday),
      planMinutes: Math.max(45, (first.endSection - first.startSection + 1) * 45),
      courseName: first.name,
      checkedByDefault: true,
    });
  } else {
    out.push({
      key: 'generic-homework',
      title: '第一份作业 · 本周五交',
      form: 'deadline',
      dueDate: nextWeekday(today, 5),
      planMinutes: 60,
      checkedByDefault: true,
    });
    out.push({
      key: 'generic-apply',
      title: '一个报名/申请 · 一周内截止',
      form: 'deadline',
      dueDate: addDays(today, 7),
      planMinutes: 30,
      checkedByDefault: true,
    });
  }

  out.push({
    key: 'long-term',
    title: '期末复习 · 长期要坚持',
    form: 'long-term',
    // 长期型：校验要求 开始 + 截止，且 repeatRule / crossSemester 至少一项
    startDate: today,
    dueDate: addDays(today, 56),
    repeatRule: 'weekly',
    planMinutes: 120,
    checkedByDefault: false,
  });

  if (courses.length > 1) {
    const second = courses[1];
    out.push({
      key: 'course-block-2',
      title: `${second.name} · ${WEEKDAY_LABEL[second.weekday] ?? '本周'}第 ${second.startSection}-${second.endSection} 节`,
      form: 'time-block',
      startDate: nextWeekday(today, second.weekday),
      endDate: nextWeekday(today, second.weekday),
      planMinutes: Math.max(45, (second.endSection - second.startSection + 1) * 45),
      courseName: second.name,
      checkedByDefault: false,
    });
  }

  return out;
}

export interface OnboardingProgress {
  step: number;
  done: boolean;
  /** 断点恢复用：已加的课（可选；旧版本只存 step/done） */
  courses?: DemoCourseInput[];
  /** 断点恢复用：用户改过的学期草稿（可选） */
  semester?: SemesterDraft;
}

function isDemoCourseDraft(x: unknown): x is DemoCourseInput {
  if (typeof x !== 'object' || x === null) return false;
  const c = x as Record<string, unknown>;
  return (
    typeof c.name === 'string' &&
    typeof c.weekday === 'number' &&
    typeof c.startSection === 'number' &&
    typeof c.endSection === 'number'
  );
}

function isSemesterDraft(x: unknown): x is SemesterDraft {
  if (typeof x !== 'object' || x === null) return false;
  const s = x as Record<string, unknown>;
  return (
    typeof s.name === 'string' &&
    typeof s.academicYear === 'string' &&
    typeof s.index === 'number' &&
    typeof s.startDate === 'string' &&
    typeof s.endDate === 'string' &&
    typeof s.totalWeeks === 'number'
  );
}

export function parseProgress(raw: string | null | undefined): OnboardingProgress | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<OnboardingProgress> & Record<string, unknown>;
    if (typeof v.step !== 'number' || v.step < 0) return null;
    const result: OnboardingProgress = { step: Math.floor(v.step), done: Boolean(v.done) };
    // 课程/学期草稿：坏字段逐项丢弃，但不让整个进度失效（旧版本没有这两个字段）
    if (Array.isArray(v.courses)) {
      const courses = v.courses.filter(isDemoCourseDraft);
      if (courses.length > 0) result.courses = courses;
    }
    if (isSemesterDraft(v.semester)) result.semester = v.semester;
    return result;
  } catch {
    return null;
  }
}

export function serializeProgress(p: OnboardingProgress): string {
  const out: Record<string, unknown> = { step: p.step, done: p.done };
  if (p.courses && p.courses.length > 0) out.courses = p.courses;
  if (p.semester) out.semester = p.semester;
  return JSON.stringify(out);
}

/** 解析示例任务 id 列表（容错：坏数据当作空，不让「清除示例数据」因为坏 JSON 失效） */
export function parseDemoIds(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function mergeDemoIds(existing: readonly string[], added: readonly string[]): string[] {
  const set = new Set(existing);
  for (const id of added) set.add(id);
  return [...set];
}
