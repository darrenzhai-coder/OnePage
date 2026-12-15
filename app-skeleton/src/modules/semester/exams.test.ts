import { describe, expect, it } from 'vitest';
import type { TaskInput } from '@contracts/types';
import {
  daysUntil,
  examIssue,
  examSeriesKey,
  examTitle,
  examToTaskInput,
  generateExamBlocks,
  sortExams,
} from './exams';
import type { ExamEntry } from './exams';
import { MockTaskStore } from './mock-task-store';

function makeExam(over: Partial<ExamEntry> = {}): ExamEntry {
  return {
    id: 'e1',
    semesterId: 's1',
    courseName: '大学物理',
    date: '2026-11-03',
    startTime: '09:00',
    endTime: '11:00',
    location: '教一-305',
    ...over,
  };
}

describe('examTitle', () => {
  it('默认用「课程名考试」', () => {
    expect(examTitle({ courseName: '大学物理' })).toBe('大学物理考试');
  });

  it('自定义标题优先', () => {
    expect(examTitle({ courseName: '大学物理', title: '期中考试' })).toBe('期中考试');
  });

  it('课程为空时退化', () => {
    expect(examTitle({ courseName: '  ' })).toBe('考试');
  });
});

describe('examToTaskInput', () => {
  it('落成时间块型，带时长与幂等键', () => {
    const input = examToTaskInput(makeExam());
    expect(input.form).toBe('time-block');
    expect(input.planMinutes).toBe(120);
    expect(input.seriesId).toBe(examSeriesKey('e1'));
    expect(input.seriesId).toBe('exam:e1');
    expect(input.priority).toBe('high');
    expect(input.semesterId).toBe('s1');
  });

  it('标签与备注带时段和地点（甘特侧据此画独立泳道）', () => {
    const input = examToTaskInput(makeExam());
    expect(input.tags).toContain('考试');
    expect(input.tags).toContain('时段 09:00-11:00');
    expect(input.tags).toContain('地点 教一-305');
    expect(input.notes).toContain('教一-305');
  });

  it('没有地点时不写空标签', () => {
    const input: TaskInput = examToTaskInput(makeExam({ location: undefined }));
    expect(input.tags?.some((t) => t.startsWith('地点'))).toBe(false);
  });
});

describe('examIssue · 校验', () => {
  it('正常条目没问题', () => {
    expect(examIssue(makeExam())).toBeNull();
  });

  it('缺课程 / 结束早于开始 都会被拦', () => {
    expect(examIssue(makeExam({ courseName: ' ' }))).toBe('缺课程名');
    expect(examIssue(makeExam({ startTime: '11:00', endTime: '09:00' }))).toBe(
      '结束时间必须晚于开始时间',
    );
  });
});

describe('generateExamBlocks · 幂等', () => {
  it('第一次生成 2 条', async () => {
    const repo = new MockTaskStore({ persist: false });
    const exams = [makeExam(), makeExam({ id: 'e2', courseName: '高等数学' })];
    const result = await generateExamBlocks(exams, repo);
    expect(result).toMatchObject({ created: 2, skipped: 0 });
    expect(await repo.count()).toBe(2);
  });

  it('重复执行不重复生成', async () => {
    const repo = new MockTaskStore({ persist: false });
    const exams = [makeExam()];
    await generateExamBlocks(exams, repo);
    const second = await generateExamBlocks(exams, repo);
    expect(second).toMatchObject({ created: 0, skipped: 1 });
    expect(await repo.count()).toBe(1);
  });

  it('无效考试不生成，也不计数', async () => {
    const repo = new MockTaskStore({ persist: false });
    const result = await generateExamBlocks([makeExam({ startTime: '11:00', endTime: '09:00' })], repo);
    expect(result).toMatchObject({ created: 0, skipped: 0 });
    expect(await repo.count()).toBe(0);
  });

  it('课程块与考试块互不干扰', async () => {
    const repo = new MockTaskStore({ persist: false });
    await repo.createBatch([
      {
        title: '课程块',
        form: 'time-block',
        typeId: 'type-other',
        priority: 'medium',
        weight: 1,
        skillTags: [],
        subtasks: [],
        tags: [],
        crossSemester: false,
        seriesId: 'course:c1:2026-09-07',
      },
    ]);
    await generateExamBlocks([makeExam()], repo);
    expect(await repo.count()).toBe(2);
  });
});

describe('daysUntil / sortExams', () => {
  it('倒计时按天算', () => {
    expect(daysUntil({ date: '2026-11-03' }, '2026-10-20')).toBe(14);
    expect(daysUntil({ date: '2026-10-20' }, '2026-10-20')).toBe(0);
    expect(daysUntil({ date: '2026-10-01' }, '2026-10-20')).toBe(-19);
  });

  it('按日期时间排序，不改原数组', () => {
    const list = [
      makeExam({ id: 'b', date: '2026-11-10' }),
      makeExam({ id: 'a', date: '2026-11-03' }),
      makeExam({ id: 'c', date: '2026-11-03', startTime: '14:00', endTime: '16:00' }),
    ];
    const sorted = sortExams(list);
    expect(sorted.map((e) => e.id)).toEqual(['a', 'c', 'b']);
    expect(list[0].id).toBe('b');
  });
});
