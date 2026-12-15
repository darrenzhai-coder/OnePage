// 甘特筛选（A2 / hhy）——纯函数，可单测
// 与 useGanttData 分离的原因：数据装载需要 Tauri 运行时，而筛选逻辑不需要，
// 拆开后才能在 Node 里直接验证（见 __tests__/gantt.test.ts）。
//
// 口径（F1.4）：按任务类型、状态（未开始/进行中/逾期/完成）、标签、关键词筛选，
// 不同维度之间取交集（AND），同一维度内取并集（OR）。
// 「逾期」是派生状态（F2.1 明确不持久化），所以由调用方传入 today。

import type { Task } from '../../../../contracts/types.ts';
import { isOverdue } from '../../lib/db/validate.ts';

/** 伪状态：逾期（不落库，按截止日与今天派生） */
export const OVERDUE_STATUS = 'overdue';

export interface GanttFilters {
  keyword: string;
  typeIds: string[];
  statuses: string[];
  /** 标签精确匹配（不区分大小写）；空串 = 不限 */
  tag: string;
}

export const EMPTY_FILTERS: GanttFilters = { keyword: '', typeIds: [], statuses: [], tag: '' };

/** 内存层筛选：类型 / 状态（含逾期）/ 标签 / 关键词（标题、备注、标签、技能标签） */
export function applyFilters(tasks: readonly Task[], filters: GanttFilters, today?: string): Task[] {
  const kw = filters.keyword.trim().toLowerCase();
  const tag = filters.tag.trim().toLowerCase();
  return tasks.filter((t) => {
    if (filters.typeIds.length > 0 && !filters.typeIds.includes(t.typeId)) return false;
    if (filters.statuses.length > 0 && !matchStatus(t, filters.statuses, today)) return false;
    if (tag && !t.tags.some((x) => x.toLowerCase() === tag)) return false;
    if (kw) {
      const hay = `${t.title} ${t.notes ?? ''} ${t.tags.join(' ')} ${t.skillTags.join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

function matchStatus(task: Task, statuses: readonly string[], today?: string): boolean {
  return statuses.some((s) => {
    if (s === OVERDUE_STATUS) return today ? isOverdue(task, today) : false;
    return task.status === s;
  });
}
