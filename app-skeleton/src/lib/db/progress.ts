// 子任务与进度（A1 / hhy）
// 规格 F2.3：主任务进度默认按子任务完成比例自动计算，允许手动覆盖。

import type { Subtask } from '../../../../contracts/types.ts';

/** 子任务完成比例，0~100 整数；无子任务返回 null（表示「无自动值」） */
export function progressFromSubtasks(subtasks: readonly Subtask[] | undefined): number | null {
  if (!subtasks || subtasks.length === 0) return null;
  const done = subtasks.filter((s) => s.done).length;
  return Math.round((done / subtasks.length) * 100);
}

export function clampProgress(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(100, Math.round(v)));
}

/**
 * 解析最终进度。
 * - 有子任务：以自动计算为准（manual 仅在显式 override 时覆盖）
 * - 无子任务：用 manual
 * @param manualOverride 为 true 时以 manual 为准（用户在详情抽屉里手改过）
 */
export function resolveProgress(
  subtasks: readonly Subtask[] | undefined,
  manual: number | undefined,
  manualOverride = false,
): number {
  const auto = progressFromSubtasks(subtasks);
  if (manualOverride) return clampProgress(manual ?? auto ?? 0);
  if (auto !== null) return auto;
  return clampProgress(manual ?? 0);
}

/** 全部子任务完成即视为任务完成 */
export function isSubtasksAllDone(subtasks: readonly Subtask[] | undefined): boolean {
  return !!subtasks && subtasks.length > 0 && subtasks.every((s) => s.done);
}
