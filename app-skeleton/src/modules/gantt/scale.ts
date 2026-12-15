// 甘特坐标内核（A2 / hhy）——纯函数，无 DOM/Canvas 依赖，可单测
//
// 设计要点（对应任务书 A2「实现约定」）：
//   - 坐标换算与吸附独立成模块：视图/像素/日期三者互转都在这里；
//   - 只渲染可视范围：调用方先用 visibleRange() 过滤任务，再交 layout；
//   - 四档缩放：day / week / month / semester。

import { parseISODate, toISODate, diffDays, addDays, startOfWeek, startOfMonth, endOfMonth, weekdayOf, WEEKDAY_CN } from '../../lib/db/dates.ts';

export type ViewMode = 'day' | 'week' | 'month' | 'semester';

export const VIEW_MODES: readonly ViewMode[] = ['day', 'week', 'month', 'semester'];

export const VIEW_LABEL: Record<ViewMode, string> = {
  day: '日',
  week: '周',
  month: '月',
  semester: '学期',
};

/** 各档缩放的默认像素密度与可视跨度（天） */
export const VIEW_CONFIG: Record<ViewMode, { pxPerDay: number; spanDays: number }> = {
  day: { pxPerDay: 120, spanDays: 7 },
  week: { pxPerDay: 36, spanDays: 42 },
  month: { pxPerDay: 11, spanDays: 182 },
  semester: { pxPerDay: 4.2, spanDays: 140 },
};

/** 吸附粒度：日/周视图 0.5 天，月/学期视图 1 天（F1.3-1） */
export function snapStepDays(mode: ViewMode): number {
  return mode === 'day' || mode === 'week' ? 0.5 : 1;
}

export interface ViewRange {
  /** 可视范围起点（含） */
  start: string;
  /** 可视范围终点（含） */
  end: string;
}

export interface GanttScale {
  mode: ViewMode;
  start: string;
  end: string;
  pxPerDay: number;
  totalDays: number;
  width: number;
}

export interface ScaleOptions {
  /** 学期视图用：学期起止 */
  semesterStart?: string;
  semesterEnd?: string;
  /** 可视宽度（px），用于 semester 档按宽度反推 pxPerDay */
  viewportWidth?: number;
}

/**
 * 计算可视范围。
 * - day：以 anchor 为中心前后各 3 天（共 7 天）
 * - week：anchor 所在周向前 2 周、向后 3 周（共 6 周）
 * - month：anchor 所在月向前 1 月、向后 4 月（约 6 个月）
 * - semester：优先用传入的学期起止；没有则退回 anchor 前后 70 天
 */
export function rangeFor(mode: ViewMode, anchor: string, options: ScaleOptions = {}): ViewRange {
  switch (mode) {
    case 'day': {
      return { start: addDays(anchor, -3), end: addDays(anchor, 3) };
    }
    case 'week': {
      const monday = startOfWeek(anchor);
      return { start: addDays(monday, -14), end: addDays(monday, 27) };
    }
    case 'month': {
      const first = startOfMonth(anchor);
      const d = parseISODate(first);
      d.setMonth(d.getMonth() - 1);
      const start = toISODate(d);
      const endBase = new Date(parseISODate(first).getFullYear(), parseISODate(first).getMonth() + 4, 1);
      return { start, end: endOfMonth(toISODate(endBase)) };
    }
    case 'semester': {
      if (options.semesterStart && options.semesterEnd) {
        return { start: options.semesterStart, end: options.semesterEnd };
      }
      return { start: addDays(anchor, -70), end: addDays(anchor, 70) };
    }
    default:
      return { start: anchor, end: anchor };
  }
}

export function createScale(mode: ViewMode, anchor: string, options: ScaleOptions = {}): GanttScale {
  const range = rangeFor(mode, anchor, options);
  const totalDays = diffDays(range.start, range.end) + 1; // 含首尾
  let pxPerDay = VIEW_CONFIG[mode].pxPerDay;

  // 学期档：若给定宽度，按宽度铺满（避免固定密度导致横向滚动过多）
  if (mode === 'semester' && options.viewportWidth && totalDays > 0) {
    pxPerDay = options.viewportWidth / totalDays;
  }

  return {
    mode,
    start: range.start,
    end: range.end,
    pxPerDay,
    totalDays,
    width: Math.max(1, Math.round(totalDays * pxPerDay)),
  };
}

/** 日期 -> 相对范围起点的「天序号」（可为小数，用于 0.5 天精度） */
export function dayIndexOf(scale: GanttScale, iso: string): number {
  return diffDays(scale.start, iso);
}

/** 日期 -> 像素 x（该日 00:00 位置） */
export function dateToX(scale: GanttScale, iso: string): number {
  return dayIndexOf(scale, iso) * scale.pxPerDay;
}

/** 像素 x -> 天序号（小数） */
export function xToDayIndex(scale: GanttScale, x: number): number {
  return x / scale.pxPerDay;
}

/** 像素 x -> 最近日期（按天取整，用于落库） */
export function xToDate(scale: GanttScale, x: number, mode: 'floor' | 'round' = 'floor'): string {
  const idx = xToDayIndex(scale, x);
  const whole = mode === 'floor' ? Math.floor(idx) : Math.round(idx);
  return addDays(scale.start, whole);
}

/** 像素 x -> 吸附后的日期（先按吸附粒度量化，再取整到天） */
export function xToSnappedDate(scale: GanttScale, x: number, anchorDay: number): string {
  const rawDelta = xToDayIndex(scale, x) - anchorDay;
  const snapped = snapDelta(rawDelta, scale.mode);
  return addDays(scale.start, Math.round(anchorDay + snapped));
}

/** 把「天」为单位的位移量吸附到当前视图的粒度 */
export function snapDelta(deltaDays: number, mode: ViewMode): number {
  const step = snapStepDays(mode);
  return Math.round(deltaDays / step) * step;
}

/** 吸附后的位移（保留 0.5 精度的原始值，供拖拽预览使用） */
export function snapDeltaPrecise(deltaDays: number, mode: ViewMode): number {
  return snapDelta(deltaDays, mode);
}

export interface Tick {
  /** 刻度所属日期 */
  date: string;
  x: number;
  /** 主刻度（带文字标签） */
  major: boolean;
  label: string;
  /** 次级刻度宽度（用于画网格） */
  width: number;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function labelOf(mode: ViewMode, iso: string): string {
  const parts = iso.split('-');
  const [, m, d] = parts;
  if (mode === 'day') return `${Number(m)}/${Number(d)} 周${WEEKDAY_CN[weekdayOf(iso)]}`;
  if (mode === 'week') return `${Number(m)}/${Number(d)}`;
  return `${parts[0]}-${m}`;
}

/**
 * 生成时间轴刻度。
 * - day：每天一个主刻度
 * - week：每周一一个主刻度，每天一个次刻度
 * - month/学期：每月 1 日一个主刻度
 */
export function buildTicks(scale: GanttScale): Tick[] {
  const ticks: Tick[] = [];
  const { mode } = scale;

  if (mode === 'day') {
    for (let i = 0; i < scale.totalDays; i += 1) {
      const iso = addDays(scale.start, i);
      ticks.push({
        date: iso,
        x: i * scale.pxPerDay,
        major: true,
        label: labelOf(mode, iso),
        width: scale.pxPerDay,
      });
    }
    return ticks;
  }

  if (mode === 'week') {
    for (let i = 0; i < scale.totalDays; i += 1) {
      const iso = addDays(scale.start, i);
      const isMonday = weekdayOf(iso) === 1;
      ticks.push({
        date: iso,
        x: i * scale.pxPerDay,
        major: isMonday,
        label: isMonday ? labelOf(mode, iso) : '',
        width: scale.pxPerDay,
      });
    }
    return ticks;
  }

  // month / semester：按自然月分栏
  let cursor = scale.start;
  while (cursor <= scale.end) {
    const isFirstOfMonth = cursor.slice(-2) === '01' || cursor === scale.start;
    if (isFirstOfMonth) {
      const monthEnd = endOfMonth(cursor);
      const stop = monthEnd > scale.end ? scale.end : monthEnd;
      const days = diffDays(cursor, stop) + 1;
      ticks.push({
        date: cursor,
        x: dateToX(scale, cursor),
        major: true,
        label: labelOf(mode, cursor),
        width: days * scale.pxPerDay,
      });
      cursor = addDays(stop, 1);
    } else {
      cursor = addDays(cursor, 1);
    }
  }
  return ticks;
}

/** 任务是否与可视范围相交（用于「只渲染可视范围」） */
export function overlapsRange(start: string | undefined, end: string | undefined, scale: GanttScale): boolean {
  if (!start && !end) return false;
  const s = start ?? end ?? scale.start;
  const e = end ?? start ?? scale.end;
  return s <= scale.end && e >= scale.start;
}

/** 把像素范围裁到可视范围内（脏区重绘用） */
export function clampToViewport(x: number, w: number, width: number): { x: number; w: number } {
  const x0 = Math.max(0, Math.min(x, width));
  const x1 = Math.max(0, Math.min(x + w, width));
  return { x: x0, w: Math.max(0, x1 - x0) };
}

/** 刻度总数（自测用） */
export function tickCount(scale: GanttScale): number {
  return buildTicks(scale).length;
}

export { pad2 };
