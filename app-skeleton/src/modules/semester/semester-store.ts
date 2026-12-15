// B3 · 学期 / 课程 / 考试 / 作息表 的本地状态（A1 的 repository 未交付前的临时实现）
//
// 只做四件事：读、写、种子数据、纯函数式增删改。
// 业务逻辑一律放在 sections.ts / week-index.ts / generate-blocks.ts / exams.ts，
// 这样等 hhy 的 SemesterRepo / CourseRepo 到位时，把这个文件换成 repository 调用即可。

import type { Course, Semester } from '@contracts/types';
import { DEFAULT_SCHEDULE, normalizeSchedule } from './sections';
import type { ScheduleConfig } from './sections';
import type { ExamEntry } from './exams';

const STATE_KEY = 'jcy.semester.state.v1';

export interface SemesterState {
  semesters: Semester[];
  courses: Course[];
  exams: ExamEntry[];
  activeSemesterId: string;
  schedule: ScheduleConfig;
}

/** 空库兜底学期的固定 id：向导完成时要复用它，否则会出现两个 active 学期 */
export const SEEDED_SEMESTER_ID = 'sem-2026-fall';

/**
 * 种子数据刻意用「已经开学 7 周」的学期：
 * 这样当前周次、单双周、历史时间块都有东西可看，演示时不用先手录一个月。
 */
export function seedState(): SemesterState {
  const semester: Semester = {
    id: SEEDED_SEMESTER_ID,
    name: '2026–2027 学年 第一学期',
    academicYear: '2026-2027',
    index: 1,
    startDate: '2026-09-07',
    endDate: '2027-01-10',
    totalWeeks: 18,
    status: 'active',
  };

  const courses: Course[] = [
    {
      id: 'course-c1',
      semesterId: semester.id,
      name: '高等数学',
      teacher: '张老师',
      location: '教三-201',
      weekday: 1,
      startSection: 1,
      endSection: 2,
      oddEven: 'all',
      color: '#4b5563',
      credits: 4,
      courseStatus: 'taking',
      defaultDirection: 'kaoyan',
      defaultInvestment: 'investment',
    },
    {
      id: 'course-c2',
      semesterId: semester.id,
      name: '大学物理',
      teacher: '李老师',
      location: '理科楼-305',
      weekday: 3,
      startSection: 3,
      endSection: 4,
      oddEven: 'odd',
      color: '#0f766e',
      credits: 3,
      courseStatus: 'taking',
      defaultDirection: 'kaoyan',
      defaultInvestment: 'investment',
    },
    {
      id: 'course-c3',
      semesterId: semester.id,
      name: '英语听说',
      teacher: '王老师',
      location: '外语楼-102',
      weekday: 5,
      startSection: 5,
      endSection: 6,
      oddEven: 'even',
      color: '#7c3aed',
      credits: 2,
      courseStatus: 'taking',
      defaultDirection: 'abroad',
      defaultInvestment: 'investment',
    },
  ];

  const exams: ExamEntry[] = [
    {
      id: 'exam-e1',
      semesterId: semester.id,
      courseName: '大学物理',
      date: '2026-11-03',
      startTime: '09:00',
      endTime: '11:00',
      location: '教一-305',
    },
  ];

  return {
    semesters: [semester],
    courses,
    exams,
    activeSemesterId: semester.id,
    schedule: DEFAULT_SCHEDULE,
  };
}

export function loadState(): SemesterState {
  try {
    const raw = globalThis.localStorage?.getItem(STATE_KEY);
    if (!raw) return seedState();
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return seedState();
    const state = parsed as Partial<SemesterState>;
    if (!Array.isArray(state.semesters) || state.semesters.length === 0) return seedState();
    return {
      semesters: state.semesters,
      courses: Array.isArray(state.courses) ? state.courses : [],
      // 旧版本状态里没有 exams 字段，这里必须兜住，否则升级后会白屏
      exams: Array.isArray(state.exams) ? state.exams : [],
      activeSemesterId: state.activeSemesterId ?? state.semesters[0].id,
      schedule: normalizeSchedule(state.schedule ?? {}),
    };
  } catch {
    return seedState();
  }
}

export function saveState(state: SemesterState): void {
  try {
    globalThis.localStorage?.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    /* 存不下不影响当前会话使用 */
  }
}

export function resetState(): SemesterState {
  const seeded = seedState();
  saveState(seeded);
  return seeded;
}

export function activeSemester(state: SemesterState): Semester {
  return state.semesters.find((s) => s.id === state.activeSemesterId) ?? state.semesters[0];
}

export function coursesOf(state: SemesterState): Course[] {
  return state.courses.filter((c) => c.semesterId === state.activeSemesterId);
}

export function examsOf(state: SemesterState): ExamEntry[] {
  return state.exams.filter((e) => e.semesterId === state.activeSemesterId);
}

export function newId(prefix: string): string {
  const c = globalThis.crypto;
  const suffix = c && typeof c.randomUUID === 'function' ? c.randomUUID() : `${Date.now()}`;
  return `${prefix}-${suffix}`;
}

// ---------- 学期 CRUD（纯函数，可直接单测） ----------

export interface SemesterDraft {
  name: string;
  academicYear: string;
  index: number;
  startDate: string;
  endDate: string;
  totalWeeks: number;
}

export const EMPTY_SEMESTER_DRAFT: SemesterDraft = {
  name: '',
  academicYear: '',
  index: 2,
  startDate: '',
  endDate: '',
  totalWeeks: 18,
};

export function draftIssue(draft: SemesterDraft): string | null {
  if (draft.name.trim() === '') return '学期名称不能为空';
  if (draft.academicYear.trim() === '') return '学年不能为空';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.startDate)) return '开学日期格式不对';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.endDate)) return '结束日期格式不对';
  if (draft.endDate <= draft.startDate) return '结束日期必须晚于开学日期';
  if (draft.totalWeeks < 1 || draft.totalWeeks > 30) return '总周数应在 1–30 之间';
  return null;
}

export function makeSemester(draft: SemesterDraft): Semester {
  return {
    id: newId('sem'),
    name: draft.name.trim(),
    academicYear: draft.academicYear.trim(),
    index: draft.index,
    startDate: draft.startDate,
    endDate: draft.endDate,
    totalWeeks: draft.totalWeeks,
    status: 'active',
  };
}

export function upsertSemester(state: SemesterState, semester: Semester): SemesterState {
  const exists = state.semesters.some((s) => s.id === semester.id);
  return {
    ...state,
    semesters: exists
      ? state.semesters.map((s) => (s.id === semester.id ? semester : s))
      : [...state.semesters, semester],
  };
}

/**
 * 删除学期时一并清掉它的课程与考试——否则会在别处留下「孤儿课程」。
 * 如果删的是当前学期，自动切到第一个剩下的；全删光则回退到种子数据（不能让页面空着）。
 */
export function removeSemester(state: SemesterState, id: string): SemesterState {
  const semesters = state.semesters.filter((s) => s.id !== id);
  if (semesters.length === 0) return seedState();

  return {
    ...state,
    semesters,
    courses: state.courses.filter((c) => c.semesterId !== id),
    exams: state.exams.filter((e) => e.semesterId !== id),
    activeSemesterId: state.activeSemesterId === id ? semesters[0].id : state.activeSemesterId,
  };
}

export function setActive(state: SemesterState, id: string): SemesterState {
  if (!state.semesters.some((s) => s.id === id)) return state;
  return { ...state, activeSemesterId: id };
}

export function upsertExam(state: SemesterState, exam: ExamEntry): SemesterState {
  const exists = state.exams.some((e) => e.id === exam.id);
  return {
    ...state,
    exams: exists ? state.exams.map((e) => (e.id === exam.id ? exam : e)) : [...state.exams, exam],
  };
}

export function removeExam(state: SemesterState, id: string): SemesterState {
  return { ...state, exams: state.exams.filter((e) => e.id !== id) };
}
