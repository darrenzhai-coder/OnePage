// 计划时长分布口径（规格 F9「时间分配」+ F16.2 度量口径）。
// 规则：
// 1. 每个任务的贡献 = planMinutes × weight（投入权重 0.5~2.0，缺省 1.0）后按任务类型聚合；
// 2. 未填时长的任务用「同类型历史中位数」做展示估算，标注「估算」；
// 3. 估算值只用于展示：不写回字段、不计入占比（分母只含真实填写的计划时长）；
// 4. 全部任务都没有时长时不画图，返回 hasEnoughData = false（UI 显示「数据不足」）。
import { MIN_MEASURED_TASKS, activeTasks, type StatsTask, type TaskTypeInfo } from './metrics';

export const UNKNOWN_TYPE_ID = '__unknown__';
export const UNKNOWN_TYPE_NAME = '未知类型';
const FALLBACK_TYPE_COLOR = 'var(--app-primary)';

export interface TypeDurationSlice {
  typeId: string;
  typeName: string;
  color: string;
  /** 真实填写的计划时长（已乘权重），参与占比。 */
  minutes: number;
  /** 占「真实填写」总时长的比例；总量为 0 时为 0。 */
  ratio: number;
  /** 参与真实时长统计的任务数。 */
  taskCount: number;
  /** 估算时长（已乘权重），仅展示，不计入占比。 */
  estimatedMinutes: number;
  /** 被估算的任务数。 */
  estimatedTaskCount: number;
}

export interface DurationBreakdown {
  slices: TypeDurationSlice[];
  /** Σ(真实 planMinutes × weight)。 */
  measuredMinutes: number;
  measuredTaskCount: number;
  /** Σ(估算中位数 × weight)。 */
  estimatedMinutes: number;
  estimatedTaskCount: number;
  /** 未填时长且无法估算的任务数。 */
  missingTaskCount: number;
  totalTaskCount: number;
  hasEnoughData: boolean;
}

export function median(values: readonly number[]): number | null {
  const cleaned = values.filter((value) => Number.isFinite(value) && value > 0);
  if (cleaned.length === 0) return null;
  const sorted = [...cleaned].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[middle] as number;
  const left = sorted[middle - 1] as number;
  const right = sorted[middle] as number;
  return (left + right) / 2;
}

export function normalizeWeight(weight: unknown): number {
  if (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0) return 1;
  return weight;
}

export function hasPlanMinutes(task: StatsTask): boolean {
  return typeof task.planMinutes === 'number' && Number.isFinite(task.planMinutes) && task.planMinutes > 0;
}

/** 同类型中位数；某类型无任何真实时长时回退到全局中位数（仍标注为估算）。 */
export function medianByType(
  tasks: readonly StatsTask[],
): { byType: Map<string, number>; overall: number | null } {
  const grouped = new Map<string, number[]>();
  for (const task of activeTasks(tasks)) {
    if (!hasPlanMinutes(task)) continue;
    const list = grouped.get(task.typeId) ?? [];
    list.push(task.planMinutes as number);
    grouped.set(task.typeId, list);
  }
  const byType = new Map<string, number>();
  for (const [typeId, values] of grouped) {
    const value = median(values);
    if (value !== null) byType.set(typeId, value);
  }
  const overall = median([...grouped.values()].flat());
  return { byType, overall };
}

export interface DurationOptions {
  /** 关闭估算（默认开启，与任务书一致）。 */
  estimate?: boolean;
  /** 低于该任务数时 hasEnoughData = false。 */
  minTasks?: number;
}

export function computeTypeDuration(
  tasks: readonly StatsTask[],
  taskTypes: readonly TaskTypeInfo[] = [],
  options: DurationOptions = {},
): DurationBreakdown {
  const estimateEnabled = options.estimate !== false;
  const minTasks = options.minTasks ?? MIN_MEASURED_TASKS;
  const active = activeTasks(tasks);
  const typeById = new Map(taskTypes.map((type) => [type.id, type]));

  const accumulators = new Map<string, TypeDurationSlice>();
  const ensure = (typeId: string): TypeDurationSlice => {
    const existing = accumulators.get(typeId);
    if (existing) return existing;
    const info = typeById.get(typeId);
    const slice: TypeDurationSlice = {
      typeId,
      typeName: info?.name ?? UNKNOWN_TYPE_NAME,
      color: info?.color ?? FALLBACK_TYPE_COLOR,
      minutes: 0,
      ratio: 0,
      taskCount: 0,
      estimatedMinutes: 0,
      estimatedTaskCount: 0,
    };
    accumulators.set(typeId, slice);
    return slice;
  };

  const { byType, overall } = medianByType(active);

  let measuredMinutes = 0;
  let measuredTaskCount = 0;
  let estimatedMinutes = 0;
  let estimatedTaskCount = 0;
  let missingTaskCount = 0;

  for (const task of active) {
    const slice = ensure(task.typeId);
    const weight = normalizeWeight(task.weight);
    if (hasPlanMinutes(task)) {
      const minutes = (task.planMinutes as number) * weight;
      slice.minutes += minutes;
      slice.taskCount += 1;
      measuredMinutes += minutes;
      measuredTaskCount += 1;
      continue;
    }
    if (!estimateEnabled) {
      missingTaskCount += 1;
      continue;
    }
    const fallback = byType.get(task.typeId) ?? overall;
    if (fallback === null) {
      missingTaskCount += 1;
      continue;
    }
    const minutes = fallback * weight;
    slice.estimatedMinutes += minutes;
    slice.estimatedTaskCount += 1;
    estimatedMinutes += minutes;
    estimatedTaskCount += 1;
  }

  const slices = [...accumulators.values()]
    .map((slice) => ({
      ...slice,
      ratio: measuredMinutes > 0 ? slice.minutes / measuredMinutes : 0,
    }))
    .sort((a, b) => {
      if (b.minutes !== a.minutes) return b.minutes - a.minutes;
      if (b.estimatedMinutes !== a.estimatedMinutes) return b.estimatedMinutes - a.estimatedMinutes;
      return a.typeName.localeCompare(b.typeName, 'zh-Hans-CN');
    });

  return {
    slices,
    measuredMinutes,
    measuredTaskCount,
    estimatedMinutes,
    estimatedTaskCount,
    missingTaskCount,
    totalTaskCount: active.length,
    hasEnoughData: measuredTaskCount >= minTasks,
  };
}
