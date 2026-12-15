// F19.2 空闲时段内核 —— 纯函数。
//
// 空闲时段 = 学期日历内，除去课程（F3）、时间块型任务（F1.6）、
// 睡眠/固定生活块（F10，默认 00:00–07:00）后的连续可用时间。
// 未导入课表时降级为设置的工作时段（默认 08:00–22:00），并提示「导入课表后更准确」。
//
// 数据层只提供「某天被哪些时钟区间占用」，因此本文件不依赖课表/数据库，
// 可被任务抽屉、今日待办、AI 建议、预警共同调用（F19.3）。

import type { ISODate } from '@contracts/types';
import { parseISODate, toISODate } from '../db/dates.ts';

/** 一天内的时钟区间；end 允许 '24:00' 表示当天结束 */
export interface ClockInterval {
  start: string;
  end: string;
}

/** 固定生活块（睡眠等）；weekdays 用 JS 星期（0=周日 … 6=周六），缺省=每天 */
export interface FixedBlock extends ClockInterval {
  id: string;
  title: string;
  weekdays?: number[];
}

export const FIXED_BLOCKS_SETTING_KEY = 'schedule.fixedBlocks.v1';

/** 未导入课表时使用的「工作时段」（F19.2 降级口径，默认 08:00–22:00，可改） */
export const WORK_WINDOW_SETTING_KEY = 'schedule.workWindow.v1';

export const DEFAULT_WORK_WINDOW: ClockInterval = { start: '08:00', end: '22:00' };

export const DEFAULT_FIXED_BLOCKS: FixedBlock[] = [
  { id: 'sleep', title: '睡眠', start: '00:00', end: '07:00' },
];

/** HH:mm → 当天分钟数；'24:00' = 1440。非法返回 null。 */
export function clockToMinutes(value: string): number | null {
  if (value === '24:00') return 1440;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 分钟数 → HH:mm；1440 显示为 24:00。 */
export function minutesToClock(total: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(total)));
  if (clamped === 1440) return '24:00';
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** 把可能跨夜的固定块（如 23:00–07:00）拆成当天可用的区间 */
function expandBlock(block: FixedBlock): ClockInterval[] {
  const s = clockToMinutes(block.start);
  const e = clockToMinutes(block.end);
  if (s === null || e === null || s === e) return [];
  if (e > s) return [{ start: minutesToClock(s), end: minutesToClock(e) }];
  // 跨夜：当天 [start, 24:00] + [00:00, end]
  const parts: ClockInterval[] = [{ start: minutesToClock(s), end: '24:00' }];
  if (e > 0) parts.push({ start: '00:00', end: minutesToClock(e) });
  return parts;
}

function validWeekdays(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const days = value
    .filter((v): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 6)
    .filter((v, i, arr) => arr.indexOf(v) === i);
  return days.length > 0 ? days : undefined;
}

/** 读取并校验持久化的固定块；未存过 → 默认睡眠块 */
export function parseFixedBlocks(raw: string | null | undefined): FixedBlock[] {
  if (raw === null || raw === undefined) return DEFAULT_FIXED_BLOCKS.map((b) => ({ ...b }));
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_FIXED_BLOCKS.map((b) => ({ ...b }));
    const blocks: FixedBlock[] = [];
    parsed.forEach((item, index) => {
      if (typeof item !== 'object' || item === null) return;
      const v = item as Record<string, unknown>;
      const start = typeof v.start === 'string' ? v.start : '';
      const end = typeof v.end === 'string' ? v.end : '';
      if (clockToMinutes(start) === null || clockToMinutes(end) === null) return;
      if (clockToMinutes(start) === clockToMinutes(end)) return;
      blocks.push({
        id: typeof v.id === 'string' && v.id ? v.id : `fixed-${index}`,
        title: typeof v.title === 'string' && v.title ? v.title : `固定块 ${index + 1}`,
        start,
        end,
        weekdays: validWeekdays(v.weekdays),
      });
    });
    return blocks;
  } catch {
    return DEFAULT_FIXED_BLOCKS.map((b) => ({ ...b }));
  }
}

export function serializeFixedBlocks(blocks: readonly FixedBlock[]): string {
  return JSON.stringify(blocks);
}

/** 读取并校验工作时段；未存过或非法 → 默认 08:00–22:00 */
export function parseWorkWindow(raw: string | null | undefined): ClockInterval {
  if (raw === null || raw === undefined) return { ...DEFAULT_WORK_WINDOW };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULT_WORK_WINDOW };
    const v = parsed as Record<string, unknown>;
    const start = typeof v.start === 'string' ? v.start : '';
    const end = typeof v.end === 'string' ? v.end : '';
    const s = clockToMinutes(start);
    const e = clockToMinutes(end);
    if (s === null || e === null || e <= s) return { ...DEFAULT_WORK_WINDOW };
    return { start: minutesToClock(s), end: minutesToClock(e) };
  } catch {
    return { ...DEFAULT_WORK_WINDOW };
  }
}

export function serializeWorkWindow(window: ClockInterval): string {
  return JSON.stringify({ start: window.start, end: window.end });
}

export interface FreeSlot {
  start: string;
  end: string;
  minutes: number;
}

export interface FreeTimeContext {
  fixedBlocks?: readonly FixedBlock[];
  /** 是否已导入课表；false = 降级到工作时段 */
  hasTimetable: boolean;
  workWindow?: ClockInterval;
  /** 学期范围；提供时学期外不计空闲 */
  semester?: { startDate: ISODate; endDate: ISODate };
  /** 某天被课程占用的时钟区间 */
  occupiedOfDate?: (date: ISODate) => ClockInterval[];
  /**
   * 某天被时间块型任务占用的分钟数（数据层只有日期、没有钟点，
   * 因此由调用方按 planMinutes 给出；缺省 0）。
   */
  reservedMinutesOfDate?: (date: ISODate) => number;
}

export interface FreeDay {
  date: ISODate;
  /** JS 星期：0=周日 … 6=周六 */
  weekday: number;
  slots: FreeSlot[];
  totalMinutes: number;
  /** 未导入课表，按工作时段估算 */
  degraded: boolean;
  /** 日期在学期范围外（按 0 空闲处理） */
  outsideSemester: boolean;
}

/** 把区间合并成互不重叠、按起点排序的区间（单位：分钟） */
function mergeIntervals(intervals: ClockInterval[]): Array<{ start: number; end: number }> {
  const normalized = intervals
    .map((i) => ({ start: clockToMinutes(i.start), end: clockToMinutes(i.end) }))
    .filter((i): i is { start: number; end: number } => i.start !== null && i.end !== null && i.end > i.start)
    .sort((a, b) => a.start - b.start);

  const merged: Array<{ start: number; end: number }> = [];
  for (const cur of normalized) {
    const last = merged[merged.length - 1];
    if (last && cur.start <= last.end) {
      last.end = Math.max(last.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function subtract(base: { start: number; end: number }, cuts: Array<{ start: number; end: number }>) {
  let pieces = [base];
  for (const cut of cuts) {
    const next: Array<{ start: number; end: number }> = [];
    for (const piece of pieces) {
      if (cut.end <= piece.start || cut.start >= piece.end) {
        next.push(piece);
        continue;
      }
      if (cut.start > piece.start) next.push({ start: piece.start, end: Math.min(cut.start, piece.end) });
      if (cut.end < piece.end) next.push({ start: Math.max(cut.end, piece.start), end: piece.end });
    }
    pieces = next;
  }
  return pieces.filter((p) => p.end > p.start);
}

/** 从最早的空闲时段开始扣除分钟数（时间块任务只有时长、没有钟点） */
function reserveFromEarliest(slots: FreeSlot[], minutes: number): FreeSlot[] {
  let remaining = Math.max(0, Math.round(minutes));
  if (remaining === 0) return slots;
  const next: FreeSlot[] = [];
  for (const slot of slots) {
    if (remaining <= 0) {
      next.push(slot);
      continue;
    }
    if (remaining >= slot.minutes) {
      remaining -= slot.minutes;
      continue;
    }
    const startMin = clockToMinutes(slot.start) ?? 0;
    next.push({
      start: minutesToClock(startMin + remaining),
      end: slot.end,
      minutes: slot.minutes - remaining,
    });
    remaining = 0;
  }
  return next;
}

/** 某天的空闲时段（精确到分钟，满足 §7.2「误差 ≤ 5 分钟」） */
export function freeSlotsOfDay(date: ISODate, ctx: FreeTimeContext): FreeDay {
  const day = parseISODate(date);
  const weekday = day.getDay();
  const inSemester =
    !ctx.semester || (date >= ctx.semester.startDate && date <= ctx.semester.endDate);

  if (!inSemester) {
    return { date, weekday, slots: [], totalMinutes: 0, degraded: !ctx.hasTimetable, outsideSemester: true };
  }

  const degraded = !ctx.hasTimetable;
  const base = degraded ? (ctx.workWindow ?? DEFAULT_WORK_WINDOW) : { start: '00:00', end: '24:00' };
  const baseStart = clockToMinutes(base.start);
  const baseEnd = clockToMinutes(base.end);
  if (baseStart === null || baseEnd === null || baseEnd <= baseStart) {
    return { date, weekday, slots: [], totalMinutes: 0, degraded, outsideSemester: false };
  }

  const fixed = (ctx.fixedBlocks ?? []).filter(
    (b) => !b.weekdays || b.weekdays.includes(weekday),
  );
  const fixedIntervals = fixed.flatMap(expandBlock);
  const occupied = (ctx.occupiedOfDate?.(date) ?? []).concat(fixedIntervals);

  // 课表占用与固定块可能重叠，先合并再扣减，避免重复扣
  let pieces = subtract({ start: baseStart, end: baseEnd }, mergeIntervals(occupied));
  let slots: FreeSlot[] = pieces.map((p) => ({
    start: minutesToClock(p.start),
    end: minutesToClock(p.end),
    minutes: p.end - p.start,
  }));

  const reserved = ctx.reservedMinutesOfDate?.(date) ?? 0;
  slots = reserveFromEarliest(slots, reserved);

  return {
    date,
    weekday,
    slots,
    totalMinutes: slots.reduce((sum, s) => sum + s.minutes, 0),
    degraded,
    outsideSemester: false,
  };
}

/**
 * [from, to] 之间的空闲分钟数。
 * 首日从 from 时刻起算、末日到 to 时刻止；学期外返回 0。
 */
export function freeMinutesBetween(from: Date, to: Date, ctx: FreeTimeContext): number {
  if (!(to.getTime() > from.getTime())) return 0;
  const fromIso = toISODate(from);
  const toIso = toISODate(to);
  let cursor = fromIso;
  let total = 0;
  let guard = 0;

  while (cursor <= toIso && guard < 4000) {
    guard += 1;
    const day = freeSlotsOfDay(cursor, ctx);
    const dayStart = parseISODate(cursor).getTime();
    for (const slot of day.slots) {
      const s = clockToMinutes(slot.start) ?? 0;
      const e = clockToMinutes(slot.end) ?? 0;
      const absStart = dayStart + s * 60_000;
      const absEnd = dayStart + e * 60_000;
      const lo = Math.max(absStart, from.getTime());
      const hi = Math.min(absEnd, to.getTime());
      if (hi > lo) total += (hi - lo) / 60_000;
    }
    cursor = toISODate(new Date(parseISODate(cursor).getTime() + 86_400_000));
  }

  return Math.round(total);
}

/** 绑定上下文，得到 computeUrgencyBatch 需要的「区间空闲分钟数」回调 */
export function createFreeMinutesBetween(
  ctx: FreeTimeContext,
): (from: Date, to: Date) => number {
  return (from, to) => freeMinutesBetween(from, to, ctx);
}

/** 时长展示：6h20m / 40m */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h${m}m`;
}
