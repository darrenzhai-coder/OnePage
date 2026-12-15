// 课程时间块任务的识别与“是否已结束”判断（纯函数，供今日待办/生成逻辑共用）

import type { Task } from '@contracts/types';

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function isCourseTask(task: Pick<Task, 'tags'>): boolean {
  return (task.tags ?? []).includes('课程');
}

/**
 * 课程时间块是否已经上完：
 * - 日期早于今天 → 已逾期；
 * - 日期是今天 → 从 tags 的「时段 HH:mm-HH:mm」取结束时刻，早于 now 才算逾期；
 * - 无时刻标签时只按日期判断。
 */
export function isPastCourseTask(
  task: Pick<Task, 'tags' | 'startDate'>,
  now: Date = new Date(),
): boolean {
  if (!isCourseTask(task)) return false;
  const date = task.startDate?.slice(0, 10);
  if (!date) return false;
  const today = localDate(now);
  if (date < today) return true;
  if (date > today) return false;

  const timeTag = (task.tags ?? []).find((tag) => tag.startsWith('时段 '));
  const match = timeTag?.match(/时段\s+\d{1,2}:\d{2}-(\d{1,2}):(\d{2})/);
  if (!match) return false;
  const hour = match[1].padStart(2, '0');
  const end = new Date(`${date}T${hour}:${match[2]}:00`);
  return !Number.isNaN(end.getTime()) && end.getTime() < now.getTime();
}