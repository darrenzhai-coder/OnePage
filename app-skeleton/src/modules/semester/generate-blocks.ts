// B3 · 课程 → 时间块任务（纯生成逻辑 + 幂等落库）
//
// 幂等是这里的核心验收项：「课程一键生成时间块任务，重复执行不重复生成」。
// 做法：每条时间块的 seriesId 由「课程 id + 具体日期」唯一决定，
// 生成前先按 seriesId 查一遍已有任务，命中就跳过 —— 不靠标题比对，也不靠时间近似。

import type { Course, ISODate, Semester, TaskInput } from '@contracts/types';
import type { TaskRepository } from './task-repo-port';
import { durationMinutes, sectionRangeToBlock } from './sections';
import type { ScheduleConfig } from './sections';
import { dateOfWeek, matchesOddEven } from './week-index';

/** 与 B1 一致的兜底类型 id（契约缺口：TaskInput.typeId 必填）。 */
export const DEFAULT_TYPE_ID = 'type-other';

/**
 * 契约变更申请 C1 的开关：
 * 规格 F2.1 要求时间块型任务必填「开始时间 + 结束时间」，但 Task 只有 startDate/endDate（日期），
 * 没有时刻字段。在契约批准宽化（ISODate → 允许 YYYY-MM-DDTHH:mm:ss）之前，这里默认 false：
 * 只写日期 + planMinutes，把时段记在 tags/notes 里，保证不偷偷改契约语义。
 * 批准后把这里改成 true，生成逻辑与测试都会跟着切到完整时刻。
 */
export const USE_DATETIME_TIME_BLOCK = false;

export interface CourseOccurrence {
  date: ISODate;
  week: number;
  startTime: string;
  endTime: string;
  seriesId: string;
}

export function seriesKey(courseId: string, date: ISODate): string {
  return `course:${courseId}:${date}`;
}

/** 这次课是否已经结束（用于生成时间块时跳过逾期课程） */
export function isOccurrencePast(
  occurrence: CourseOccurrence,
  now: Date = new Date(),
): boolean {
  const end = new Date(`${occurrence.date}T${occurrence.endTime}:00`);
  return !Number.isNaN(end.getTime()) && end.getTime() < now.getTime();
}

export interface GenerateOptions {
  /** true = 已经上完的课不再生成待办时间块 */
  skipPast?: boolean;
  /** 测试/批量生成时可注入当前时间 */
  now?: Date;
}

/** 一门课在整个学期里的每次上课（已按单双周与学期起止过滤）。 */
export function enumerateOccurrences(
  course: Course,
  semester: Semester,
  schedule: Partial<ScheduleConfig> = {},
): CourseOccurrence[] {
  const block = sectionRangeToBlock(course.startSection, course.endSection, schedule);
  if (!block) return [];

  const range = {
    startDate: semester.startDate,
    endDate: semester.endDate,
    totalWeeks: semester.totalWeeks,
  };

  const occurrences: CourseOccurrence[] = [];
  for (let week = 1; week <= semester.totalWeeks; week += 1) {
    if (!matchesOddEven(course.oddEven, week)) continue;
    const date = dateOfWeek(range, week, course.weekday);
    if (!date) continue;
    occurrences.push({
      date,
      week,
      startTime: block.start,
      endTime: block.end,
      seriesId: seriesKey(course.id, date),
    });
  }
  return occurrences;
}

function timeBlockStamp(date: ISODate, time: string): string {
  return `${date}T${time}:00`;
}

/** 一次上课 → 一条时间块型 TaskInput。 */
export function occurrenceToInput(
  course: Course,
  semesterId: string,
  occurrence: CourseOccurrence,
): TaskInput {
  const minutes = durationMinutes(occurrence.startTime, occurrence.endTime);

  return {
    title: course.name,
    form: 'time-block',
    startDate: USE_DATETIME_TIME_BLOCK
      ? timeBlockStamp(occurrence.date, occurrence.startTime)
      : occurrence.date,
    endDate: USE_DATETIME_TIME_BLOCK
      ? timeBlockStamp(occurrence.date, occurrence.endTime)
      : occurrence.date,
    planMinutes: minutes,
    durationSource: 'manual',
    typeId: DEFAULT_TYPE_ID,
    priority: 'medium',
    weight: 1,
    skillTags: [],
    subtasks: [],
    tags: [
      '课程',
      `节次 ${course.startSection}-${course.endSection}`,
      `时段 ${occurrence.startTime}-${occurrence.endTime}`,
      `第${occurrence.week}周`,
    ],
    crossSemester: false,
    status: 'not-started',
    semesterId,
    seriesId: occurrence.seriesId,
    direction: course.defaultDirection,
    investment: course.defaultInvestment,
    notes: [course.teacher ? `教师：${course.teacher}` : '', course.location ? `地点：${course.location}` : '']
      .filter(Boolean)
      .join('；') || undefined,
  };
}

export interface GenerateResult {
  courseId: string;
  courseName: string;
  /** 本次新写入的条数 */
  created: number;
  /** 因已存在而跳过的条数（幂等生效的证据） */
  skipped: number;
}

/**
 * 生成并落库。重复调用不会产生重复任务。
 * 单门课：现有时间块 → 查已有 seriesId → 只写差集。
 */
export async function generateCourseTimeBlocks(
  course: Course,
  semester: Semester,
  repo: TaskRepository,
  schedule: Partial<ScheduleConfig> = {},
  options: GenerateOptions = {},
): Promise<GenerateResult> {
  const all = enumerateOccurrences(course, semester, schedule);
  const now = options.now ?? new Date();
  const occurrences = options.skipPast
    ? all.filter((occurrence) => !isOccurrencePast(occurrence, now))
    : all;
  if (occurrences.length === 0) {
    return { courseId: course.id, courseName: course.name, created: 0, skipped: 0 };
  }

  const keys = occurrences.map((o) => o.seriesId);
  const existing = await repo.findBySeries(keys);
  const existingKeys = new Set(existing.map((t) => t.seriesId));

  const fresh = occurrences.filter((o) => !existingKeys.has(o.seriesId));
  if (fresh.length > 0) {
    await repo.createBatch(fresh.map((o) => occurrenceToInput(course, semester.id, o)));
  }

  return {
    courseId: course.id,
    courseName: course.name,
    created: fresh.length,
    skipped: occurrences.length - fresh.length,
  };
}

/** 全部课程批量生成（「一键生成」按钮用）。 */
export async function generateAllTimeBlocks(
  courses: Course[],
  semester: Semester,
  repo: TaskRepository,
  schedule: Partial<ScheduleConfig> = {},
  options: GenerateOptions = {},
): Promise<GenerateResult[]> {
  const results: GenerateResult[] = [];
  for (const course of courses) {
    results.push(await generateCourseTimeBlocks(course, semester, repo, schedule, options));
  }
  return results;
}
