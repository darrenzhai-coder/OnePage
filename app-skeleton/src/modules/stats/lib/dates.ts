// 统计模块的日期工具（纯函数、无副作用）。
// 约定（与 contracts/db-schema.sql 一致）：数据库统一存本地日期 ISO 字符串 YYYY-MM-DD，不混用 UTC。
// 实现要点：解析与加减一律走 UTC 毫秒，避免夏令时/时区造成「差一天」；只有「今天」取本地日期。
import type { ISODate } from '@contracts/types';

// 便于本模块其它文件直接从 './dates' 取日期类型，避免各处重复写 @contracts/types
export type { ISODate };

export interface DateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

export interface WeekWindow {
  start: ISODate; // 含
  end: ISODate; // 含
}

/** 周起始日：1 = 周一，7 = 周日。默认周一（与课表/教学周一致）。 */
export type WeekStartsOn = 1 | 2 | 3 | 4 | 5 | 6 | 7;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function parseISODate(value: unknown): DateParts | null {
  if (typeof value !== 'string') return null;
  const matched = ISO_DATE_RE.exec(value);
  if (!matched) return null;
  const year = Number(matched[1]);
  const month = Number(matched[2]);
  const day = Number(matched[3]);
  const stamp = new Date(Date.UTC(year, month - 1, day));
  // 反向校验，拦掉 2025-02-30 这类「格式对但不存在」的日期
  if (
    stamp.getUTCFullYear() !== year ||
    stamp.getUTCMonth() !== month - 1 ||
    stamp.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function isISODate(value: unknown): value is ISODate {
  return parseISODate(value) !== null;
}

function toUtcMs(value: ISODate): number {
  const parts = parseISODate(value);
  if (!parts) throw new Error(`非法日期: ${String(value)}`);
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

function fromUtcMs(ms: number): ISODate {
  const date = new Date(ms);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 本地时区的「今天」（打包后用户机器时区即本地时区）。 */
export function toISODate(date: Date): ISODate {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayISODate(now: Date = new Date()): ISODate {
  return toISODate(now);
}

/** 时间戳（YYYY-MM-DDTHH:mm:ss）取日期部分，非法返回 null。 */
export function timestampToDate(value: unknown): ISODate | null {
  if (typeof value !== 'string') return null;
  const candidate = value.slice(0, 10);
  return isISODate(candidate) ? candidate : null;
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromUtcMs(toUtcMs(date) + Math.trunc(days) * MS_PER_DAY);
}

/** to - from，单位天；from 晚于 to 时为负。 */
export function diffInDays(from: ISODate, to: ISODate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

export function compareISODate(a: ISODate, b: ISODate): number {
  if (a === b) return 0;
  return toUtcMs(a) < toUtcMs(b) ? -1 : 1;
}

/** 返回 1-7（周一 = 1）。 */
export function weekday(date: ISODate): number {
  const utcDay = new Date(toUtcMs(date)).getUTCDay(); // 0 = 周日
  return ((utcDay + 6) % 7) + 1;
}

export function startOfWeek(date: ISODate, weekStartsOn: WeekStartsOn = 1): ISODate {
  const offset = (weekday(date) - weekStartsOn + 7) % 7;
  return addDays(date, -offset);
}

export function endOfWeek(date: ISODate, weekStartsOn: WeekStartsOn = 1): ISODate {
  return addDays(startOfWeek(date, weekStartsOn), 6);
}

export function weekWindow(date: ISODate, weekStartsOn: WeekStartsOn = 1): WeekWindow {
  const start = startOfWeek(date, weekStartsOn);
  return { start, end: addDays(start, 6) };
}

/** offset 以「周」为单位，正数向后，负数为前。 */
export function shiftWeek(
  date: ISODate,
  offset: number,
  weekStartsOn: WeekStartsOn = 1,
): ISODate {
  return addDays(date, Math.trunc(offset) * 7);
}

export function isWithin(date: ISODate, window: WeekWindow): boolean {
  return compareISODate(date, window.start) >= 0 && compareISODate(date, window.end) <= 0;
}

/** anchor 所在周之前的 count 个周窗口（含 anchor 周），从旧到新。 */
export function recentWeeks(
  anchor: ISODate,
  count: number,
  weekStartsOn: WeekStartsOn = 1,
): WeekWindow[] {
  const safeCount = Math.max(0, Math.trunc(count));
  const current = weekWindow(anchor, weekStartsOn);
  const weeks: WeekWindow[] = [];
  for (let index = safeCount - 1; index >= 0; index -= 1) {
    const start = addDays(current.start, -7 * index);
    weeks.push({ start, end: addDays(start, 6) });
  }
  return weeks;
}

export function formatDateLabel(date: ISODate): string {
  const parts = parseISODate(date);
  if (!parts) return date;
  return `${parts.month}月${parts.day}日`;
}

export function formatWeekLabel(window: WeekWindow): string {
  return `${formatDateLabel(window.start)} – ${formatDateLabel(window.end)}`;
}

/** 是否同一周（按当前周起始规则）。 */
export function isSameWeek(a: ISODate, b: ISODate, weekStartsOn: WeekStartsOn = 1): boolean {
  return startOfWeek(a, weekStartsOn) === startOfWeek(b, weekStartsOn);
}
