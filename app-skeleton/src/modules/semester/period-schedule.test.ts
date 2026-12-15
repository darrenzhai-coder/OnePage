import { describe, expect, it } from 'vitest';

import { DEFAULT_SCHEDULE, normalizeSchedule } from './sections';
import {
  defaultPeriods,
  periodsFromSchedule,
  periodsToSchedule,
  periodsToSectionTimes,
  validatePeriods,
} from './period-schedule';

const NEW_TABLE_PERIODS = [
  {
    key: 'morning' as const,
    startTime: '08:00',
    lessonMinutes: 45,
    breakMinutes: 5,
    sectionCount: 5,
    extraBreaks: [{ afterSection: 2, minutes: 10 }],
  },
  {
    key: 'afternoon' as const,
    startTime: '13:30',
    lessonMinutes: 45,
    breakMinutes: 5,
    sectionCount: 4,
    extraBreaks: [{ afterSection: 2, minutes: 10 }],
  },
  {
    key: 'evening' as const,
    startTime: '18:30',
    lessonMinutes: 45,
    breakMinutes: 5,
    sectionCount: 3,
    extraBreaks: [{ afterSection: 2, minutes: 10 }],
  },
];

describe('上午/下午/晚上三段作息', () => {
  it('默认 5/4/3，且从统一作息推导出段开始时间', () => {
    const periods = defaultPeriods(DEFAULT_SCHEDULE);
    expect(periods.map((p) => p.sectionCount)).toEqual([5, 4, 3]);
    expect(periods[0].startTime).toBe('08:00');
    expect(periods[1].startTime).toBe('12:35');
    expect(periods[2].startTime).toBe('16:15');
  });

  it('三段 + 大课间 → 精确逐节时间（含午休/晚休）', () => {
    const slots = periodsToSectionTimes(NEW_TABLE_PERIODS);
    expect(slots).toHaveLength(12);
    expect(slots[0]).toEqual({ section: 1, start: '08:00', end: '08:45' });
    expect(slots[1]).toEqual({ section: 2, start: '08:50', end: '09:35' });
    // 上午第 2 节后大课间 +5：09:35 → 09:45
    expect(slots[2]).toEqual({ section: 3, start: '09:45', end: '10:30' });
    // 午休：上午 12:10 结束，下午 13:30 开始
    expect(slots[5]).toEqual({ section: 6, start: '13:30', end: '14:15' });
    // 晚休：下午 16:50 结束，晚上 18:30 开始
    expect(slots[9]).toEqual({ section: 10, start: '18:30', end: '19:15' });
    expect(slots[11]).toEqual({ section: 12, start: '20:15', end: '21:00' });
  });

  it('从逐节时间反推三段配置（用于手动编辑器回显）', () => {
    const config = periodsToSchedule({ ...DEFAULT_SCHEDULE, manualOverride: false }, NEW_TABLE_PERIODS);
    expect(config).not.toBeNull();
    const periods = periodsFromSchedule(config!);
    expect(periods.map((p) => p.sectionCount)).toEqual([5, 4, 3]);
    expect(periods.map((p) => p.startTime)).toEqual(['08:00', '13:30', '18:30']);
    expect(periods.map((p) => p.lessonMinutes)).toEqual([45, 45, 45]);
    expect(periods.map((p) => p.breakMinutes)).toEqual([5, 5, 5]);
    expect(periods.map((p) => p.extraBreaks)).toEqual([
      [{ afterSection: 2, minutes: 10 }],
      [{ afterSection: 2, minutes: 10 }],
      [{ afterSection: 2, minutes: 10 }],
    ]);
  });

  it('设置 0 节可关闭晚上', () => {
    const periods = NEW_TABLE_PERIODS.map((p) =>
      p.key === 'evening' ? { ...p, sectionCount: 0 } : p,
    );
    const slots = periodsToSectionTimes(periods);
    expect(slots).toHaveLength(9);
    expect(validatePeriods(periods)).toBeNull();
  });

  it('非法配置给出可读错误', () => {
    expect(validatePeriods(NEW_TABLE_PERIODS.map((p) => ({ ...p, sectionCount: 0 })))).toContain(
      '至少保留一个时段',
    );
    expect(
      validatePeriods(
        NEW_TABLE_PERIODS.map((p) =>
          p.key === 'morning' ? { ...p, extraBreaks: [{ afterSection: 9, minutes: 10 }] } : p,
        ),
      ),
    ).toContain('大课间');
    expect(
      validatePeriods(
        NEW_TABLE_PERIODS.map((p) =>
          p.key === 'afternoon' ? { ...p, startTime: '11:00' } : p,
        ),
      ),
    ).toContain('早于上午结束');
  });

  it('手动配置保存后 manualOverride / periods 能保留', () => {
    const config = periodsToSchedule(DEFAULT_SCHEDULE, NEW_TABLE_PERIODS)!;
    const normalized = normalizeSchedule(config);
    expect(normalized.manualOverride).toBe(true);
    expect(normalized.periods).toHaveLength(3);
    expect(normalized.sectionTimes).toHaveLength(12);
  });
});