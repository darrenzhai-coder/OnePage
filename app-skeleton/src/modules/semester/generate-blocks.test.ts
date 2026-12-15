import { describe, expect, it } from 'vitest';
import type { Course, Semester } from '@contracts/types';
import {
  enumerateOccurrences,
  generateAllTimeBlocks,
  generateCourseTimeBlocks,
  occurrenceToInput,
  seriesKey,
  USE_DATETIME_TIME_BLOCK,
} from './generate-blocks';
import { MockTaskStore } from './mock-task-store';
import type { TaskRepository } from './task-repo-port';

const SEM: Semester = {
  id: 's1',
  name: '2026-2027 学年第一学期',
  academicYear: '2026-2027',
  index: 1,
  startDate: '2026-09-07',
  endDate: '2027-01-10',
  totalWeeks: 18,
  status: 'active',
};

function makeCourse(over: Partial<Course> = {}): Course {
  return {
    id: 'c1',
    semesterId: 's1',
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
    ...over,
  };
}

/** 每个用例一个干净的内存仓库，互不影响。 */
function freshRepo(): TaskRepository {
  return new MockTaskStore({ persist: false });
}

describe('enumerateOccurrences', () => {
  it('每周课 → 18 次，首末日期正确', () => {
    const occ = enumerateOccurrences(makeCourse(), SEM);
    expect(occ).toHaveLength(18);
    expect(occ[0]).toEqual({
      date: '2026-09-07',
      week: 1,
      startTime: '08:00',
      endTime: '09:40',
      seriesId: 'course:c1:2026-09-07',
    });
    expect(occ[17].date).toBe('2027-01-04'); // 第 18 周周一
  });

  it('单周课只出现在奇数周', () => {
    const occ = enumerateOccurrences(makeCourse({ oddEven: 'odd' }), SEM);
    expect(occ).toHaveLength(9);
    expect(occ.map((o) => o.week)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17]);
    expect(occ[0].date).toBe('2026-09-07');
    expect(occ[8].date).toBe('2026-12-28');
  });

  it('双周课只出现在偶数周，且第一次是第 2 周', () => {
    const occ = enumerateOccurrences(makeCourse({ oddEven: 'even' }), SEM);
    expect(occ).toHaveLength(9);
    expect(occ[0].week).toBe(2);
    expect(occ[0].date).toBe('2026-09-14');
  });

  it('作息表改动会改变时间块时刻', () => {
    const occ = enumerateOccurrences(makeCourse({ startSection: 3, endSection: 4 }), SEM, {
      firstStartTime: '07:50',
    });
    // 第 3 节 = 07:50 + 2×55 = 09:40，第 3 节结束 10:25，第 4 节 10:35–11:20
    expect(occ[0].startTime).toBe('09:40');
    expect(occ[0].endTime).toBe('11:20');
  });

  it('节次越界（13–14 节）不生成任何块', () => {
    expect(enumerateOccurrences(makeCourse({ startSection: 13, endSection: 14 }), SEM)).toHaveLength(0);
  });

  it('学期周数决定总数', () => {
    const short: Semester = { ...SEM, totalWeeks: 3, endDate: '2026-09-27' };
    expect(enumerateOccurrences(makeCourse(), short)).toHaveLength(3);
  });
});

describe('occurrenceToInput', () => {
  it('时间块任务的字段符合契约必填与来源标记', () => {
    const course = makeCourse();
    const [occ] = enumerateOccurrences(course, SEM);
    const input = occurrenceToInput(course, SEM.id, occ);

    expect(input.title).toBe('高等数学');
    expect(input.form).toBe('time-block');
    expect(input.planMinutes).toBe(100);
    expect(input.semesterId).toBe('s1');
    expect(input.seriesId).toBe('course:c1:2026-09-07');
    expect(input.typeId).toBe('type-other');
    expect(input.priority).toBe('medium');
    expect(input.tags).toContain('课程');
    expect(input.tags).toContain('节次 1-2');
    expect(input.tags).toContain('时段 08:00-09:40');
    expect(input.tags).toContain('第1周');
    expect(input.notes).toContain('张老师');
    expect(input.notes).toContain('教三-201');
  });

  it('默认只写日期（契约未批准宽化前不偷偷塞时刻）', () => {
    const course = makeCourse();
    const [occ] = enumerateOccurrences(course, SEM);
    const input = occurrenceToInput(course, SEM.id, occ);

    expect(USE_DATETIME_TIME_BLOCK).toBe(false);
    expect(input.startDate).toBe('2026-09-07');
    expect(input.startDate).not.toContain('T');
    expect(input.endDate).toBe('2026-09-07');
  });

  it('课程默认方向与投资属性被任务继承', () => {
    const course = makeCourse({ defaultDirection: 'kaoyan', defaultInvestment: 'investment' });
    const [occ] = enumerateOccurrences(course, SEM);
    const input = occurrenceToInput(course, SEM.id, occ);
    expect(input.direction).toBe('kaoyan');
    expect(input.investment).toBe('investment');
  });
});

describe('generateCourseTimeBlocks · 幂等', () => {
  it('第一次生成 18 条', async () => {
    const repo = freshRepo();
    const result = await generateCourseTimeBlocks(makeCourse(), SEM, repo);
    expect(result).toMatchObject({ created: 18, skipped: 0 });
  });

  it('重复执行不产生重复任务（核心验收项）', async () => {
    const repo = freshRepo();
    const store = repo as MockTaskStore;

    await generateCourseTimeBlocks(makeCourse(), SEM, repo);
    expect(await store.count()).toBe(18);

    const second = await generateCourseTimeBlocks(makeCourse(), SEM, repo);
    expect(second.created).toBe(0);
    expect(second.skipped).toBe(18);
    expect(await store.count()).toBe(18);

    // 第三次也一样
    const third = await generateCourseTimeBlocks(makeCourse(), SEM, repo);
    expect(third.created).toBe(0);
    expect(await store.count()).toBe(18);
  });

  it('改了作息表再生成 → 已生成的跳过，只补差集', async () => {
    const repo = freshRepo();
    const store = repo as MockTaskStore;

    await generateCourseTimeBlocks(makeCourse({ oddEven: 'odd' }), SEM, repo);
    expect(await store.count()).toBe(9);

    // 从单周改成每周：9 条已存在，应新增 9 条
    const result = await generateCourseTimeBlocks(makeCourse(), SEM, repo);
    expect(result.created).toBe(9);
    expect(result.skipped).toBe(9);
    expect(await store.count()).toBe(18);
  });

  it('两门课同一节次互不干扰', async () => {
    const repo = freshRepo();
    const store = repo as MockTaskStore;

    await generateCourseTimeBlocks(makeCourse({ id: 'c1', name: '高等数学' }), SEM, repo);
    await generateCourseTimeBlocks(makeCourse({ id: 'c2', name: '大学物理' }), SEM, repo);
    expect(await store.count()).toBe(36);
    expect(seriesKey('c1', '2026-09-07')).not.toBe(seriesKey('c2', '2026-09-07'));
  });

  it('没有可生成的课时返回 0，不报错', async () => {
    const repo = freshRepo();
    const result = await generateCourseTimeBlocks(makeCourse({ startSection: 13, endSection: 14 }), SEM, repo);
    expect(result).toMatchObject({ created: 0, skipped: 0 });
  });

  it('generateAllTimeBlocks 汇总多门课', async () => {
    const repo = freshRepo();
    const results = await generateAllTimeBlocks(
      [makeCourse({ id: 'c1' }), makeCourse({ id: 'c2', weekday: 3, oddEven: 'even' })],
      SEM,
      repo,
    );
    expect(results).toHaveLength(2);
    expect(results[0].created).toBe(18);
    expect(results[1].created).toBe(9);
  });
});

describe('逾期课程不生成待办', () => {
  it('skipPast：已经上完的课程不再写入时间块', async () => {
    const repo = freshRepo();
    const result = await generateCourseTimeBlocks(
      makeCourse(),
      SEM,
      repo,
      {},
      { skipPast: true, now: new Date('2026-10-01T00:00:00') },
    );
    expect(result.created).toBe(14);
    const tasks = await repo.listByRange('2026-09-01', '2027-01-31');
    expect(tasks.every((task) => (task.startDate ?? '') >= '2026-10-05')).toBe(true);
  });
});
