import { describe, expect, it } from 'vitest';
import {
  addDays,
  compareISODate,
  diffInDays,
  endOfWeek,
  formatWeekLabel,
  isISODate,
  isSameWeek,
  isWithin,
  parseISODate,
  recentWeeks,
  shiftWeek,
  startOfWeek,
  timestampToDate,
  toISODate,
  todayISODate,
  weekday,
  weekWindow,
} from '../../src/modules/stats/lib/dates';

describe('日期解析（关键纯函数）', () => {
  it('接受合法 YYYY-MM-DD', () => {
    expect(parseISODate('2025-03-05')).toEqual({ year: 2025, month: 3, day: 5 });
    expect(isISODate('2025-03-05')).toBe(true);
  });

  it('拒绝格式正确但不存在的日期与宽松格式', () => {
    expect(parseISODate('2025-02-30')).toBeNull();
    expect(parseISODate('2025-2-5')).toBeNull();
    expect(parseISODate('2025/03/05')).toBeNull();
    expect(parseISODate('')).toBeNull();
    expect(parseISODate(null)).toBeNull();
    expect(parseISODate(20250305)).toBeNull();
    expect(isISODate('2025-13-01')).toBe(false);
  });

  it('闰年 2 月 29 日按年份判定', () => {
    expect(isISODate('2024-02-29')).toBe(true);
    expect(isISODate('2025-02-29')).toBe(false);
  });

  it('时间戳只取日期部分', () => {
    expect(timestampToDate('2025-03-05T09:30:00')).toBe('2025-03-05');
    expect(timestampToDate('2025-03-05')).toBe('2025-03-05');
    expect(timestampToDate('bad-value')).toBeNull();
    expect(timestampToDate(undefined)).toBeNull();
  });
});

describe('日期运算', () => {
  it('加减天数可跨月跨年', () => {
    expect(addDays('2025-03-05', 3)).toBe('2025-03-08');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
    expect(addDays('2025-01-01', -1)).toBe('2024-12-31');
  });

  it('天数差与比较', () => {
    expect(diffInDays('2025-02-26', '2025-03-05')).toBe(7);
    expect(diffInDays('2025-03-05', '2025-02-26')).toBe(-7);
    expect(compareISODate('2025-03-05', '2025-03-05')).toBe(0);
    expect(compareISODate('2025-03-04', '2025-03-05')).toBe(-1);
    expect(compareISODate('2025-03-06', '2025-03-05')).toBe(1);
  });

  it('weekday 以周一为 1', () => {
    expect(weekday('2025-03-03')).toBe(1);
    expect(weekday('2025-03-05')).toBe(3);
    expect(weekday('2025-03-09')).toBe(7);
  });
});

describe('周窗口', () => {
  it('默认周一为周首', () => {
    expect(startOfWeek('2025-03-05')).toBe('2025-03-03');
    expect(endOfWeek('2025-03-05')).toBe('2025-03-09');
    expect(weekWindow('2025-03-09')).toEqual({ start: '2025-03-03', end: '2025-03-09' });
  });

  it('支持周日为周首', () => {
    expect(startOfWeek('2025-03-05', 7)).toBe('2025-03-02');
    expect(endOfWeek('2025-03-05', 7)).toBe('2025-03-08');
  });

  it('isWithin 边界包含首尾', () => {
    const window = weekWindow('2025-03-05');
    expect(isWithin('2025-03-03', window)).toBe(true);
    expect(isWithin('2025-03-09', window)).toBe(true);
    expect(isWithin('2025-03-02', window)).toBe(false);
    expect(isWithin('2025-03-10', window)).toBe(false);
  });

  it('shiftWeek 前后移动整周', () => {
    expect(shiftWeek('2025-03-05', -1)).toBe('2025-02-26');
    expect(shiftWeek('2025-03-05', 1)).toBe('2025-03-12');
  });

  it('recentWeeks 返回由旧到新的连续窗口', () => {
    const weeks = recentWeeks('2025-03-05', 4);
    expect(weeks.map((item) => item.start)).toEqual([
      '2025-02-10',
      '2025-02-17',
      '2025-02-24',
      '2025-03-03',
    ]);
    expect(weeks[3]?.end).toBe('2025-03-09');
  });

  it('isSameWeek 判定同一周', () => {
    expect(isSameWeek('2025-03-03', '2025-03-09')).toBe(true);
    expect(isSameWeek('2025-03-02', '2025-03-03')).toBe(false);
  });

  it('同一周的首尾恒为 7 天', () => {
    const window = weekWindow('2024-12-31');
    expect(diffInDays(window.start, window.end)).toBe(6);
  });
});

describe('格式化与本地今天', () => {
  it('周标签与日期标签使用中文', () => {
    expect(formatWeekLabel({ start: '2025-03-03', end: '2025-03-09' })).toBe('3月3日 – 3月9日');
  });

  it('todayISODate / toISODate 取本地日期（不受 UTC 偏移影响）', () => {
    const date = new Date(2025, 2, 5, 23, 30, 0);
    expect(toISODate(date)).toBe('2025-03-05');
    expect(todayISODate(date)).toBe('2025-03-05');
    expect(todayISODate(new Date(2025, 0, 1, 0, 5, 0))).toBe('2025-01-01');
  });
});
