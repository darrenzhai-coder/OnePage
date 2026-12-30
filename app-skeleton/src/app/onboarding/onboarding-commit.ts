// 首启向导的「写库」部分，与 React 解耦，便于在内存库上做集成测试。
//
// 为什么单独抽出来：
//   验收要求「全新库走完向导后 semesters=1 / courses>=1 / tasks>=2」，
//   如果这段逻辑埋在组件里，只能靠点 UI 才能验证，一旦失败很难区分是逻辑错还是点错了。
//   抽出来后可以在 createMigratedDb() 造的空库上直接断言。
//
// 依赖注入（ports）而不是直接 import 仓储：
//   组件传真实仓储（persistSemester / repoPort.createTask / settings），
//   测试传同一套仓储但挂在临时库上——两边跑的是**同一段逻辑**。

import type { TaskForm } from '@contracts/types';
import { isISODate, toISODate } from '../../lib/db/dates';
import { SEEDED_SEMESTER_ID } from '../../modules/semester/semester-store';
import {
  DEMO_TASK_IDS_KEY,
  mergeDemoIds,
  parseDemoIds,
  type DemoCourseInput,
  type SemesterDraft,
} from './onboarding-model';

export interface OnboardingTaskDraft {
  title: string;
  form: TaskForm;
  dueDate?: string;
  /** 时间块型必填 */
  startDate?: string;
  endDate?: string;
  /** 长期型必填二选一 */
  repeatRule?: string;
  planMinutes?: number;
}

export interface OnboardingPorts {
  newId(): string;
  persistSemester(sem: {
    id: string;
    name: string;
    academicYear: string;
    index: number;
    startDate: string;
    endDate: string;
    totalWeeks: number;
    status: 'active';
  }): Promise<boolean>;
  persistActiveSemester(id: string): Promise<boolean>;
  persistCourse(course: {
    id: string;
    semesterId: string;
    name: string;
    weekday: number;
    startSection: number;
    endSection: number;
    oddEven: 'all';
    color: string;
    courseStatus: 'taking';
  }): Promise<boolean>;
  createTask(
    input: OnboardingTaskDraft & { semesterId: string; crossSemester?: boolean; isCustom?: boolean },
  ): Promise<{ id: string }>;
  getSetting(key: string): Promise<string | null>;
  setSetting(key: string, value: string): Promise<void>;
  /**
   * 只读：库里已有学期的 id。
   * 空库启动时 live-semester-store 会先落一个兜底学期，向导必须复用它，
   * 否则完成后 semesters=2，违反 §7.2 #33 的「全新库 semesters=1」。
   */
  listSemesterIds?(): Promise<string[]>;
}

export interface OnboardingCommitInput {
  semester: SemesterDraft;
  courses: readonly DemoCourseInput[];
  /** 用户勾选的模板（已由 buildTaskTemplates 生成，这里只负责落库） */
  tasks: readonly OnboardingTaskDraft[];
  /** 「自己写一条」的标题，可为空 */
  freeText?: string;
  freeDueDate?: string;
}

export interface OnboardingCommitResult {
  semesterId: string;
  courseCount: number;
  taskIds: string[];
}

const COURSE_COLORS = ['#4b5563', '#047857', '#1d4ed8', '#b45309', '#be123c', '#7c3aed'];

/**
 * 一次性把学期的三件事写进库：学期 → 课程 → 任务，并把任务 id 记进示例列表。
 *
 * 失败语义：学期写失败直接抛（没有学期就没法挂课程和任务）；
 * 课程/任务单条失败也抛——向导是一次性动作，半成品比失败更难解释，
 * 调用方（组件）会把异常显示成 toast，用户可重试。
 */
export async function commitOnboarding(
  ports: OnboardingPorts,
  input: OnboardingCommitInput,
): Promise<OnboardingCommitResult> {
  // 在写入学期、课程和模板任务之前校验手写任务，避免失败重试时重复插入。
  const free = input.freeText?.trim();
  const dueDate = input.freeDueDate || toISODate(new Date());
  if (free && !isISODate(dueDate)) throw new Error('请为手写任务选择有效的截止日期');
  if (free && free.length > 200) throw new Error('任务标题不能超过 200 字');

  // 空库启动时 live-semester-store 已经落了一个兜底学期；向导必须复用它，
  // 否则完成后库里有两条 active 学期（实测 semesters=2，违反 #33 的 semesters=1）。
  const existingIds = ports.listSemesterIds
    ? await ports.listSemesterIds().catch(() => [])
    : [];
  const semesterId =
    existingIds.length === 1 && existingIds[0] === SEEDED_SEMESTER_ID
      ? existingIds[0]
      : ports.newId();
  const ok = await ports.persistSemester({
    id: semesterId,
    name: input.semester.name.trim() || input.semester.name,
    academicYear: input.semester.academicYear,
    index: input.semester.index,
    startDate: input.semester.startDate,
    endDate: input.semester.endDate,
    totalWeeks: input.semester.totalWeeks,
    status: 'active',
  });
  if (!ok) throw new Error('学期写入失败（数据层未就绪）');
  await ports.persistActiveSemester(semesterId);

  for (let i = 0; i < input.courses.length; i += 1) {
    const c = input.courses[i];
    const okCourse = await ports.persistCourse({
      id: ports.newId(),
      semesterId,
      name: c.name,
      weekday: c.weekday,
      startSection: c.startSection,
      endSection: c.endSection,
      oddEven: 'all',
      color: COURSE_COLORS[i % COURSE_COLORS.length],
      courseStatus: 'taking',
    });
    if (!okCourse) throw new Error(`课程「${c.name}」写入失败`);
  }

  const taskIds: string[] = [];
  for (const t of input.tasks) {
    const created = await ports.createTask({
      title: t.title,
      form: t.form,
      dueDate: t.dueDate,
      startDate: t.startDate,
      endDate: t.endDate,
      repeatRule: t.repeatRule,
      planMinutes: t.planMinutes,
      semesterId,
    });
    taskIds.push(created.id);
  }

  // 设置里的“清除示例数据”只应清除勾选的模板任务。
  const demoIds = [...taskIds];
  if (free) {
    const created = await ports.createTask({
      title: free, form: 'deadline', dueDate, semesterId, isCustom: true,
    });
    taskIds.push(created.id);
  }

  const prev = parseDemoIds(await ports.getSetting(DEMO_TASK_IDS_KEY).catch(() => null));
  await ports
    .setSetting(DEMO_TASK_IDS_KEY, JSON.stringify(mergeDemoIds(prev, demoIds)))
    .catch(() => undefined);

  return { semesterId, courseCount: input.courses.length, taskIds };
}

/**
 * 清除示例数据：只删记录在案的 id。
 * 返回实际删除条数（已删/不存在的 id 会被跳过，不计入）。
 */
export async function clearOnboardingDemoTasks(
  ports: Pick<OnboardingPorts, 'getSetting' | 'setSetting'> & {
    softDelete(id: string): Promise<void>;
  },
): Promise<{ requested: number; cleared: number }> {
  const ids = parseDemoIds(await ports.getSetting(DEMO_TASK_IDS_KEY).catch(() => null));
  if (ids.length === 0) {
    await ports.setSetting(DEMO_TASK_IDS_KEY, '[]').catch(() => undefined);
    return { requested: 0, cleared: 0 };
  }
  let cleared = 0;
  for (const id of ids) {
    try {
      await ports.softDelete(id);
      cleared += 1;
    } catch {
      // 单条失败不阻断其余
    }
  }
  await ports.setSetting(DEMO_TASK_IDS_KEY, '[]').catch(() => undefined);
  return { requested: ids.length, cleared };
}
