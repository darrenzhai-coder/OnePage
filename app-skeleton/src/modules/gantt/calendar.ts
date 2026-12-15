// 周历 / 月历布局（A2 / hhy，对应规格 F1.4「时间轴 / 周历 / 月历三种视图样式」）
//
// 纯函数：把任务按「有效起止日」摊到日历格子里，供 CalendarView 渲染。
// 与时间轴共享同一份数据与筛选项（F1.4「切换只换呈现，不丢失数据」），
// 所以这里只吃 Task[]，不碰数据库。

import type { Task, Priority } from '../../../../contracts/types.ts';
import {
  addDays,
  endOfMonth,
  startOfMonth,
  startOfWeek,
  weekdayOf,
} from '../../lib/db/dates.ts';
import { effectiveEndDate, effectiveStartDate } from '../../lib/db/validate.ts';

export type CalendarKind = 'week' | 'month';

export interface CalendarCell {
  /** YYYY-MM-DD */
  date: string;
  /** 是否落在 anchor 所属的自然月/周内（月历里相邻月的格子淡化显示） */
  inRange: boolean;
  today: boolean;
  /** 1=周一 … 7=周日 */
  weekday: number;
  tasks: Task[];
}

export interface CalendarGrid {
  kind: CalendarKind;
  /** 网格首日 / 末日（含） */
  start: string;
  end: string;
  /** 表头，周一起 */
  headers: string[];
  /** 周历 1 行、月历 6 行（固定 6 行，避免翻月时高度跳动） */
  weeks: CalendarCell[][];
  /** 落在网格内的任务数（去重） */
  taskCount: number;
}

/** 表头：周一起（与 startOfWeek 的中国习惯一致） */
export const CALENDAR_HEADERS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

/** 格子内的排序：时间块（硬时间）优先 → 优先级 → 标题 */
function sortCellTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const fa = a.form === 'time-block' ? 0 : 1;
    const fb = b.form === 'time-block' ? 0 : 1;
    if (fa !== fb) return fa - fb;
    const pa = PRIORITY_RANK[a.priority] ?? 1;
    const pb = PRIORITY_RANK[b.priority] ?? 1;
    if (pa !== pb) return pa - pb;
    return a.title.localeCompare(b.title, 'zh-Hans-CN');
  });
}

/** 任务覆盖的日期区间（含首尾）；缺失任一端返回 null */
export function taskDayRange(task: Pick<Task, 'form' | 'startDate' | 'dueDate' | 'endDate' | 'planMinutes'>): {
  start: string;
  end: string;
} | null {
  const start = effectiveStartDate(task);
  const end = effectiveEndDate(task);
  if (!start || !end) return null;
  return start <= end ? { start, end } : { start: end, end: start };
}

/** 把任务摊进 [gridStart, gridEnd] 的日期桶里 */
export function groupTasksByDay(
  tasks: readonly Task[],
  gridStart: string,
  gridEnd: string,
): Map<string, Task[]> {
  const buckets = new Map<string, Task[]>();
  for (const task of tasks) {
    const range = taskDayRange(task);
    if (!range) continue;
    const from = range.start < gridStart ? gridStart : range.start;
    const to = range.end > gridEnd ? gridEnd : range.end;
    if (from > to) continue;
    let cursor = from;
    // 上限保护：网格最多 42 天，异常数据不应造成长循环
    for (let guard = 0; guard < 400 && cursor <= to; guard += 1) {
      const list = buckets.get(cursor);
      if (list) list.push(task);
      else buckets.set(cursor, [task]);
      cursor = addDays(cursor, 1);
    }
  }
  for (const [date, list] of buckets) buckets.set(date, sortCellTasks(list));
  return buckets;
}

/** 某天命中的任务（排序后的副本） */
export function tasksOnDate(tasks: readonly Task[], date: string): Task[] {
  const buckets = groupTasksByDay(tasks, date, date);
  return buckets.get(date) ?? [];
}

function buildGrid(
  kind: CalendarKind,
  gridStart: string,
  gridEnd: string,
  anchorStart: string,
  anchorEnd: string,
  tasks: readonly Task[],
  today: string,
): CalendarGrid {
  const buckets = groupTasksByDay(tasks, gridStart, gridEnd);
  const totalDays = Math.max(0, Math.min(42, daysBetweenInclusive(gridStart, gridEnd)));
  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalDays; i += 1) {
    const date = addDays(gridStart, i);
    cells.push({
      date,
      inRange: date >= anchorStart && date <= anchorEnd,
      today: date === today,
      weekday: ((weekdayOf(date) + 6) % 7) + 1, // 0=周日 → 7
      tasks: buckets.get(date) ?? [],
    });
  }
  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return {
    kind,
    start: gridStart,
    end: addDays(gridStart, Math.max(0, totalDays - 1)),
    headers: CALENDAR_HEADERS,
    weeks,
    taskCount: buckets.size === 0 ? 0 : new Set(Array.from(buckets.values()).flat().map((t) => t.id)).size,
  };
}

function daysBetweenInclusive(start: string, end: string): number {
  // 复用 addDays 的日期语义，避免再引入时区运算
  let n = 0;
  let cursor = start;
  while (cursor <= end && n <= 400) {
    n += 1;
    cursor = addDays(cursor, 1);
  }
  return n;
}

/** 月历：固定 6 行 × 7 列，锚点所在月高亮，相邻月淡化 */
export function buildMonthGrid(anchor: string, tasks: readonly Task[], today: string): CalendarGrid {
  const anchorStart = startOfMonth(anchor);
  const anchorEnd = endOfMonth(anchor);
  const gridStart = startOfWeek(anchorStart);
  const gridEnd = addDays(gridStart, 41);
  return buildGrid('month', gridStart, gridEnd, anchorStart, anchorEnd, tasks, today);
}

/** 周历：锚点所在周（周一 ~ 周日）单行 */
export function buildWeekGrid(anchor: string, tasks: readonly Task[], today: string): CalendarGrid {
  const gridStart = startOfWeek(anchor);
  const gridEnd = addDays(gridStart, 6);
  return buildGrid('week', gridStart, gridEnd, gridStart, gridEnd, tasks, today);
}

export function buildCalendar(
  kind: CalendarKind,
  anchor: string,
  tasks: readonly Task[],
  today: string,
): CalendarGrid {
  return kind === 'week' ? buildWeekGrid(anchor, tasks, today) : buildMonthGrid(anchor, tasks, today);
}

/** 格子内最多显示多少个任务条（其余折叠成「+N」） */
export const CELL_TASK_LIMIT = 3;

export interface CellLayout {
  visible: Task[];
  hiddenCount: number;
}

export function layoutCell(tasks: readonly Task[], limit = CELL_TASK_LIMIT): CellLayout {
  if (tasks.length <= limit) return { visible: [...tasks], hiddenCount: 0 };
  return { visible: tasks.slice(0, limit), hiddenCount: tasks.length - limit };
}
