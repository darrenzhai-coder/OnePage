// B3 · 教学周次与单双周换算（纯函数）
//
// 两个坑必须在这里处理掉：
//   1. `new Date('2026-10-20')` 按 UTC 解析，在东八区会退回前一天 —— 所以日期一律手工拆；
//   2. 学期首日不一定是周一，周次只能从 startDate 起算，不能靠自然周。

import type { ISODate, OddEven } from '@contracts/types';

export interface SemesterRange {
  startDate: ISODate;
  endDate: ISODate;
  totalWeeks: number;
}

/** 'YYYY-MM-DD' → 本地零点 Date（绝不用 new Date(string)）。 */
export function parseISODate(value: ISODate): Date | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}

export function formatISODate(d: Date): ISODate {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** ISO 周几：周一=1 … 周日=7。 */
export function isoWeekday(d: Date): number {
  const w = d.getDay();
  return w === 0 ? 7 : w;
}

/** 两个本地零点日期之间相差几天（用日期戳相减再四舍五入，避开夏令时）。 */
export function diffDays(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * 某天属于第几教学周（1 起）。学期外返回 null。
 * 第 1 周从 startDate 当天开始算，不补整到周一 —— 与「学期起止」的字面语义一致。
 */
export function weekOfDate(semester: SemesterRange, date: ISODate): number | null {
  const start = parseISODate(semester.startDate);
  const end = parseISODate(semester.endDate);
  const target = parseISODate(date);
  if (!start || !end || !target) return null;

  const offset = diffDays(start, target);
  if (offset < 0) return null;
  if (target > end) return null;

  const week = Math.floor(offset / 7) + 1;
  return week > semester.totalWeeks ? null : week;
}

/** 当前周次（规格 F3：自动计算）。开学前 / 学期结束后返回 null。 */
export function currentWeek(semester: SemesterRange, today: Date = new Date()): number | null {
  return weekOfDate(semester, formatISODate(today));
}

export function parityOf(week: number): 'odd' | 'even' {
  return week % 2 === 1 ? 'odd' : 'even';
}

/** 单双周匹配：'all' 恒真；'odd' 只匹配奇数周；'even' 只匹配偶数周。 */
export function matchesOddEven(oddEven: OddEven, week: number): boolean {
  if (oddEven === 'all') return true;
  return parityOf(week) === oddEven;
}

/** 第 week 周、星期 weekday 的具体日期。weekday 用 ISO（1=周一）。 */
export function dateOfWeek(semester: SemesterRange, week: number, weekday: number): ISODate | null {
  const start = parseISODate(semester.startDate);
  const end = parseISODate(semester.endDate);
  if (!start || !end || week < 1 || week > semester.totalWeeks) return null;

  // 以 startDate 所在周为第 1 周：先回到该周的周一，再加 weekday-1
  const monday = addDays(start, 1 - isoWeekday(start));
  const date = addDays(monday, (week - 1) * 7 + (weekday - 1));
  // 学期开学当天之前（例如学期周三开学，但课在周一）不算这一周有课
  if (date < start || date > end) return null;
  return formatISODate(date);
}

export const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
