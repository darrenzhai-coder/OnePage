// 快速录入（F8 的精简版入口，对应任务书 A3-1 的「快速录入」创建入口）
//
// 为什么放在 A3 目录：正式 F8 在 `src/modules/quick-capture/**`（jcy 的目录），本期没有该模块，
// 而 A3-1 要求「三种入口都能写入」——所以在我的目录里先给一个不依赖外部服务、不加依赖的最小入口，
// 一行文字 + 可选日期前缀即可落库。jcy 的正式模块接入后，删除本文件与 `QuickCapture.tsx` 即可。
//
// 解析规则刻意做得很小（纯函数、可单测），不做自然语言理解：
//   1. 前缀 `2025-10-25 写报告`（完整日期）
//   2. 前缀 `10-25 写报告`（省略年份，用 today 的年份，非法日期不识别）
//   3. 前缀 `今天 / 明天 / 后天`
//   4. 其余：整行都是标题，截止日 = 今天

import type { Priority, TaskInput } from '../../../../contracts/types.ts';
import { addDays, isISODate, todayISO } from '../../lib/db/dates.ts';

export interface QuickCaptureDraft {
  title: string;
  /** 显式选择的日期（优先于文字里的前缀） */
  dueDate?: string;
  typeId: string;
  priority?: Priority;
}

const RELATIVE_PREFIX: ReadonlyArray<readonly [string, number]> = [
  ['今天', 0],
  ['明天', 1],
  ['后天', 2],
];

const pad2 = (n: string): string => n.padStart(2, '0');

/** 从一行文字里拆出「截止日 + 标题」；识别不出就用整行当标题 */
export function parseQuickCapture(raw: string, today: string = todayISO()): { title: string; dueDate?: string } {
  const text = raw.trim();
  if (!text) return { title: '' };

  // 1) 完整日期前缀
  const iso = /^(\d{4}-\d{2}-\d{2})\s+([\s\S]+)$/.exec(text);
  if (iso && isISODate(iso[1])) {
    return { title: iso[2].trim(), dueDate: iso[1] };
  }

  // 2) 省略年份的 M-D / MM-DD 前缀
  const md = /^(\d{1,2})-(\d{1,2})\s+([\s\S]+)$/.exec(text);
  if (md) {
    const candidate = `${today.slice(0, 4)}-${pad2(md[1])}-${pad2(md[2])}`;
    if (isISODate(candidate)) return { title: md[3].trim(), dueDate: candidate };
  }

  // 3) 今天 / 明天 / 后天
  for (const [word, offset] of RELATIVE_PREFIX) {
    if (!text.startsWith(word)) continue;
    const rest = text.slice(word.length).trim();
    if (rest.length === 0) continue; // 「明天」两个字本身也当标题，不猜
    return { title: rest, dueDate: addDays(today, offset) };
  }

  // 4) 纯标题
  return { title: text };
}

/** 一行文字 -> TaskInput（截止型；空标题返回空串，交给调用方拦下） */
export function quickCaptureInput(
  draft: QuickCaptureDraft,
  today: string = todayISO(),
): TaskInput {
  const parsed = parseQuickCapture(draft.title, today);
  const dueDate = draft.dueDate?.trim() || parsed.dueDate || today;
  return {
    title: parsed.title,
    form: 'deadline',
    typeId: draft.typeId,
    dueDate,
    weight: 1,
    skillTags: [],
    crossSemester: false,
    priority: draft.priority ?? 'medium',
    subtasks: [],
    tags: [],
  };
}

/** 提交前的最小检查（完整校验仍走数据层的 validateTaskInput） */
export function canSubmitQuickCapture(draft: QuickCaptureDraft): boolean {
  return draft.title.trim().length > 0;
}
