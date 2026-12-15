import { describe, expect, it } from 'vitest';

import { isCourseTask, isPastCourseTask } from './course-task';

const NOW = new Date('2026-11-27T12:00:00');

function task(startDate: string, tags: string[]) {
  return { startDate, tags };
}

describe('课程时间块是否已结束', () => {
  it('识别课程任务', () => {
    expect(isCourseTask(task('2026-11-27', ['课程', '时段 14:00-15:40']))).toBe(true);
    expect(isCourseTask(task('2026-11-27', ['摄入']))).toBe(false);
  });

  it('过去日期、今天已结束 → 逾期', () => {
    expect(isPastCourseTask(task('2026-09-07', ['课程', '时段 09:50-12:15']), NOW)).toBe(true);
    expect(
      isPastCourseTask(task('2026-11-27', ['课程', '时段 08:00-09:40']), NOW),
    ).toBe(true);
  });

  it('今天还没结束 / 未来课程 → 不算逾期', () => {
    expect(
      isPastCourseTask(task('2026-11-27', ['课程', '时段 14:00-15:40']), NOW),
    ).toBe(false);
    expect(
      isPastCourseTask(task('2026-12-01', ['课程', '时段 08:00-09:40']), NOW),
    ).toBe(false);
    expect(isPastCourseTask(task('2026-09-07', ['摄入']), NOW)).toBe(false);
  });
});