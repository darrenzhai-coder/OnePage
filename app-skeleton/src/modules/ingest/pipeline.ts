// B2 · 流水线编排（抽取 → 去重 → 入库）
//
// 把「一步做一件事」的函数串起来，UI 只负责展示和编辑。
// 这样测试可以直接测 analyze/commit，不用挂 React。

import type { ISODate, Task } from '@contracts/types';
import { candidateToTaskInput, extractCandidates, LOW_CONFIDENCE } from './rules';
import type { ExtractContext, IngestCandidate } from './rules';
import { markDuplicates, summarize } from './dedupe';
import type { CandidateStats } from './dedupe';
import { toExistingLite } from './mock-task-store';
import type { TaskRepository } from './task-repo-port';

/** 解析器版本：写进任务的 parserVersion 字段，事后能追责（F17.4）。 */
export const PARSER_VERSION = 'rules-0.1.0';

export interface AnalyzeOptions {
  importDate: ISODate;
  courses?: string[];
  now?: Date;
  /** 去重开关（规格要求「去重策略可关闭」） */
  dedupeEnabled?: boolean;
  /** 与库内任务比对的日期范围，默认前后两年 */
  rangeStart?: ISODate;
  rangeEnd?: ISODate;
}

export interface AnalyzeResult {
  candidates: IngestCandidate[];
  stats: CandidateStats;
}

/** 原文 → 候选列表（含重复标记与统计）。 */
export async function analyze(
  raw: string,
  repo: TaskRepository,
  opts: AnalyzeOptions,
): Promise<AnalyzeResult> {
  const ctx: ExtractContext = {
    importDate: opts.importDate,
    courses: opts.courses ?? [],
    now: opts.now,
  };

  const extracted = extractCandidates(raw, ctx);

  const year = Number(opts.importDate.slice(0, 4)) || new Date().getFullYear();
  const start = opts.rangeStart ?? `${year - 1}-01-01`;
  const end = opts.rangeEnd ?? `${year + 1}-12-31`;
  const existingTasks = await repo.listByRange(start, end);

  const { candidates, duplicateCount } = markDuplicates(
    extracted,
    toExistingLite(existingTasks),
    opts.dedupeEnabled ?? true,
  );

  const stats = summarize(candidates, LOW_CONFIDENCE);
  return { candidates, stats: { ...stats, duplicates: duplicateCount } };
}

export interface CommitResult {
  created: Task[];
  skipped: number;
}

/**
 * 只写入被勾选的候选。
 * 未勾选 / 取消 == 不写库（验收红线：取消不写任何数据），所以这里不接受「全部」语义，
 * 必须显式传 selected=true 的列表。
 */
export async function commit(
  candidates: IngestCandidate[],
  repo: TaskRepository,
  opts: { source: 'text' | 'image' },
): Promise<CommitResult> {
  const selected = candidates.filter((c) => c.selected && c.title.trim() !== '');
  const skipped = candidates.length - selected.length;
  if (selected.length === 0) return { created: [], skipped };

  const inputs = selected.map((c) =>
    candidateToTaskInput(c, { parserVersion: PARSER_VERSION, source: opts.source }),
  );
  const created = await repo.createBatch(inputs);
  return { created, skipped };
}

/** 面板顶部的统计条文案。 */
export function statsText(stats: CandidateStats): string {
  const parts = [`共 ${stats.total} 条`, `已勾选 ${stats.selected} 条`];
  if (stats.duplicates > 0) parts.push(`疑似重复 ${stats.duplicates} 条`);
  if (stats.lowConfidence > 0) parts.push(`低置信度 ${stats.lowConfidence} 条`);
  return parts.join(' · ');
}
