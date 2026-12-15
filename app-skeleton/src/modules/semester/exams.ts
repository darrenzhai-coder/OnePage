// B3 · 考试安排 → 时间块任务
//
// 规格 F3：「考试安排：手动录入考试时间与地点，甘特图独立泳道展示，自动生成倒计时」。
// 倒计时由甘特侧（A2）按时间块算，我这边负责把考试落成一条**幂等**的时间块任务。
//
// 幂等键与课程块同源（seriesId），保证「重复点生成」不会造出两条一样的考试。

import type { ISODate, Task, TaskInput } from '@contracts/types';
import type { TaskRepository } from './task-repo-port';
import { durationMinutes } from './sections';
import { USE_DATETIME_TIME_BLOCK } from './generate-blocks';

/** 与 B1/B3 其它地方一致的兜底类型 id。 */
const DEFAULT_TYPE_ID = 'type-other';

export interface ExamEntry {
  id: string;
  semesterId: string;
  courseName: string;
  /** 缺省为「<课程>考试」 */
  title?: string;
  date: ISODate;
  /** HH:mm */
  startTime: string;
  /** HH:mm */
  endTime: string;
  location?: string;
}

export const EXAM_TAG = '考试';

export function examSeriesKey(examId: string): string {
  return `exam:${examId}`;
}

export function examTitle(exam: Pick<ExamEntry, 'courseName' | 'title'>): string {
  const custom = (exam.title ?? '').trim();
  if (custom !== '') return custom;
  const course = exam.courseName.trim();
  return course === '' ? '考试' : `${course}考试`;
}

function stamp(date: ISODate, time: string): string {
  return `${date}T${time}:00`;
}

/** 一条考试 → 一条时间块型 TaskInput。 */
export function examToTaskInput(exam: ExamEntry): TaskInput {
  const minutes = durationMinutes(exam.startTime, exam.endTime);
  return {
    title: examTitle(exam),
    form: 'time-block',
    startDate: USE_DATETIME_TIME_BLOCK ? stamp(exam.date, exam.startTime) : exam.date,
    endDate: USE_DATETIME_TIME_BLOCK ? stamp(exam.date, exam.endTime) : exam.date,
    planMinutes: minutes,
    durationSource: 'manual',
    typeId: DEFAULT_TYPE_ID,
    priority: 'high',
    weight: 1,
    skillTags: [],
    subtasks: [],
    tags: [
      EXAM_TAG,
      `时段 ${exam.startTime}-${exam.endTime}`,
      ...(exam.location ? [`地点 ${exam.location}`] : []),
    ],
    crossSemester: false,
    status: 'not-started',
    semesterId: exam.semesterId,
    seriesId: examSeriesKey(exam.id),
    notes: exam.location ? `地点：${exam.location}` : undefined,
  };
}

/** 校验：时间区间必须有效，否则生成出来的块时长是 0。 */
export function examIssue(exam: ExamEntry): string | null {
  if (exam.courseName.trim() === '') return '缺课程名';
  if (!exam.date) return '缺考试日期';
  const minutes = durationMinutes(exam.startTime, exam.endTime);
  if (minutes <= 0) return '结束时间必须晚于开始时间';
  return null;
}

export interface ExamGenerateResult {
  created: number;
  skipped: number;
}

/**
 * 生成考试时间块。幂等：先按 seriesId 查已有任务，命中就跳过。
 * 无效条目（时间区间不合法）直接不计入，避免造出 0 分钟的块。
 */
export async function generateExamBlocks(
  exams: ExamEntry[],
  repo: TaskRepository,
): Promise<ExamGenerateResult> {
  const valid = exams.filter((e) => examIssue(e) === null);
  if (valid.length === 0) return { created: 0, skipped: 0 };

  const existing = await repo.findBySeries(valid.map((e) => examSeriesKey(e.id)));
  const existingKeys = new Set(existing.map((t) => t.seriesId));
  const fresh = valid.filter((e) => !existingKeys.has(examSeriesKey(e.id)));

  if (fresh.length > 0) {
    const created: Task[] = await repo.createBatch(fresh.map((e) => examToTaskInput(e)));
    return { created: created.length, skipped: valid.length - created.length };
  }
  return { created: 0, skipped: valid.length };
}

/** 考试倒计时（天）。已考完返回负数，UI 自己决定怎么显示。 */
export function daysUntil(exam: Pick<ExamEntry, 'date'>, today: ISODate): number {
  const toTime = (iso: ISODate): number | null => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  };
  const a = toTime(exam.date);
  const b = toTime(today);
  if (a === null || b === null) return 0;
  return Math.round((a - b) / 86400000);
}

/** 给学期补一个「学期内所有考试日」用的工具，供 UI 折叠展示。 */
export function sortExams(exams: ExamEntry[]): ExamEntry[] {
  return [...exams].sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}
