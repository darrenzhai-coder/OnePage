import { describe, expect, it } from 'vitest';
import {
  currentWeek,
  dateOfWeek,
  diffDays,
  formatISODate,
  isoWeekday,
  matchesOddEven,
  parityOf,
  parseISODate,
  weekOfDate,
} from './week-index';
import type { SemesterRange } from './week-index';
import { addDays } from './week-index';

// 2026-09-07 是周一；18 周 ≈ 125 天，期末落在 2027-01-10（周日）
const SEM: SemesterRange = { startDate: '2026-09-07', endDate: '2027-01-10', totalWeeks: 18 };

describe('日期解析（不能用 new Date(string)）', () => {
  it('手工拆出本地日期', () => {
    const d = parseISODate('2026-10-20');
    expect(d?.getFullYear()).toBe(2026);
    expect(d?.getMonth()).toBe(9);
    expect(d?.getDate()).toBe(20);
    expect(formatISODate(d as Date)).toBe('2026-10-20');
  });

  it('非法日期返回 null', () => {
    expect(parseISODate('2026-02-30')).toBeNull();
    expect(parseISODate('2026/10/20')).toBeNull();
    expect(parseISODate('')).toBeNull();
  });

  it('ISO 周几：周日是 7 不是 0', () => {
    expect(isoWeekday(parseISODate('2026-09-07') as Date)).toBe(1);
    expect(isoWeekday(parseISODate('2026-09-13') as Date)).toBe(7);
  });
});

describe('教学周次', () => {
  it('第 1 周从 startDate 当天算起', () => {
    expect(weekOfDate(SEM, '2026-09-07')).toBe(1);
    expect(weekOfDate(SEM, '2026-09-13')).toBe(1);
    expect(weekOfDate(SEM, '2026-09-14')).toBe(2);
    expect(weekOfDate(SEM, '2027-01-10')).toBe(18);
  });

  it('学期外返回 null', () => {
    expect(weekOfDate(SEM, '2026-09-06')).toBeNull();
    expect(weekOfDate(SEM, '2027-01-11')).toBeNull();
  });

  it('当前周次自动计算（规格 F3）', () => {
    expect(currentWeek(SEM, new Date(2026, 8, 7))).toBe(1);
    expect(currentWeek(SEM, new Date(2026, 9, 20))).toBe(7);
    expect(currentWeek(SEM, new Date(2026, 7, 1))).toBeNull();
    expect(currentWeek(SEM, new Date(2027, 2, 1))).toBeNull();
  });

  it('单双周判定', () => {
    expect(parityOf(1)).toBe('odd');
    expect(parityOf(2)).toBe('even');
    expect(matchesOddEven('all', 1)).toBe(true);
    expect(matchesOddEven('all', 2)).toBe(true);
    expect(matchesOddEven('odd', 1)).toBe(true);
    expect(matchesOddEven('odd', 2)).toBe(false);
    expect(matchesOddEven('even', 2)).toBe(true);
  });

  it('第 N 周星期 X 的日期', () => {
    expect(dateOfWeek(SEM, 1, 1)).toBe('2026-09-07');
    expect(dateOfWeek(SEM, 1, 7)).toBe('2026-09-13');
    expect(dateOfWeek(SEM, 2, 1)).toBe('2026-09-14');
    expect(dateOfWeek(SEM, 18, 7)).toBe('2027-01-10');
    // 越界
    expect(dateOfWeek(SEM, 19, 1)).toBeNull();
    expect(dateOfWeek(SEM, 0, 1)).toBeNull();
  });

  it('学期不是周一开学时，开学前的课不算', () => {
    // 2026-09-09 是周三开学
    const wed: SemesterRange = { startDate: '2026-09-09', endDate: '2027-01-12', totalWeeks: 18 };
    // 第 1 周周一在开学之前 → 没有这节课
    expect(dateOfWeek(wed, 1, 1)).toBeNull();
    // 第 1 周周三就是开学当天
    expect(dateOfWeek(wed, 1, 3)).toBe('2026-09-09');
    // 第 2 周周一才第一次出现周一课
    expect(dateOfWeek(wed, 2, 1)).toBe('2026-09-14');
  });

  it('diffDays 与 addDays 跨月安全', () => {
    expect(diffDays(parseISODate('2026-09-07') as Date, parseISODate('2026-10-07') as Date)).toBe(30);
    expect(formatISODate(addDays(parseISODate('2026-12-31') as Date, 1))).toBe('2027-01-01');
  });
});
