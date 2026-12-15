// 草稿落库（A3 / hhy）—— 接收 AI 草稿（C3）与摄入草稿（B2）
//
// 任务书 A3 第 6 条：接收 C3 的 AI 草稿（确认后写入）与 B2 摄入草稿（统一 TaskInput 类型）。
// 纯映射在 draft-map.ts（可单测）；本文件只负责解析类型与写库。

import type { AiTaskDraft, IngestDraft, Task, TaskType } from '../../../../contracts/types.ts';
import { getRepos } from '../../lib/db/index.ts';
import { notifyTaskChanged } from '../../lib/db/events.ts';
import { todayISO } from '../../lib/db/dates.ts';
import { taskInputFromAiDraft, taskInputFromIngestDraft, dedupeDrafts } from './draft-map.ts';

export { taskInputFromAiDraft, taskInputFromIngestDraft, dedupeDrafts, draftDedupeKey } from './draft-map.ts';

export interface DraftApplyResult {
  task: Task;
  /** 类型名未匹配到已有类型时回退到的类型 id（便于提示用户） */
  fallbackTypeId?: string;
}

/** 类型名 -> id；找不到回退第一个类型，再没有就建「未分类」 */
export async function resolveTypeId(typeName?: string): Promise<{ typeId: string; fallback: boolean }> {
  const repos = await getRepos();
  const types: TaskType[] = await repos.taskTypes.list();
  if (typeName) {
    const hit = types.find((t) => t.name === typeName.trim());
    if (hit) return { typeId: hit.id, fallback: false };
  }
  if (types.length > 0) return { typeId: types[0].id, fallback: true };
  const created = await repos.taskTypes.create({ name: '未分类', color: '#9ca3af' });
  return { typeId: created.id, fallback: true };
}

/** 用 AI 草稿创建任务（调用方必须先让用户确认过草稿内容） */
export async function applyAiDraft(draft: AiTaskDraft): Promise<DraftApplyResult> {
  const { typeId, fallback } = await resolveTypeId(draft.typeName);
  const repos = await getRepos();
  const task = await repos.tasks.create(taskInputFromAiDraft(draft, typeId, todayISO()));
  notifyTaskChanged(task.id);
  return { task, fallbackTypeId: fallback ? typeId : undefined };
}

/** 用摄入草稿（B2）创建任务 */
export async function applyIngestDraft(draft: IngestDraft): Promise<Task> {
  const repos = await getRepos();
  const task = await repos.tasks.create(taskInputFromIngestDraft(draft));
  notifyTaskChanged(task.id);
  return task;
}

/**
 * 批量确认摄入草稿（B2 确认面板「批量写入」用）。
 * @param skipDuplicates true 时按「标题+截止」与库内现有任务去重
 */
export async function applyIngestDrafts(drafts: IngestDraft[], skipDuplicates = true): Promise<Task[]> {
  const repos = await getRepos();
  const candidates = drafts.map((d) => taskInputFromIngestDraft(d));
  let toWrite = candidates;
  if (skipDuplicates) {
    const existing = await repos.tasks.list();
    toWrite = dedupeDrafts(candidates, existing);
  }
  if (toWrite.length === 0) return [];
  const tasks = await repos.tasks.createMany(toWrite);
  notifyTaskChanged();
  return tasks;
}
