// F8（v1.0）导入落库：课程表 CSV → 学期状态；任务 CSV / .ics → 任务仓库。
//
// 解析在 src/lib/import/parsers.ts（纯函数、有单测）；这里只做去重、类型解析、
// 校验与写入，并在写入后「回读」确认条数，满足规格的「导入一次并回读」。

import type { Course, TaskInput } from '@contracts/types';
import { validateTaskInput } from '@/lib/db/validate';
import type { ParseIssue, ParsedCourse, ParsedIcsEvent, ParsedTask } from '@/lib/import/parsers';
import { invalidateScheduleSnapshot } from './schedule-service';
import { repoPort } from './repo-port';
import { activeSemester, newId, saveState } from '@/modules/semester/semester-store';
import { loadLiveState, persistCourse } from '@/modules/semester/live-semester-store';

export interface ImportReport {
  created: number;
  skipped: number;
  /** 写入后回读到的条数（用于验收「导入后回读」） */
  readBack: number;
  issues: ParseIssue[];
  message: string;
}

const COURSE_COLORS = ['#4b7bec', '#e74c3c', '#16a085', '#8e44ad', '#f39c12', '#2d98da', '#d35400'];

function courseKey(
  c: Pick<Course, 'name' | 'weekday' | 'startSection' | 'endSection' | 'oddEven' | 'location' | 'teacher'>,
): string {
  // 同一星期/节次可能有多个教学班（如两个「音乐素养」503/501、不同教师），
  // 去重键必须带上地点与教师，不能只按课程名合并。
  return `${c.name.trim()}|${c.weekday}|${c.startSection}|${c.endSection}|${c.oddEven}|${c.location ?? ''}|${c.teacher ?? ''}`;
}

/** 课程表导入：写入当前学期（live=SQLite，浏览器=localStorage 兜底），并按名称+星期+节次去重 */
export async function importCourses(courses: readonly ParsedCourse[], issues: ParseIssue[] = []): Promise<ImportReport> {
  const snap = await loadLiveState();
  const state = snap.state;
  const semesterId = state.activeSemesterId;
  const existing = new Set(state.courses.map(courseKey));
  const added: Course[] = [];

  courses.forEach((c, index) => {
    const key = courseKey(c);
    if (existing.has(key)) return;
    existing.add(key);
    added.push({
      id: newId('course'),
      semesterId,
      name: c.name,
      teacher: c.teacher,
      location: c.location,
      weekday: c.weekday,
      startSection: c.startSection,
      endSection: c.endSection,
      oddEven: c.oddEven,
      color: c.color ?? COURSE_COLORS[index % COURSE_COLORS.length],
      credits: c.credits,
      courseStatus: 'taking',
    });
  });

  if (added.length > 0) {
    if (snap.live) {
      for (const course of added) await persistCourse(course);
    } else {
      saveState({ ...state, courses: [...state.courses, ...added] });
    }
    invalidateScheduleSnapshot();
  }

  const after = (await loadLiveState()).state;
  const current = activeSemester(after);
  const keys = new Set(added.map(courseKey));
  const readBack = after.courses.filter((c) => c.semesterId === current.id && keys.has(courseKey(c))).length;

  return {
    created: added.length,
    skipped: courses.length - added.length,
    readBack,
    issues,
    message: `课程导入完成：新增 ${added.length} 门，跳过重复 ${courses.length - added.length} 门，回读 ${readBack} 门`,
  };
}

function parsedTaskToInput(task: ParsedTask, types: { id: string; name: string }[]): TaskInput {
  const matched =
    types.find((t) => t.name === task.typeName) ??
    types.find((t) => task.typeName && t.name.includes(task.typeName)) ??
    types.find((t) => t.name === '未分类') ??
    types[0];

  const startDate =
    task.form === 'long-term' ? (task.startDate ?? task.dueDate) : task.startDate;
  return {
    title: task.title,
    form: task.form,
    typeId: matched?.id ?? '',
    dueDate: task.dueDate ?? (task.form === 'long-term' ? task.endDate : undefined),
    startDate,
    endDate: task.endDate,
    planMinutes: task.planMinutes,
    priority: task.priority,
    weight: task.weight,
    direction: task.direction,
    investment: task.investment,
    tags: task.tags,
    notes: task.notes,
    crossSemester: task.form === 'long-term',
    skillTags: [],
    subtasks: [],
  };
}

async function writeTasks(
  parsed: readonly ParsedTask[],
  issues: ParseIssue[],
  source: string,
): Promise<ImportReport> {
  const [types, existing] = await Promise.all([repoPort.getTaskTypes(), repoPort.getTasks()]);
  const seen = new Set(
    existing.map((t) => `${t.title.trim()}|${t.dueDate ?? t.startDate ?? ''}`.toLowerCase()),
  );
  const importedKeys = new Set<string>();
  let created = 0;
  let skipped = 0;
  const writeIssues = [...issues];

  for (const task of parsed) {
    const dedupe = `${task.title.trim()}|${task.dueDate ?? task.startDate ?? ''}`.toLowerCase();
    if (seen.has(dedupe)) {
      skipped += 1;
      continue;
    }
    const input = parsedTaskToInput(task, types);
    const validation = validateTaskInput(input);
    if (validation.length > 0) {
      writeIssues.push({ line: 0, message: `「${task.title}」${validation.map((v) => v.message).join('；')}` });
      skipped += 1;
      continue;
    }
    try {
      await repoPort.createTask(input);
      created += 1;
      seen.add(dedupe);
      importedKeys.add(dedupe);
    } catch (err) {
      writeIssues.push({
        line: 0,
        message: `「${task.title}」写入失败：${err instanceof Error ? err.message : String(err)}`,
      });
      skipped += 1;
    }
  }

  const after = await repoPort.getTasks();
  const readBack = after.filter((t) =>
    importedKeys.has(`${t.title.trim()}|${t.dueDate ?? t.startDate ?? ''}`.toLowerCase()),
  ).length;

  return {
    created,
    skipped,
    readBack,
    issues: writeIssues,
    message: `${source}导入完成：新增 ${created} 条，跳过 ${skipped} 条，回读 ${readBack} 条`,
  };
}

export function importTaskCsv(tasks: readonly ParsedTask[], issues: ParseIssue[] = []): Promise<ImportReport> {
  return writeTasks(tasks, issues, '任务 CSV ');
}

/** .ics 事件 → 截止型任务（截止日 = DTSTART；描述与地点并入备注） */
export function icsEventsToTasks(events: readonly ParsedIcsEvent[]): ParsedTask[] {
  const seen = new Set<string>();
  const out: ParsedTask[] = [];
  for (const event of events) {
    const key = `${event.uid ?? ''}|${event.title}|${event.date}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const notes = [event.description, event.location ? `地点：${event.location}` : '']
      .filter(Boolean)
      .join('\n');
    out.push({
      title: event.title,
      form: 'deadline',
      dueDate: event.date,
      priority: 'medium',
      tags: ['日历导入'],
      notes: notes || undefined,
      weight: 1,
    });
  }
  return out;
}

export function importIcs(events: readonly ParsedIcsEvent[], issues: ParseIssue[] = []): Promise<ImportReport> {
  return writeTasks(icsEventsToTasks(events), issues, '.ics 日历');
}
