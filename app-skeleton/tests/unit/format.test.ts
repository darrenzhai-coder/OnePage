import { describe, expect, it } from 'vitest';
import {
  INSUFFICIENT_TEXT,
  UNKNOWN_TEXT,
  formatDate,
  formatDateTimeStamp,
  formatHours,
  formatMinutes,
  formatPercent,
  formatRatioCaption,
  formatWeekRange,
} from '../../src/modules/stats/lib/format';

describe('时长格式化', () => {
  it('分钟按「X 小时 Y 分」展示', () => {
    expect(formatMinutes(45)).toBe('45 分钟');
    expect(formatMinutes(60)).toBe('1 小时');
    expect(formatMinutes(90)).toBe('1 小时 30 分');
    expect(formatMinutes(605)).toBe('10 小时 5 分');
  });

  it('0 / 负数 / 非数字一律显示 0 分钟（不出现 -0 或 NaN）', () => {
    expect(formatMinutes(0)).toBe('0 分钟');
    expect(formatMinutes(-30)).toBe('0 分钟');
    expect(formatMinutes(Number.NaN)).toBe('0 分钟');
    expect(formatMinutes(null)).toBe('0 分钟');
    expect(formatMinutes(undefined)).toBe('0 分钟');
  });

  it('小数分钟四舍五入', () => {
    expect(formatMinutes(59.6)).toBe('1 小时');
    expect(formatMinutes(89.4)).toBe('1 小时 29 分');
  });

  it('小时数保留 1 位小数', () => {
    expect(formatHours(90)).toBe('1.5h');
    expect(formatHours(0)).toBe('0.0h');
    expect(formatHours(Number.NaN)).toBe(UNKNOWN_TEXT);
  });
});

describe('比率格式化', () => {
  it('0-1 比率转百分比', () => {
    expect(formatPercent(0.583)).toBe('58.3%');
    expect(formatPercent(1)).toBe('100.0%');
    expect(formatPercent(0.5, 0)).toBe('50%');
  });

  it('0 显示为 0% 而不是 0.0%', () => {
    expect(formatPercent(0)).toBe('0%');
  });

  it('null / 非数字显示「数据不足」（语义：不能算，不是算出来 0）', () => {
    expect(formatPercent(null)).toBe(INSUFFICIENT_TEXT);
    expect(formatPercent(undefined)).toBe(INSUFFICIENT_TEXT);
    expect(formatPercent(Number.NaN)).toBe(INSUFFICIENT_TEXT);
  });

  it('计数比「完成/总数」', () => {
    expect(formatRatioCaption(7, 12)).toBe('7 / 12');
    expect(formatRatioCaption(0, 0)).toBe('0 / 0');
  });
});

describe('日期展示', () => {
  it('日期显示为「M月D日」', () => {
    expect(formatDate('2025-03-05')).toBe('3月5日');
    expect(formatDate('2025-12-31')).toBe('12月31日');
  });

  it('缺日期显示占位符而不是 undefined', () => {
    expect(formatDate(undefined)).toBe(UNKNOWN_TEXT);
    expect(formatDate('')).toBe(UNKNOWN_TEXT);
  });

  it('周区间显示为「起 – 止」', () => {
    expect(formatWeekRange({ start: '2025-03-03', end: '2025-03-09' })).toBe('3月3日 – 3月9日');
  });

  it('时间戳格式化到分钟，补零', () => {
    expect(formatDateTimeStamp(new Date(2025, 2, 5, 9, 7, 0))).toBe('2025-03-05 09:07');
    expect(formatDateTimeStamp(new Date(2025, 11, 31, 23, 59, 0))).toBe('2025-12-31 23:59');
  });
});
