// 草稿映射（A3 / hhy）——纯函数，可单测
// 契约边界：C3 的 AiTaskDraft / B2 的 IngestDraft -> 统一的 TaskInput。
// 与库无关的部分放这里，落库在 drafts.ts。

import type { AiTaskDraft, IngestDraft, TaskForm, TaskInput } from '../../../../contracts/types.ts';

/** AI 草稿 -> TaskInput；typeId 由调用方先用类型名解析好传入 */
export function taskInputFromAiDraft(draft: AiTaskDraft, typeId: string, fallbackDueDate?: string): TaskInput {
  const form: TaskForm = draft.form ?? 'deadline';
  return {
    title: draft.title.trim(),
    form,
    typeId,
    startDate: draft.startDate,
    // 截止型没有截止日期时用今天兜底，避免入库即校验失败（AI 有时只给标题）
    dueDate: draft.dueDate ?? (form === 'deadline' ? fallbackDueDate : undefined),
    planMinutes: draft.planMinutes,
    weight: 1,
    skillTags: [],
    crossSemester: false,
    priority: 'medium',
    subtasks: [],
    tags: [],
  };
}

/** 摄入草稿（B2）-> TaskInput；保留来源与解析器版本以便追溯 */
export function taskInputFromIngestDraft(draft: IngestDraft): TaskInput {
  return {
    ...draft.candidate,
    ingestSource: draft.source,
    parserVersion: draft.parserVersion,
  };
}

/** 草稿去重键：标题 + 截止日期（B2「去重」需求的最小实现） */
export function draftDedupeKey(input: Pick<TaskInput, 'title' | 'dueDate'>): string {
  return `${input.title.trim()}|${input.dueDate ?? ''}`;
}

/** 过滤掉与已有任务重复的草稿 */
export function dedupeDrafts<T extends Pick<TaskInput, 'title' | 'dueDate'>>(
  drafts: readonly T[],
  existing: readonly Pick<TaskInput, 'title' | 'dueDate'>[],
): T[] {
  const seen = new Set(existing.map(draftDedupeKey));
  const out: T[] = [];
  for (const d of drafts) {
    const key = draftDedupeKey(d);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}
