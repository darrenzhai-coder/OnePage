// 任务条视觉规则（A2 / hhy）——纯函数，把 F1.2 的状态表翻译成可断言的样式描述
//
// 之前这些判断散落在 render.ts 的 drawBar 里（直接改 canvas 状态），无法断言。
// 抽出来后：规则本身可单测（SELF_TEST A2-3 从「只能目视」变成「有断言」），
// 绘制层只负责把 BarVisual 映射到 Canvas 操作。

import type { Bar } from './layout.ts';

/** 任务条上的标记（对应 F1.2 与 F1.6 的视觉规则） */
export type BarMark =
  /** 已完成：勾选标记 */
  | 'done'
  /** 已逾期：感叹标记（红色描边另算） */
  | 'overdue'
  /** 高优先级：左侧色标 */
  | 'priority'
  /** 时间块型：锁形标记 */
  | 'lock'
  /** 时间块冲突：右上角警告点 */
  | 'conflict';

export interface BarVisual {
  /** 主体画法：实心 / 描边+低饱和平铺 */
  body: 'solid' | 'outline';
  /** 整体透明度：已完成 0.45、未开始 0.85、进行中 1 */
  alpha: number;
  /** 进度半透明覆盖（0<p<100） */
  progressOverlay: boolean;
  /** 主体描边：无 / 类型色 / 危险色（逾期） */
  outline: 'none' | 'type' | 'danger';
  // 注：原先这里有 `titleColor: 'white' | 'type'`，文字色按「是否未开始」选。
  // A3 起改为按条色亮度选（bar-text-color.ts pickBarTextColor），字段已删除。
  marks: BarMark[];
}

/** 负载视图里时间块「底色带」的填充透明度（F1.6：独立图层/底色） */
export const BAND_FILL_ALPHA = 0.14;
export const BAND_BORDER_ALPHA = 0.45;

export interface BarVisualInput {
  status: Bar['status'];
  progress: number;
  overdue: boolean;
  highPriority: boolean;
  locked: boolean;
  /** 是否与另一个时间块冲突（F3 冲突提示） */
  conflict?: boolean;
}

/**
 * F1.2 状态表：
 *   进行中   实心条 + 进度填充
 *   未开始   描边 / 低饱和平铺
 *   已逾期   红色描边 + 感叹标记
 *   已完成   降低透明度 + 勾选标记
 *   高优先级 左侧色标
 * F1.6：时间块型 = 实心块 + 锁形标记
 */
export function barVisual(bar: BarVisualInput): BarVisual {
  const done = bar.status === 'done';
  const notStarted = bar.status === 'not-started';
  const marks: BarMark[] = [];

  if (done) marks.push('done');
  if (bar.overdue) marks.push('overdue');
  if (bar.highPriority) marks.push('priority');
  if (bar.locked) marks.push('lock');
  if (bar.conflict) marks.push('conflict');

  return {
    body: notStarted ? 'outline' : 'solid',
    alpha: done ? 0.45 : notStarted ? 0.85 : 1,
    progressOverlay: bar.progress > 0 && bar.progress < 100,
    outline: bar.overdue ? 'danger' : notStarted ? 'type' : 'none',
    marks,
  };
}

/** 勾选标记（已完成）：用于绘制层画对勾 */
export function hasMark(v: BarVisual, mark: BarMark): boolean {
  return v.marks.includes(mark);
}
