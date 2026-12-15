// B2 · 去重（纯函数）
//
// 规格口径（F17.1「批量与去重」+ jcy.md B2 第 4 条）：**同课程 + 同截止视为重复**。
// 这里刻意做得保守：拿不到课程名时**不算重复**——宁可让用户自己看着删，
// 也不要因为「同一天截止」把两门课的作业误杀成一条。

import type { ISODate } from '@contracts/types';
import type { IngestCandidate } from './rules';

export interface ExistingTaskLite {
  id: string;
  title: string;
  dueDate?: ISODate;
  /** 从 tags 的 `课程:xxx` 派生（Task 没有 courseId 字段，见变更申请讨论） */
  courseName?: string;
}

export function dedupeKeyOf(input: { courseName?: string; dueDate?: ISODate }): string | null {
  const course = (input.courseName ?? '').trim();
  const due = input.dueDate;
  if (course === '' || !due) return null;
  return `${course}@${due}`;
}

export interface DedupeResult {
  candidates: IngestCandidate[];
  duplicateCount: number;
}

/**
 * 给候选打重复标记。
 * - 与库内已有任务重复 → duplicateOf = 已有任务标题
 * - 与本批前面的候选重复 → duplicateOf = 「本批第 N 条」
 * 重复项一律 selected=false（面板上默认不勾，但用户仍可手动勾回来）。
 */
export function markDuplicates(
  candidates: IngestCandidate[],
  existing: ExistingTaskLite[],
  enabled = true,
): DedupeResult {
  if (!enabled) {
    return { candidates: candidates.map((c) => ({ ...c, duplicateOf: undefined })), duplicateCount: 0 };
  }

  const fromDb = new Map<string, string>();
  for (const task of existing) {
    const key = dedupeKeyOf({ courseName: task.courseName, dueDate: task.dueDate });
    if (key && !fromDb.has(key)) fromDb.set(key, task.title);
  }

  const seenInBatch = new Map<string, number>();
  let duplicateCount = 0;

  const next = candidates.map((candidate, index) => {
    const key = dedupeKeyOf(candidate);
    if (!key) return { ...candidate, duplicateOf: undefined };

    const dbTitle = fromDb.get(key);
    const batchIndex = seenInBatch.get(key);
    if (!seenInBatch.has(key)) seenInBatch.set(key, index);

    if (dbTitle !== undefined || batchIndex !== undefined) {
      duplicateCount += 1;
      return {
        ...candidate,
        duplicateOf: dbTitle ?? `本批第 ${(batchIndex ?? 0) + 1} 条`,
        selected: false,
      };
    }
    return { ...candidate, duplicateOf: undefined };
  });

  return { candidates: next, duplicateCount };
}

export interface CandidateStats {
  total: number;
  selected: number;
  duplicates: number;
  lowConfidence: number;
}

export function summarize(candidates: IngestCandidate[], lowConfidence: number): CandidateStats {
  return {
    total: candidates.length,
    selected: candidates.filter((c) => c.selected).length,
    duplicates: candidates.filter((c) => c.duplicateOf !== undefined).length,
    lowConfidence: candidates.filter((c) => c.confidence < lowConfidence).length,
  };
}
