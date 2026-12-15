// F19.1 紧迫度（Urgency）内核 —— 纯函数，所有智能功能共用（F19.3 一致性）。
//
// 规格：U = min(1, c) × w × t
//   c = 计划时长（小时）/ max(1, 剩余可用工时（小时）)
//   w = 优先级系数（低 0.7 / 中 1.0 / 高 1.3）
//   t = 类型系数（考试 1.3 / 作业 1.1 / 生活 0.8；未列出默认 1.0）
// 单位：任务计划时长以分钟存储，计算前统一 /60。
//
// 分级（U 不截断，只做映射）：
//   红 = U ≥ 1.0；橙 = 0.7 ≤ U < 1.0；黄 = 0.4 ≤ U < 0.7；绿 = U < 0.4
//
// 关于 8h：规格正文把「剩余 ≤ 8h 且 U ≥ 0.4」写进红档，但 §12.2 的验收样例
// 与之冲突（样例 E：剩余 5h、U=0.44，期望「黄」；样例 B：剩余 8h、U=0.85，期望「橙」）。
// §7.2 明确要求按 A–H 样例验收，且 R3 红队建议「删红档内的 8h 子句，改独立标签」，
// 因此这里把 8h 实现为独立标记 nearDeadline（临近截止），不改变分级；
// 分级只由 U 决定，A–H 全部可复现。

import type { ISODate, Priority, Task, TaskType } from '@contracts/types';
import { parseISODate } from '../db/dates.ts';

export const URGENCY_FORMULA_VERSION = 'U-v1';

export const PRIORITY_WEIGHT: Record<Priority, number> = {
  low: 0.7,
  medium: 1.0,
  high: 1.3,
};

/** 类型系数缺省值（规格：未列出的类型默认 1.0） */
export const DEFAULT_TYPE_COEFFICIENT = 1.0;

export type UrgencyLevel = 'red' | 'orange' | 'yellow' | 'green' | 'pending';

/** 排序用：数字越大越紧急 */
export const URGENCY_RANK: Record<UrgencyLevel, number> = {
  red: 3,
  orange: 2,
  yellow: 1,
  green: 0,
  pending: -1,
};

export const PRIORITY_RANK: Record<Priority, number> = { high: 3, medium: 2, low: 1 };

export interface UrgencyInput {
  /** 计划时长（分钟）；空 = 未填，等级记「待估」 */
  planMinutes?: number;
  /** 该任务可用工时（分钟），由空闲时段 + 同窗口扣减得到 */
  availableMinutes: number;
  priority: Priority;
  /** 类型系数，缺省 1.0 */
  typeCoefficient?: number;
  /** 已逾期：c = 1（规格 F19.2） */
  overdue?: boolean;
  /** 计划时长来自同类型中位数估算（不写回字段） */
  estimated?: boolean;
  /** 依赖未完成（F19.1 阻塞规则） */
  blocked?: boolean;
}

export interface UrgencyResult {
  formulaVersion: typeof URGENCY_FORMULA_VERSION;
  level: UrgencyLevel;
  /** 紧迫度 U；待估时为 null */
  U: number | null;
  /** 覆盖度 c（未封顶）；待估时为 null */
  c: number | null;
  w: number;
  t: number;
  /** 计划时长（小时，含估算值）；待估时为 null */
  planHours: number | null;
  availableHours: number;
  estimated: boolean;
  overdue: boolean;
  /** 剩余可用工时 < 8h（临近截止，独立标记，不参与分级；见文件头说明） */
  nearDeadline: boolean;
  /** 依赖未完成：不计入排期建议（规格 F19.1 阻塞规则） */
  blocked: boolean;
}

function round(n: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

/** U → 红/橙/黄/绿；8h 作为独立标记返回，不影响分级 */
export function gradeUrgency(U: number, availableHours: number): {
  level: Exclude<UrgencyLevel, 'pending'>;
  nearDeadline: boolean;
} {
  const nearDeadline = availableHours < 8;
  if (U >= 1) return { level: 'red', nearDeadline };
  if (U >= 0.7) return { level: 'orange', nearDeadline };
  if (U >= 0.4) return { level: 'yellow', nearDeadline };
  return { level: 'green', nearDeadline };
}

export function computeUrgency(input: UrgencyInput): UrgencyResult {
  const w = PRIORITY_WEIGHT[input.priority] ?? PRIORITY_WEIGHT.medium;
  const t = input.typeCoefficient ?? DEFAULT_TYPE_COEFFICIENT;
  const availableHours = Math.max(0, round(input.availableMinutes / 60, 6));
  const hasPlan = typeof input.planMinutes === 'number' && Number.isFinite(input.planMinutes) && input.planMinutes > 0;

  const base = {
    formulaVersion: URGENCY_FORMULA_VERSION,
    w,
    t,
    availableHours,
    estimated: Boolean(input.estimated),
    overdue: Boolean(input.overdue),
    nearDeadline: availableHours < 8,
    blocked: Boolean(input.blocked),
  } as const;

  if (!hasPlan) {
    return {
      ...base,
      level: 'pending',
      U: null,
      c: null,
      planHours: null,
    };
  }

  const planHours = round((input.planMinutes as number) / 60, 6);
  // 规格：剩余可用工时统一为小时，且下限 1h；已逾期 c = 1。
  const c = input.overdue ? 1 : planHours / Math.max(1, availableHours);
  const U = round(Math.min(1, c) * w * t, 6);
  const { level, nearDeadline } = gradeUrgency(U, availableHours);
  return {
    ...base,
    level,
    U,
    c: round(c, 6),
    planHours,
    nearDeadline,
  };
}

/** 取任务类型系数；类型不存在时按 1.0（避免一处未配置就整体失真） */
export function typeCoefficientOf(typeId: string | undefined, types: readonly TaskType[]): number {
  if (!typeId) return DEFAULT_TYPE_COEFFICIENT;
  const found = types.find((t) => t.id === typeId);
  return found?.typeCoefficient ?? DEFAULT_TYPE_COEFFICIENT;
}

/** 中位数（偶数个取中间两数平均）；空数组返回 undefined */
export function median(values: readonly number[]): number | undefined {
  const nums = values.filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b);
  if (nums.length === 0) return undefined;
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
}

/**
 * 空计划时长 → 同类型历史中位数（规格 F19.1）。
 * 只取未删除、计划时长 > 0 的同类型任务，并排除当前任务自身。
 */
export function medianPlanMinutes(
  tasks: readonly Task[],
  typeId: string | undefined,
  excludeTaskId?: string,
): number | undefined {
  if (!typeId) return undefined;
  const values = tasks
    .filter((t) => !t.deletedAt && t.typeId === typeId && t.id !== excludeTaskId)
    .map((t) => t.planMinutes)
    .filter((v): v is number => typeof v === 'number' && v > 0);
  return median(values);
}

export interface ResolvedPlan {
  /** 代入计算的分钟数（可能是估算值）；无值时为 undefined → 待估 */
  minutes?: number;
  estimated: boolean;
}

/** 解析任务参与紧迫度计算用的计划时长：优先手填，其次同类型中位数，否则待估 */
export function resolvePlanMinutes(
  task: Pick<Task, 'id' | 'typeId' | 'planMinutes'>,
  allTasks: readonly Task[],
): ResolvedPlan {
  if (typeof task.planMinutes === 'number' && task.planMinutes > 0) {
    return { minutes: task.planMinutes, estimated: false };
  }
  const medianValue = medianPlanMinutes(allTasks, task.typeId, task.id);
  if (medianValue && medianValue > 0) return { minutes: medianValue, estimated: true };
  return { estimated: false };
}

/* ------------------------------------------------------------------ */
/* 同窗口扣减 + 批量计算（F19.2 聚合窗口）                              */
/* ------------------------------------------------------------------ */

export interface UrgencyBatchItem {
  id: string;
  dueDate?: ISODate;
  priority: Priority;
  planMinutes?: number;
  typeCoefficient?: number;
  blocked?: boolean;
}

export interface UrgencyBatchOptions {
  /** 计算基准时刻，默认当前时间 */
  now?: Date;
  /** 任意时间区间的空闲分钟数（由 free-time 提供）；缺省按 0 可用工时 */
  freeMinutesBetween?: (from: Date, to: Date) => number;
}

export interface UrgencyBatchResult extends UrgencyResult {
  id: string;
  availableMinutes: number;
  /** 截止日结束时刻（YYYY-MM-DD 23:59:59） */
  dueAt?: Date;
}

/** 截止日按当天 23:59:59 处理（任务只存日期，不存时刻） */
export function dueEndOfDay(dueDate: ISODate): Date {
  const d = parseISODate(dueDate);
  d.setHours(23, 59, 59, 999);
  return d;
}

/**
 * 批量计算紧迫度：
 *   1. 每个任务的可用工时 = [现在, 截止] 的空闲总长；
 *   2. 多个任务共享窗口时，按截止时间升序依次扣减更早截止任务的计划时长（扣到 0 为止）；
 *   3. 截止相同按优先级高→低排序（规格修订记录：优先级取最高）；
 *   4. 已逾期任务 c = 1。
 * 返回 Map，键为任务 id；不影响输入顺序。
 */
export function computeUrgencyBatch(
  items: readonly UrgencyBatchItem[],
  options: UrgencyBatchOptions = {},
): Map<string, UrgencyBatchResult> {
  const now = options.now ?? new Date();
  const freeBetween = options.freeMinutesBetween ?? (() => 0);

  const ordered = items
    .map((item) => {
      const dueAt = item.dueDate ? dueEndOfDay(item.dueDate) : undefined;
      return {
        item,
        dueAt,
        overdue: dueAt ? dueAt.getTime() < now.getTime() : false,
      };
    })
    .sort((a, b) => {
      const ad = a.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
      const bd = b.dueAt?.getTime() ?? Number.POSITIVE_INFINITY;
      if (ad !== bd) return ad - bd;
      const ap = PRIORITY_RANK[a.item.priority] ?? 0;
      const bp = PRIORITY_RANK[b.item.priority] ?? 0;
      if (ap !== bp) return bp - ap;
      return a.item.id.localeCompare(b.item.id);
    });

  const result = new Map<string, UrgencyBatchResult>();
  let committedMinutes = 0;

  for (const { item, dueAt, overdue } of ordered) {
    const hasPlan = typeof item.planMinutes === 'number' && item.planMinutes > 0;
    const baseMinutes = overdue || !dueAt ? 0 : Math.max(0, freeBetween(now, dueAt));
    const availableMinutes = Math.max(0, baseMinutes - committedMinutes);
    const urgency = computeUrgency({
      planMinutes: hasPlan ? item.planMinutes : undefined,
      availableMinutes,
      priority: item.priority,
      typeCoefficient: item.typeCoefficient,
      overdue,
      blocked: item.blocked,
    });
    result.set(item.id, {
      ...urgency,
      id: item.id,
      availableMinutes,
      dueAt,
    });
    // 只有「未逾期且计划已知」的任务才占用后续任务的窗口
    if (!overdue && hasPlan) committedMinutes += item.planMinutes as number;
  }

  return result;
}

/** 按紧迫度排序（红 > 橙 > 黄 > 绿 > 待估；同级按 U 降序，再按截止升序） */
export function sortByUrgency<T extends { id: string; dueDate?: ISODate }>(
  list: readonly T[],
  urgencies: ReadonlyMap<string, UrgencyResult>,
): T[] {
  return list
    .slice()
    .sort((a, b) => {
      const ua = urgencies.get(a.id);
      const ub = urgencies.get(b.id);
      const ra = URGENCY_RANK[ua?.level ?? 'pending'];
      const rb = URGENCY_RANK[ub?.level ?? 'pending'];
      if (ra !== rb) return rb - ra;
      const uav = ua?.U ?? -1;
      const ubv = ub?.U ?? -1;
      if (uav !== ubv) return ubv - uav;
      const ad = a.dueDate ?? '9999-12-31';
      const bd = b.dueDate ?? '9999-12-31';
      return ad.localeCompare(bd);
    });
}

/** 中文分级标签（UI 共用，避免各页面各写一套） */
export const URGENCY_LEVEL_LABEL: Record<UrgencyLevel, string> = {
  red: '红',
  orange: '橙',
  yellow: '黄',
  green: '绿',
  pending: '待估',
};

/** 计算依据（详情抽屉展开用），与公式严格对应 */
export function explainUrgency(result: UrgencyResult): string[] {
  if (result.level === 'pending') {
    return ['计划时长未填，且同类型没有历史中位数，暂记「待估」，不进入排期建议。'];
  }
  const lines = [
    `计划时长：${result.planHours?.toFixed(2)}h${result.estimated ? '（同类型历史中位数估算，未写回字段）' : ''}`,
    `该任务可用工时：${result.availableHours.toFixed(2)}h（已扣减同窗口更早截止任务的承诺时长）`,
    `覆盖度 c = ${result.planHours?.toFixed(2)}h / max(1, ${result.availableHours.toFixed(2)}h) = ${result.c?.toFixed(2)}${(result.c ?? 0) > 1 ? '（按 1 封顶）' : ''}`,
    `优先级系数 w = ${result.w.toFixed(1)}；类型系数 t = ${result.t.toFixed(2)}`,
    `U = min(1, c) × w × t = ${result.U?.toFixed(2)}`,
  ];
  if (result.overdue) lines.push('任务已逾期，按规格 c = 1。');
  if ((result.U ?? 0) >= 1) lines.push('U ≥ 1.0 → 红。');
  else if ((result.U ?? 0) >= 0.7) lines.push('0.7 ≤ U < 1.0 → 橙。');
  else if ((result.U ?? 0) >= 0.4) lines.push('0.4 ≤ U < 0.7 → 黄。');
  else lines.push('U < 0.4 → 绿。');
  if (result.nearDeadline) {
    lines.push('剩余可用工时不足 8h（临近截止提示；按 §12.2 样例，该条件不改变分级）。');
  }
  if (result.blocked) lines.push('前置依赖未完成：显示「被阻塞」，不进入排期建议。');
  return lines;
}
