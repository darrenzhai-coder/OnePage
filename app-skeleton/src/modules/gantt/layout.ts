// 甘特布局内核（A2 / hhy）——纯函数，可单测
// 泳道 = 任务类型；任务条几何由 [有效开始, 有效结束] 与 scale 决定。

import type { Task, TaskType, Priority } from '../../../../contracts/types.ts';
import type { GanttScale } from './scale.ts';
import { dateToX, dayIndexOf } from './scale.ts';
import { effectiveStartDate, effectiveEndDate, isOverdue, timeBlocksConflict } from '../../lib/db/validate.ts';
export const LANE_HEIGHT = 44;
export const LANE_GAP = 4;
export const BAR_HEIGHT = 22;
export const BAR_INSET = 2;
/** 泳道内多行任务条的行距与泳道上下留白（重叠任务条纵向分行用） */
export const BAR_ROW_GAP = 4;
export const LANE_PAD = 4;
/** 判定「拖到了任务条端点」的像素阈值 */
export const EDGE_HIT_PX = 7;

export interface Lane {
  typeId: string;
  name: string;
  color: string;
  index: number;
  /** 泳道顶部 y（画布坐标） */
  y: number;
  height: number;
}

/**
 * 泳道顺序（F1.4：泳道顺序可自定义拖拽调整）。
 * `order` 是用户保存的类型 id 顺序（settings: gantt.laneOrder）；
 * 未出现在 order 里的类型按原类型列表顺序追加在末尾，保证新增类型不会消失。
 */
export function orderTypesByPreference(
  types: readonly TaskType[],
  order: readonly string[] | undefined,
): TaskType[] {
  if (!order || order.length === 0) return [...types];
  const rank = new Map<string, number>();
  order.forEach((id, i) => rank.set(id, i));
  return [...types].sort((a, b) => {
    const ra = rank.has(a.id) ? (rank.get(a.id) as number) : Number.MAX_SAFE_INTEGER;
    const rb = rank.has(b.id) ? (rank.get(b.id) as number) : Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    return 0; // 都不在 order 里：保持原顺序（Array#sort 稳定）
  });
}

/** 泳道顺序跟随任务类型的列表顺序（可用 order 覆盖，见 F1.4） */
export function buildLanes(
  types: readonly TaskType[],
  tasks: readonly Task[],
  order?: readonly string[],
): Lane[] {
  const present = new Set(tasks.map((t) => t.typeId));
  // 只显示有任务的类型，避免学期视图下大量空泳道
  const used = types.filter((t) => present.has(t.id));
  const source = orderTypesByPreference(used.length > 0 ? used : types, order);
  return source.map((t, index) => ({
    typeId: t.id,
    name: t.name,
    color: t.color,
    index,
    y: index * (LANE_HEIGHT + LANE_GAP),
    height: LANE_HEIGHT,
  }));
}

export interface Bar {
  taskId: string;
  laneIndex: number;
  typeId: string;
  /** 左端 x（含） */
  x: number;
  /** 宽度 px */
  w: number;
  y: number;
  h: number;
  color: string;
  progress: number;
  overdue: boolean;
  highPriority: boolean;
  /** 时间块型：锁定块，不可拉伸两端 */
  locked: boolean;
  status: Task['status'];
  title: string;
  form: Task['form'];
}

export interface LayoutOptions {
  /** 今天（ISO），用于逾期判定 */
  today: string;
  /**
   * 是否把时间块型也画成任务条（F1.6「负载视图」）。
   * false = 默认视图：只画截止型条，时间块以降饱和的底色带呈现（见 layoutBands）。
   */
  showTimeBlocks?: boolean;
  /** 有冲突的时间块任务 id（画警告点） */
  conflictIds?: ReadonlySet<string>;
}

/** 单条任务的水平几何：左端=有效开始，右端=有效结束（含当天，故 +1 天宽） */
export function barGeometry(
  scale: GanttScale,
  task: Pick<Task, 'form' | 'startDate' | 'endDate' | 'dueDate' | 'planMinutes'>,
): { x: number; w: number; startDate?: string; endDate?: string } {
  const start = effectiveStartDate(task);
  const end = effectiveEndDate(task);
  if (!start || !end) return { x: 0, w: 0, startDate: start, endDate: end };

  const x0 = dateToX(scale, start);
  const x1 = dateToX(scale, end) + scale.pxPerDay; // 含结束当天
  return { x: x0, w: Math.max(scale.pxPerDay * 0.5, x1 - x0), startDate: start, endDate: end };
}

export function layoutBars(
  tasks: readonly Task[],
  lanes: readonly Lane[],
  scale: GanttScale,
  options: LayoutOptions,
): Bar[] {
  const laneByType = new Map(lanes.map((l) => [l.typeId, l]));
  const bars: Bar[] = [];
  const showTimeBlocks = options.showTimeBlocks !== false;
  for (const task of tasks) {
    if (!showTimeBlocks && task.form === 'time-block') continue; // 默认视图：时间块只作底色带
    const lane = laneByType.get(task.typeId);
    if (!lane) continue; // 类型被筛掉
    const geo = barGeometry(scale, task);
    if (geo.w <= 0) continue;
    // 可视范围裁剪：完全在范围外就不生成 bar（性能关键）
    if (geo.x + geo.w < 0 || geo.x > scale.width) continue;

    bars.push({
      taskId: task.id,
      laneIndex: lane.index,
      typeId: task.typeId,
      x: geo.x,
      w: geo.w,
      y: lane.y + (LANE_HEIGHT - BAR_HEIGHT) / 2,
      h: BAR_HEIGHT,
      color: lane.color,
      progress: task.progress,
      overdue: isOverdue(task, options.today),
      highPriority: (task.priority as Priority) === 'high',
      locked: task.form === 'time-block',
      status: task.status,
      title: task.title,
      form: task.form,
    });
  }
  return bars;
}

/* ------------------------- 泳道内分行（重叠任务条堆叠） ------------------------- */

/**
 * 同一泳道内时间相交的任务条纵向分行（贪心区间划分）：
 * 每条泳道内按左端排序，逐条放到「当前最右端不超过其左端」的最小行；
 * 然后按各泳道行数重算泳道高度与累计 y，并把任务条定位到对应行。
 * 调用方传入 buildLanes + layoutBars 的结果，得到最终可渲染的泳道与任务条。
 */
export function stackLaneBars(
  lanes: readonly Lane[],
  bars: readonly Bar[],
): { lanes: Lane[]; bars: Bar[] } {
  const byLane = new Map<number, Bar[]>();
  for (const b of bars) {
    const arr = byLane.get(b.laneIndex) ?? [];
    arr.push(b);
    byLane.set(b.laneIndex, arr);
  }
  const rowsByLane = new Map<number, number>();
  const barRow = new Map<string, number>();
  for (const [laneIndex, arr] of byLane) {
    arr.sort((a, b) => a.x - b.x || b.w - a.w);
    const rowEnds: number[] = [];
    for (const b of arr) {
      let row = rowEnds.findIndex((end) => end <= b.x);
      if (row === -1) {
        row = rowEnds.length;
        rowEnds.push(0);
      }
      rowEnds[row] = b.x + b.w;
      barRow.set(b.taskId, row);
    }
    rowsByLane.set(laneIndex, Math.max(1, rowEnds.length));
  }

  let y = 0;
  const lanesOut = lanes.map((l) => {
    const rows = rowsByLane.get(l.index) ?? 1;
    const height = Math.max(
      LANE_HEIGHT,
      rows * (BAR_HEIGHT + BAR_ROW_GAP) - BAR_ROW_GAP + LANE_PAD * 2,
    );
    const lane = { ...l, y, height };
    y += height + LANE_GAP;
    return lane;
  });
  const laneByIndex = new Map(lanesOut.map((l) => [l.index, l]));
  const barsOut = bars.map((b) => {
    const lane = laneByIndex.get(b.laneIndex);
    const row = barRow.get(b.taskId) ?? 0;
    return { ...b, y: (lane?.y ?? 0) + LANE_PAD + row * (BAR_HEIGHT + BAR_ROW_GAP) };
  });
  return { lanes: lanesOut, bars: barsOut };
}

/* ------------------------- 时间块底色带（F1.6） ------------------------- */

/** 时间块在默认视图里的呈现：贯穿泳道高度的浅底色带（「独立图层」） */
export interface Band {
  taskId: string;
  laneIndex: number;
  typeId: string;
  x: number;
  w: number;
  y: number;
  h: number;
  color: string;
  title: string;
  conflict: boolean;
}

export interface BandOptions {
  /** 有冲突的时间块任务 id */
  conflictIds?: ReadonlySet<string>;
}

/** 只给时间块型生成底色带；同样只保留与可视范围相交的（性能约定） */
export function layoutBands(
  tasks: readonly Task[],
  lanes: readonly Lane[],
  scale: GanttScale,
  options: BandOptions = {},
): Band[] {
  const laneByType = new Map(lanes.map((l) => [l.typeId, l]));
  const bands: Band[] = [];
  for (const task of tasks) {
    if (task.form !== 'time-block') continue;
    const lane = laneByType.get(task.typeId);
    if (!lane) continue;
    const geo = barGeometry(scale, task);
    if (geo.w <= 0) continue;
    if (geo.x + geo.w < 0 || geo.x > scale.width) continue;
    bands.push({
      taskId: task.id,
      laneIndex: lane.index,
      typeId: task.typeId,
      x: geo.x,
      w: geo.w,
      y: lane.y,
      h: lane.height,
      color: lane.color,
      title: task.title,
      conflict: options.conflictIds?.has(task.id) ?? false,
    });
  }
  return bands;
}

/** 时间块两两冲突的 id 集合（F3：冲突检测以时间块为准） */
export function conflictTaskIds(tasks: readonly Task[]): Set<string> {
  const blocks = tasks.filter((t) => t.form === 'time-block');
  const ids = new Set<string>();
  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      if (timeBlocksConflict(blocks[i], blocks[j])) {
        ids.add(blocks[i].id);
        ids.add(blocks[j].id);
      }
    }
  }
  return ids;
}

/** 点在哪个底色带上（默认视图里点时间块 → 打开详情） */
export function hitTestBand(bands: readonly Band[], x: number, y: number): Band | null {
  for (let i = bands.length - 1; i >= 0; i -= 1) {
    const b = bands[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}

export function totalHeight(lanes: readonly Lane[]): number {
  if (lanes.length === 0) return LANE_HEIGHT;
  const last = lanes[lanes.length - 1];
  return last.y + last.height + LANE_GAP;
}

export function hitTestBar(bars: readonly Bar[], x: number, y: number): Bar | null {
  // 逆序遍历：后画的在上层
  for (let i = bars.length - 1; i >= 0; i -= 1) {
    const b = bars[i];
    if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
  }
  return null;
}

export type BarZone = 'start' | 'end' | 'middle';

/** 判定点在任务条上的哪个区域；锁定块（时间块型）只返回 middle */
export function hitTestZone(bar: Bar, x: number, edgePx = EDGE_HIT_PX): BarZone {
  if (bar.locked) return 'middle';
  if (x - bar.x <= edgePx) return 'start';
  if (bar.x + bar.w - x <= edgePx) return 'end';
  return 'middle';
}

/** 点在哪个泳道（空白拖拽新建用）；不在任何泳道返回 null */
export function hitTestLane(lanes: readonly Lane[], y: number): Lane | null {
  for (const lane of lanes) {
    if (y >= lane.y && y <= lane.y + lane.height) return lane;
  }
  return null;
}

/** 像素区间 -> 起止日期（空白拖拽新建用，含首尾对齐） */
export function rectToDateRange(
  scale: GanttScale,
  x0: number,
  x1: number,
): { start: string; end: string } {
  const lo = Math.min(x0, x1);
  const hi = Math.max(x0, x1);
  const startIdx = Math.max(0, Math.floor(lo / scale.pxPerDay));
  const endIdx = Math.max(startIdx, Math.ceil(hi / scale.pxPerDay) - 1);
  const dayToIso = (idx: number): string => {
    const d = new Date(`${scale.start}T00:00:00`);
    d.setDate(d.getDate() + idx);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  return { start: dayToIso(startIdx), end: dayToIso(endIdx) };
}

/** 今日线的 x 坐标（不在可视范围返回 null） */
export function todayLineX(scale: GanttScale, today: string): number | null {
  const idx = dayIndexOf(scale, today);
  if (idx < 0 || idx > scale.totalDays - 1) return null;
  return idx * scale.pxPerDay;
}

/** 依赖箭头端点计算（F2.2 依赖字段 + 甘特箭头） */
export interface ArrowHint {
  fromTaskId: string;
  toTaskId: string;
}

export function arrowPath(
  from: Bar,
  to: Bar,
): { x1: number; y1: number; x2: number; y2: number } {
  return {
    x1: from.x + from.w,
    y1: from.y + from.h / 2,
    x2: to.x,
    y2: to.y + to.h / 2,
  };
}
