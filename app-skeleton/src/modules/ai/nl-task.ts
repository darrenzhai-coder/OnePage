// 自然语言建任务（任务书 C3-4：输入 → 结构化 JSON → 校验 → 草稿确认 → TaskRepo）
// 只发送最小上下文（当天日期/星期），不发送任何已有任务正文（任务书 C3-3 隐私口径）。

import { z } from 'zod';
import type { AiTaskDraft, TaskInput } from '@contracts/types';
import { chatCompletion, AiError } from './provider';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const draftSchema = z.object({
  title: z.string().trim().min(1),
  startDate: z.string().regex(ISO_DATE).optional(),
  dueDate: z.string().regex(ISO_DATE).optional(),
  endDate: z.string().regex(ISO_DATE).optional(),
  form: z.enum(['deadline', 'time-block', 'long-term']).optional(),
  typeName: z.string().trim().optional(),
  planMinutes: z.number().int().positive().max(24 * 60).optional(),
  confidence: z.number().min(0).max(1).catch(0.5),
});

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function buildSystemPrompt(): string {
  const now = new Date();
  const today = localDate(now);
  const weekday = WEEKDAYS[now.getDay()];
  return [
    `今天是 ${today}（星期${weekday}）。用户会用一句中文自然语言描述一个学习任务。`,
    '请抽取为 JSON，只输出 JSON，不要输出任何其他文字：',
    '{',
    '  "title": string,                 // 必填，任务的简短标题',
    '  "startDate"?: "YYYY-MM-DD",      // 相对日期（今天/明天/下周三…）换算为绝对日期；无则省略',
    '  "dueDate"?: "YYYY-MM-DD",        // 截止时间换算为日期；无则省略',
    '  "endDate"?: "YYYY-MM-DD",        // time-block 必填：时段的结束日期（同日时段则与 startDate 相同）',
    '  "form"?: "deadline" | "time-block" | "long-term",',
    '      // 推断：有明确截止→deadline；固定时段做→time-block；长期持续→long-term；默认 deadline',
    '  "typeName"?: string,             // 任务类型名称，如 课程作业/自习/考试复习；不确定则省略',
    '  "planMinutes"?: number,          // 预计花费分钟数；用户没提则省略',
    '  "confidence": number             // 0~1，你对本次抽取的把握',
    '}',
  ].join('\n');
}

/** 自然语言 → AiTaskDraft（校验失败抛 AiError BAD_RESPONSE） */
export async function nlToTaskDraft(input: string): Promise<AiTaskDraft> {
  const text = input.trim();
  if (!text) throw new AiError('BAD_RESPONSE', '请输入任务描述');

  const { content } = await chatCompletion(
    [
      { role: 'system', content: buildSystemPrompt() },
      { role: 'user', content: text },
    ],
    { json: true },
  );

  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new AiError('BAD_RESPONSE', 'AI 返回的不是合法 JSON，请重试');
  }
  const parsed = draftSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AiError('BAD_RESPONSE', 'AI 返回字段不完整，请重试或换个说法');
  }
  return { ...parsed.data, rawJson: content };
}

/** 草稿 → createTask 入参（TaskInput；缺失字段按契约默认值补齐） */
export function draftToTaskInput(draft: AiTaskDraft): TaskInput {
  return {
    title: draft.title,
    form: draft.form ?? 'deadline',
    startDate: draft.startDate,
    dueDate: draft.dueDate,
    endDate: draft.endDate,
    planMinutes: draft.planMinutes,
    durationSource: 'ai' as const,
    typeId: 'default', // hhy 类型库就位后按 typeName 匹配；契约冻结前用占位
    weight: 1,
    skillTags: [],
    crossSemester: false,
    priority: 'medium' as const,
    subtasks: [],
    tags: draft.typeName ? [draft.typeName] : [],
  };
}
