// 泳道顺序（A2 / hhy，对应规格 F1.4「泳道顺序可自定义拖拽调整」）
//
// 存储：settings 表的 `gantt.laneOrder`（JSON 字符串数组，元素是 task_types.id）。
// 为什么不用 module_configs / 不改契约：任务书 §3 说「表结构与迁移由 hhy 维护」，
// 但 contracts 是冻结的；settings 是已有键值表，加一个键不需要动 DDL，
// 也不会与 zfk 的「设置」页冲突（它读写同一个 repo）。
//
// 纯函数部分（解析/序列化/移动/合并）放这里，单测不碰数据库。

import type { TaskType } from '../../../../contracts/types.ts';

export const LANE_ORDER_KEY = 'gantt.laneOrder';

/** 解析已保存的顺序；非法 JSON / 非字符串数组 → 空数组（退回类型默认顺序） */
export function parseLaneOrder(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    const ids = v.filter((x): x is string => typeof x === 'string' && x.length > 0);
    return dedupe(ids);
  } catch {
    return [];
  }
}

export function serializeLaneOrder(ids: readonly string[]): string {
  return JSON.stringify(dedupe(ids));
}

function dedupe(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * 把第 from 个元素移到第 to 个位置（越界自动夹取）。
 * 用于泳道标题列的「上移/下移」与后续拖拽排序。
 */
export function moveLaneId(ids: readonly string[], from: number, to: number): string[] {
  const list = [...ids];
  if (list.length === 0) return list;
  const a = Math.max(0, Math.min(list.length - 1, from));
  const b = Math.max(0, Math.min(list.length - 1, to));
  if (a === b) return list;
  const [item] = list.splice(a, 1);
  list.splice(b, 0, item);
  return list;
}

/** 当前应保存的完整顺序：以现有 order 为骨架，补齐新出现/缺失的类型 id */
export function completeLaneOrder(
  types: readonly TaskType[],
  order: readonly string[],
): string[] {
  const known = new Set(types.map((t) => t.id));
  const kept = order.filter((id) => known.has(id));
  const keptSet = new Set(kept);
  const appended = types.map((t) => t.id).filter((id) => !keptSet.has(id));
  return [...kept, ...appended];
}

/** 上移一位后的顺序（供泳道设置面板用） */
export function laneUp(order: readonly string[], index: number): string[] {
  return moveLaneId(order, index, index - 1);
}

/** 下移一位后的顺序 */
export function laneDown(order: readonly string[], index: number): string[] {
  return moveLaneId(order, index, index + 1);
}
