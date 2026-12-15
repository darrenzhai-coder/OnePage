import { describe, expect, it } from 'vitest';
import {
  buildSectionSlots,
  DEFAULT_SCHEDULE,
  durationMinutes,
  hhmmFromMinutes,
  minutesFromHHmm,
  normalizeSchedule,
  sectionRangeToBlock,
  sectionsOverlap,
} from './sections';

describe('作息表换算', () => {
  it('默认 12 节、08:00 起、45 分钟/节、课间 10 分钟', () => {
    const slots = buildSectionSlots();
    expect(slots).toHaveLength(12);

    // 第 1 节 08:00–08:45
    expect(slots[0]).toEqual({ section: 1, start: '08:00', end: '08:45' });
    // 第 2 节跳过一个课间：08:55–09:40
    expect(slots[1]).toEqual({ section: 2, start: '08:55', end: '09:40' });
    // 第 12 节：08:00 + 11×55 = 18:05
    expect(slots[11]).toEqual({ section: 12, start: '18:05', end: '18:50' });
  });

  it('改配置后整表跟着变', () => {
    const slots = buildSectionSlots({
      firstStartTime: '08:30',
      lessonMinutes: 40,
      breakMinutes: 5,
      sectionCount: 3,
    });
    expect(slots).toEqual([
      { section: 1, start: '08:30', end: '09:10' },
      { section: 2, start: '09:15', end: '09:55' },
      { section: 3, start: '10:00', end: '10:40' },
    ]);
  });

  it('非法配置被规整而不是抛异常', () => {
    const c = normalizeSchedule({
      firstStartTime: '8:00',
      lessonMinutes: 10,
      breakMinutes: 90,
      sectionCount: 0,
    });
    expect(c.firstStartTime).toBe('08:00');
    expect(c.lessonMinutes).toBe(20);
    expect(c.breakMinutes).toBe(60);
    expect(c.sectionCount).toBe(1);

    expect(normalizeSchedule({ firstStartTime: '乱写' }).firstStartTime).toBe(DEFAULT_SCHEDULE.firstStartTime);
    expect(normalizeSchedule({ sectionCount: 99 }).sectionCount).toBe(20);
  });

  it('节次区间 → 时间块', () => {
    expect(sectionRangeToBlock(1, 2)).toEqual({ start: '08:00', end: '09:40', startSection: 1, endSection: 2 });
    // 反着填也一样
    expect(sectionRangeToBlock(2, 1)).toEqual({ start: '08:00', end: '09:40', startSection: 1, endSection: 2 });
    // 越界裁剪
    expect(sectionRangeToBlock(11, 13)).toEqual({ start: '17:10', end: '18:50', startSection: 11, endSection: 12 });
    expect(sectionRangeToBlock(13, 14)).toBeNull();
    expect(sectionRangeToBlock(0, 0)).toBeNull();
  });

  it('时长与重叠判定', () => {
    expect(durationMinutes('08:00', '09:40')).toBe(100);
    expect(durationMinutes('09:40', '08:00')).toBe(0);

    expect(sectionsOverlap({ startSection: 1, endSection: 2 }, { startSection: 3, endSection: 4 })).toBe(false);
    expect(sectionsOverlap({ startSection: 1, endSection: 3 }, { startSection: 2, endSection: 4 })).toBe(true);
    // 首尾相接（共用第 2 节）算冲突
    expect(sectionsOverlap({ startSection: 1, endSection: 2 }, { startSection: 2, endSection: 3 })).toBe(true);
  });

  it('时刻与分钟互转', () => {
    expect(minutesFromHHmm('08:00')).toBe(480);
    expect(minutesFromHHmm('25:00')).toBeNull();
    expect(minutesFromHHmm('08:5')).toBeNull();
    expect(hhmmFromMinutes(1085)).toBe('18:05');
    expect(hhmmFromMinutes(1440)).toBe('00:00');
  });
});
