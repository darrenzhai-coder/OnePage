// 甘特拖拽状态机（A2 / hhy）——纯函数，无 DOM / React 依赖，可单测
//
// 为什么单独抽出来：任务书 A2 的验收项「拖拽平移与拉端改期正确，0.5 天吸附，撤销可恢复」
// 之前只能靠人工在窗口里点一遍（SELF_TEST A2-2 记的是 🔶）。指针事件本身难测，
// 但「按下 → 移动 → 松手」的状态迁移、吸附、边界夹取、落库补丁、撤销条目
// 全是纯计算，抽到这里就能用真实断言覆盖；组件只剩「读指针坐标 → 调这里 → 写库」。
//
// 规则来源：
//   F1.3-1 拖拽移动吸附 0.5 天（月/学期档按天）
//   F1.3-2 拖左端改开始、拖右端改截止，不允许结束早于开始
//   F1.6   时间块型可整体平移（需二次确认）、不可拉伸两端

import type { Task, TaskPatch } from '../../../../contracts/types.ts';
import type { Bar } from './layout.ts';
import type { GanttScale } from './scale.ts';
import { snapDelta } from './scale.ts';
import { addDays } from '../../lib/db/dates.ts';
import { effectiveEndDate, effectiveStartDate } from '../../lib/db/validate.ts';

/** 拖动任务条时的三种意图 */
export type DragKind = 'move' | 'resize-start' | 'resize-end';

export interface BarDrag {
  kind: DragKind;
  task: Task;
  /** 按下时命中的 bar（几何快照，拖动期间不变） */
  bar: Bar;
  /** 按下时的画布 x */
  startX: number;
  /** 吸附后的位移（保留 0.5 精度，仅用于预览） */
  deltaPrecise: number;
  /** 落库用的整日位移（CHG-003：ISODate 无半天精度） */
  deltaDays: number;
}

/** 在空白泳道上拖出新任务 */
export interface CreateDrag {
  typeId: string;
  laneY: number;
  laneHeight: number;
  startX: number;
  currentX: number;
}

export type DragState = BarDrag | CreateDrag | null;

export function isBarDrag(drag: DragState): drag is BarDrag {
  return drag !== null && 'task' in drag;
}

export function isCreateDrag(drag: DragState): drag is CreateDrag {
  return drag !== null && 'typeId' in drag;
}

export function beginBarDrag(kind: DragKind, task: Task, bar: Bar, startX: number): BarDrag {
  return { kind, task, bar, startX, deltaPrecise: 0, deltaDays: 0 };
}

export function beginCreateDrag(typeId: string, laneY: number, laneHeight: number, startX: number): CreateDrag {
  return { typeId, laneY, laneHeight, startX, currentX: startX };
}

/**
 * 指针移动时推进状态。
 * 位移没跨过吸附步长时返回原对象（引用相等），调用方可据此跳过重绘。
 */
export function updateDrag(drag: DragState, x: number, scale: GanttScale): DragState {
  if (!drag) return null;
  if (isCreateDrag(drag)) {
    if (x === drag.currentX) return drag;
    return { ...drag, currentX: x };
  }
  const raw = (x - drag.startX) / scale.pxPerDay;
  const precise = snapDelta(raw, scale.mode);
  if (precise === drag.deltaPrecise) return drag;
  return { ...drag, deltaPrecise: precise, deltaDays: Math.round(precise) };
}

export interface Ghost {
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface Marquee {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 拖动中的虚线预览框（覆盖层绘制用） */
export function ghostFor(drag: DragState, scale: GanttScale): Ghost | null {
  if (!drag || !isBarDrag(drag)) return null;
  const px = drag.deltaPrecise * scale.pxPerDay;
  const b = drag.bar;
  const sign = drag.deltaPrecise > 0 ? '+' : '';
  const days = `${sign}${drag.deltaPrecise} 天`;
  if (drag.kind === 'move') {
    return { x: b.x + px, y: b.y, w: b.w, h: b.h, label: `平移 ${days}` };
  }
  if (drag.kind === 'resize-start') {
    return { x: b.x + px, y: b.y, w: Math.max(2, b.w - px), h: b.h, label: `开始 ${days}` };
  }
  return { x: b.x, y: b.y, w: Math.max(2, b.w + px), h: b.h, label: `结束 ${days}` };
}

/** 空白拖拽的选区框（覆盖层绘制用） */
export function marqueeFor(drag: DragState): Marquee | null {
  if (!drag || !isCreateDrag(drag)) return null;
  return {
    x: Math.min(drag.startX, drag.currentX),
    y: drag.laneY,
    w: Math.abs(drag.currentX - drag.startX),
    h: drag.laneHeight,
  };
}

export interface DragCommit {
  /** 要落库的补丁 */
  patch: TaskPatch;
  /** 撤销栈与提示文案 */
  label: string;
  /** F1.6：时间块整体平移需二次确认 */
  requiresConfirm: boolean;
}

/** 是否被允许拖动（时间块型不可拉伸两端） */
export function canDrag(kind: DragKind, task: Pick<Task, 'form'>): boolean {
  if (task.form === 'time-block' && kind !== 'move') return false;
  return true;
}

/**
 * 松手后把拖拽结果翻译成数据库补丁。
 * 返回 null 表示「无需写库」：没移动、或该操作对此时任务形态不合法。
 */
export function commitBarDrag(drag: DragState): DragCommit | null {
  if (!drag || !isBarDrag(drag)) return null;
  const { task, kind, deltaDays } = drag;
  if (deltaDays === 0) return null;
  if (!canDrag(kind, task)) return null;

  if (kind === 'move') {
    return {
      patch: {
        startDate: task.startDate ? addDays(task.startDate, deltaDays) : undefined,
        dueDate: task.dueDate ? addDays(task.dueDate, deltaDays) : undefined,
        endDate: task.endDate ? addDays(task.endDate, deltaDays) : undefined,
      },
      label: `平移「${task.title}」${deltaDays} 天`,
      requiresConfirm: task.form === 'time-block',
    };
  }

  // 边界用「有效」起止（截止型没填开始日时 = 截止 − 计划时长），
  // 否则「只有截止日」的任务拖右端会一直被判成越过开始日而拉不动。
  const effStart = effectiveStartDate(task);
  const effEnd = effectiveEndDate(task);

  if (kind === 'resize-start') {
    if (!effStart || !effEnd) return null;
    const next = addDays(effStart, deltaDays);
    return {
      patch: { startDate: next > effEnd ? effEnd : next },
      label: `调整「${task.title}」开始时间`,
      requiresConfirm: false,
    };
  }

  if (!effStart || !effEnd) return null;
  const raw = addDays(effEnd, deltaDays);
  const next = raw < effStart ? effStart : raw;
  return {
    patch: task.form === 'time-block' ? { endDate: next } : { dueDate: next },
    label: `调整「${task.title}」截止时间`,
    requiresConfirm: false,
  };
}

/* ------------------------------ 撤销栈 ------------------------------ */

export interface UndoEntry {
  taskId: string;
  /** 回滚用补丁 */
  before: TaskPatch;
  /** 重做用补丁（当前只做撤销，保留以便后续加重做） */
  after: TaskPatch;
  label: string;
}

/** 拖拽前需要记录的字段（撤销恢复用） */
export function beforePatchOf(task: Pick<Task, 'startDate' | 'dueDate' | 'endDate'>): TaskPatch {
  return { startDate: task.startDate, dueDate: task.dueDate, endDate: task.endDate };
}

export function makeUndoEntry(task: Task, commit: DragCommit): UndoEntry {
  return {
    taskId: task.id,
    before: beforePatchOf(task),
    after: commit.patch,
    label: commit.label,
  };
}

/** 入栈：只保留最近 max 条（默认 50），避免长会话内存膨胀 */
export function pushUndo(stack: readonly UndoEntry[], entry: UndoEntry, max = 50): UndoEntry[] {
  const next = [...stack, entry];
  return next.length > max ? next.slice(next.length - max) : next;
}

/** 出栈：返回 [栈顶条目, 剩余栈]；空栈返回 [null, 原栈] */
export function popUndo(stack: readonly UndoEntry[]): [UndoEntry | null, UndoEntry[]] {
  if (stack.length === 0) return [null, []];
  return [stack[stack.length - 1], stack.slice(0, -1)];
}
