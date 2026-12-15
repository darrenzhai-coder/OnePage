// 统计口径（对应规格 F9 / F16.2，v1.0a 裁剪版）。
// 口径细则：
// - 本周完成率 = 本周完成数 / 截止在本周的任务数（分母为 0 时返回 null，UI 显示「数据不足」）；
// - 逾期 = 截止日期早于今天且状态不是 done；
// - 逾期率按当前状态回算（契约无 completedAt 字段，见 DEV_NOTES「契约变更申请」）；
// - 「新增」按 createdAt 的日期部分计入所在周；
// - 已删除（deletedAt 非空）任务一律不参与统计。
import type { Task } from '@contracts/types';
import type { ISODate } from '@contracts/types';
import {
  compareISODate,
  diffInDays,
  isWithin,
  recentWeeks,
  timestampToDate,
  weekWindow,
  type WeekWindow,
  type WeekStartsOn,
} from './dates';

/** 统计所需的最小任务视图（来自契约 Task 的字段子集，便于造 fixtures 与单测）。 */
export type StatsTask = Pick<
  Task,
  | 'id'
  | 'title'
  | 'typeId'
  | 'status'
  | 'weight'
  | 'createdAt'
  | 'dueDate'
  | 'planMinutes'
  | 'direction'
  | 'deletedAt'
>;

export interface TaskTypeInfo {
  id: string;
  name: string;
  color: string;
}

/** 低于该任务数时，图表显示「数据不足」而不是画一个不可信的比例。 */
export const MIN_MEASURED_TASKS = 3;
/** 趋势图至少需要两个有数据的周才连线。 */
export const MIN_TREND_POINTS = 2;
export const TREND_WEEKS = 4;

export interface WeekCompletion {
  week: WeekWindow;
  /** 截止日在本周的任务数（完成率分母）。 */
  dueCount: number;
  /** 上述任务中当前状态为 done 的数量。 */
  completedCount: number;
  /** completedCount / dueCount；分母为 0 时为 null。 */
  completionRate: number | null;
  /** 本周截止、当前仍未完成的逾期任务数。 */
  overdueCount: number;
  /** overdueCount / dueCount；分母为 0 时为 null。 */
  overdueRate: number | null;
  /** createdAt 落在本周的任务数。 */
  createdCount: number;
}

export interface OverdueItem {
  id: string;
  title: string;
  dueDate: ISODate;
  daysOverdue: number;
  typeId: string;
  typeName: string;
}

export interface StatsOverview {
  week: WeekCompletion;
  /** 由旧到新，最后一项为当前窗口。 */
  trend: WeekCompletion[];
  overdue: OverdueItem[];
  overdueTotalCount: number;
  /** 本周截止任务数是否达到出图门槛。 */
  hasEnoughData: boolean;
}

export interface QualityMetric {
  count: number;
  total: number;
  /** count / total；total 为 0 时为 null。 */
  ratio: number | null;
}

export interface DataQuality {
  totalTasks: number;
  missingMinutes: QualityMetric;
  missingDirection: QualityMetric;
  unknownType: QualityMetric;
}

export function isActiveTask(task: StatsTask): boolean {
  return !task.deletedAt;
}

export function isDone(task: StatsTask): boolean {
  return task.status === 'done';
}

export function activeTasks(tasks: readonly StatsTask[]): StatsTask[] {
  return tasks.filter(isActiveTask);
}

export function taskDueDate(task: StatsTask): ISODate | null {
  return task.dueDate ?? null;
}

function ratio(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null;
  return numerator / denominator;
}

export function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** 计算单个周窗口的完成/逾期/新增。today 用于判定「已逾期」。 */
export function computeWeekCompletion(
  tasks: readonly StatsTask[],
  week: WeekWindow,
  today: ISODate,
): WeekCompletion {
  const dueTasks = activeTasks(tasks).filter((task) => {
    const due = taskDueDate(task);
    return due !== null && isWithin(due, week);
  });

  const completedCount = dueTasks.filter(isDone).length;
  const overdueCount = dueTasks.filter((task) => {
    const due = taskDueDate(task);
    if (!due || isDone(task)) return false;
    return compareISODate(due, today) < 0;
  }).length;

  const createdCount = activeTasks(tasks).filter((task) => {
    const created = timestampToDate(task.createdAt);
    return created !== null && isWithin(created, week);
  }).length;

  return {
    week,
    dueCount: dueTasks.length,
    completedCount,
    completionRate: ratio(completedCount, dueTasks.length),
    overdueCount,
    overdueRate: ratio(overdueCount, dueTasks.length),
    createdCount,
  };
}

/** 近 weeks 周趋势（由旧到新，最后一项含 anchor 所在周）。 */
export function computeTrend(
  tasks: readonly StatsTask[],
  anchor: ISODate,
  weeks: number = TREND_WEEKS,
  today: ISODate = anchor,
  weekStartsOn: WeekStartsOn = 1,
): WeekCompletion[] {
  return recentWeeks(anchor, weeks, weekStartsOn).map((week) =>
    computeWeekCompletion(tasks, week, today),
  );
}

/** 当前逾期任务列表（逾期天数由久到近排序），附带类型名。 */
export function computeOverdue(
  tasks: readonly StatsTask[],
  today: ISODate,
  taskTypes: readonly TaskTypeInfo[] = [],
  limit = 50,
): OverdueItem[] {
  const typeById = new Map(taskTypes.map((type) => [type.id, type]));
  return activeTasks(tasks)
    .filter((task) => {
      const due = taskDueDate(task);
      if (!due || isDone(task)) return false;
      return compareISODate(due, today) < 0;
    })
    .map((task) => {
      const due = taskDueDate(task) as ISODate;
      const type = typeById.get(task.typeId);
      return {
        id: task.id,
        title: task.title,
        dueDate: due,
        daysOverdue: diffInDays(due, today),
        typeId: task.typeId,
        typeName: type?.name ?? '未知类型',
      };
    })
    .sort((a, b) => {
      if (b.daysOverdue !== a.daysOverdue) return b.daysOverdue - a.daysOverdue;
      return a.title.localeCompare(b.title, 'zh-Hans-CN');
    })
    .slice(0, Math.max(0, Math.trunc(limit)));
}

export interface OverviewOptions {
  today: ISODate;
  weeks?: number;
  weekStartsOn?: WeekStartsOn;
  taskTypes?: readonly TaskTypeInfo[];
  overdueLimit?: number;
}

export function computeOverview(
  tasks: readonly StatsTask[],
  options: OverviewOptions,
): StatsOverview {
  const week = weekWindow(options.today, options.weekStartsOn ?? 1);
  const trend = computeTrend(
    tasks,
    options.today,
    options.weeks ?? TREND_WEEKS,
    options.today,
    options.weekStartsOn ?? 1,
  );
  const overdue = computeOverdue(
    tasks,
    options.today,
    options.taskTypes ?? [],
    options.overdueLimit ?? 50,
  );
  const overdueTotalCount = activeTasks(tasks).filter((task) => {
    const due = taskDueDate(task);
    if (!due || isDone(task)) return false;
    return compareISODate(due, options.today) < 0;
  }).length;

  const currentWeek = trend[trend.length - 1] ?? computeWeekCompletion(tasks, week, options.today);

  return {
    week: currentWeek,
    trend,
    overdue,
    overdueTotalCount,
    hasEnoughData: currentWeek.dueCount >= MIN_MEASURED_TASKS,
  };
}

function qualityMetric(count: number, total: number): QualityMetric {
  return { count, total, ratio: ratio(count, total) };
}

/** 数据质量提示：未填计划时长占比、未标注方向占比、类型缺失占比（口径 F16.2）。 */
export function computeDataQuality(
  tasks: readonly StatsTask[],
  taskTypes: readonly TaskTypeInfo[] = [],
): DataQuality {
  const active = activeTasks(tasks);
  const total = active.length;
  const knownTypeIds = new Set(taskTypes.map((type) => type.id));

  const missingMinutes = active.filter(
    (task) => typeof task.planMinutes !== 'number' || !Number.isFinite(task.planMinutes),
  ).length;
  const missingDirection = active.filter((task) => !task.direction).length;
  const unknownType =
    knownTypeIds.size === 0
      ? active.filter((task) => !task.typeId).length
      : active.filter((task) => !knownTypeIds.has(task.typeId)).length;

  return {
    totalTasks: total,
    missingMinutes: qualityMetric(missingMinutes, total),
    missingDirection: qualityMetric(missingDirection, total),
    unknownType: qualityMetric(unknownType, total),
  };
}
