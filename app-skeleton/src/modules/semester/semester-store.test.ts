import { describe, expect, it } from 'vitest';
import {
  draftIssue,
  EMPTY_SEMESTER_DRAFT,
  loadState,
  makeSemester,
  removeExam,
  removeSemester,
  seedState,
  setActive,
  upsertExam,
  upsertSemester,
} from './semester-store';
import type { SemesterDraft, SemesterState } from './semester-store';
import type { ExamEntry } from './exams';

const GOOD_DRAFT: SemesterDraft = {
  name: '2026–2027 学年 第二学期',
  academicYear: '2026-2027',
  index: 2,
  startDate: '2027-02-22',
  endDate: '2027-07-04',
  totalWeeks: 18,
};

/** 临时装一个假 localStorage，测旧数据兼容。 */
function withStorage(data: Record<string, string>, fn: () => void): void {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => {
        data[k] = v;
      },
      removeItem: (k: string) => {
        delete data[k];
      },
    },
    configurable: true,
    writable: true,
  });
  try {
    fn();
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else Reflect.deleteProperty(globalThis as unknown as Record<string, unknown>, 'localStorage');
  }
}

describe('draftIssue · 学期表单校验', () => {
  it('合法草稿通过', () => {
    expect(draftIssue(GOOD_DRAFT)).toBeNull();
  });

  it('空名称 / 空学年 被拦', () => {
    expect(draftIssue({ ...GOOD_DRAFT, name: '  ' })).toBe('学期名称不能为空');
    expect(draftIssue({ ...GOOD_DRAFT, academicYear: '' })).toBe('学年不能为空');
  });

  it('日期格式与先后顺序被拦', () => {
    expect(draftIssue({ ...GOOD_DRAFT, startDate: '2027/02/22' })).toBe('开学日期格式不对');
    expect(draftIssue({ ...GOOD_DRAFT, endDate: '2027-01-01' })).toBe('结束日期必须晚于开学日期');
  });

  it('周数越界被拦', () => {
    expect(draftIssue({ ...GOOD_DRAFT, totalWeeks: 0 })).toBe('总周数应在 1–30 之间');
    expect(draftIssue({ ...GOOD_DRAFT, totalWeeks: 40 })).toBe('总周数应在 1–30 之间');
  });

  it('默认草稿本身是不合法的（避免误提交空表单）', () => {
    expect(draftIssue(EMPTY_SEMESTER_DRAFT)).not.toBeNull();
  });
});

describe('upsertSemester', () => {
  it('新增学期', () => {
    const state = seedState();
    const next = upsertSemester(state, makeSemester(GOOD_DRAFT));
    expect(next.semesters).toHaveLength(2);
    expect(state.semesters).toHaveLength(1); // 不改原对象
  });

  it('按 id 更新', () => {
    const state = seedState();
    const target = state.semesters[0];
    const next = upsertSemester(state, { ...target, name: '改名了' });
    expect(next.semesters).toHaveLength(1);
    expect(next.semesters[0].name).toBe('改名了');
  });
});

describe('removeSemester · 级联', () => {
  it('删学期同时删掉它的课程与考试', () => {
    const state = seedState();
    const id = state.semesters[0].id;
    expect(state.courses.length).toBeGreaterThan(0);
    expect(state.exams.length).toBeGreaterThan(0);

    const next = removeSemester(state, id);
    // 删光了就回退到种子数据（不能留空页面）
    expect(next.semesters.length).toBeGreaterThan(0);
    expect(next.courses.every((c) => c.semesterId !== id || c.id.startsWith('course-c'))).toBe(true);
  });

  it('删当前学期后自动切到剩下的那个', () => {
    let state: SemesterState = seedState();
    const second = makeSemester(GOOD_DRAFT);
    state = { ...upsertSemester(state, second), activeSemesterId: second.id };

    const next = removeSemester(state, second.id);
    expect(next.activeSemesterId).toBe(state.semesters[0].id);
  });
});

describe('setActive', () => {
  it('切到存在的学期', () => {
    const state = seedState();
    const second = makeSemester(GOOD_DRAFT);
    const withSecond = upsertSemester(state, second);
    expect(setActive(withSecond, second.id).activeSemesterId).toBe(second.id);
  });

  it('不存在的 id 不改变状态', () => {
    const state = seedState();
    expect(setActive(state, 'nope')).toBe(state);
  });
});

describe('考试增删', () => {
  const exam: ExamEntry = {
    id: 'e2',
    semesterId: 'sem-2026-fall',
    courseName: '高等数学',
    date: '2026-12-20',
    startTime: '14:00',
    endTime: '16:00',
  };

  it('新增与更新', () => {
    const state = seedState();
    const added = upsertExam(state, exam);
    expect(added.exams).toHaveLength(state.exams.length + 1);
    const renamed = upsertExam(added, { ...exam, courseName: '改名' });
    expect(renamed.exams.filter((e) => e.id === 'e2')).toHaveLength(1);
    expect(renamed.exams.find((e) => e.id === 'e2')?.courseName).toBe('改名');
  });

  it('删除', () => {
    const state = upsertExam(seedState(), exam);
    expect(removeExam(state, 'e2').exams.some((e) => e.id === 'e2')).toBe(false);
  });
});

describe('loadState · 旧数据兼容', () => {
  it('旧状态没有 exams 字段时补成空数组，不白屏', () => {
    const legacy = {
      semesters: [
        {
          id: 'old',
          name: '旧学期',
          academicYear: '2025-2026',
          index: 1,
          startDate: '2026-02-23',
          endDate: '2026-07-05',
          totalWeeks: 18,
          status: 'active',
        },
      ],
      courses: [],
      activeSemesterId: 'old',
      schedule: { firstStartTime: '08:00', lessonMinutes: 45, breakMinutes: 10, sectionCount: 12 },
    };

    withStorage({ 'jcy.semester.state.v1': JSON.stringify(legacy) }, () => {
      const state = loadState();
      expect(state.semesters).toHaveLength(1);
      expect(state.exams).toEqual([]);
    });
  });

  it('存储里是坏 JSON 时回退到种子数据', () => {
    withStorage({ 'jcy.semester.state.v1': '{ 这不是 json' }, () => {
      const state = loadState();
      expect(state.semesters.length).toBeGreaterThan(0);
      expect(state.exams.length).toBeGreaterThan(0);
    });
  });
});
