// 展示层格式化：只做纯字符串转换，便于单测。
import type { ISODate } from '@contracts/types';
import { formatDateLabel, formatWeekLabel, type WeekWindow } from './dates';

export const UNKNOWN_TEXT = '—';
export const INSUFFICIENT_TEXT = '数据不足';

/** 分钟 → 「2 小时 30 分」/「45 分钟」/「0 分钟」。负数按 0 处理。 */
export function formatMinutes(minutes: number | null | undefined): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) return '0 分钟';
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return `${rest} 分钟`;
  if (rest === 0) return `${hours} 小时`;
  return `${hours} 小时 ${rest} 分`;
}

/** 小时数展示（保留 1 位小数），供图表轴标签用。 */
export function formatHours(minutes: number): string {
  if (!Number.isFinite(minutes)) return UNKNOWN_TEXT;
  return `${(minutes / 60).toFixed(1)}h`;
}

/** 比率（0-1）→ 百分比字符串；null/非法 → 「数据不足」。 */
export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return INSUFFICIENT_TEXT;
  const value = ratio * 100;
  const fixed = value.toFixed(digits);
  // 避免出现 -0.0%
  return `${Number(fixed) === 0 ? '0' : fixed}%`;
}

export function formatRatioCaption(count: number, total: number): string {
  return `${count} / ${total}`;
}

export function formatDate(date: ISODate | undefined): string {
  return date ? formatDateLabel(date) : UNKNOWN_TEXT;
}

export function formatWeekRange(window: WeekWindow): string {
  return formatWeekLabel(window);
}

export function formatDateTimeStamp(date: Date = new Date()): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}
