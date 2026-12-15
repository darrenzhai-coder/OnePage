// B1 快速录入 · 输入解析内核（纯函数，不依赖 React / Tauri）
//
// 目标：一行自然语言 → 标题 + 日期（可选）+ 时间（可选）。
// 设计约束：
//   1. 必须能在 Vitest 里直接测，所以 now 可注入，不读全局时钟；
//   2. 解析失败不抛异常，title 为空由 UI 拦（用户看得懂「还没写标题」）；
//   3. 只做「够用」的规则，不用 AI——离线可用是硬要求（jcy.md 第 7 节断网自测）。

import type { ISODate, Priority, TaskForm, TaskInput } from '@contracts/types';

/** 任务类型兜底：TaskInput 的 typeId 是必填，但快速录入允许不选类型（契约缺口，见 DEV_NOTES）。 */
export const DEFAULT_TYPE_ID = 'type-other';

export interface QuickCaptureDraft {
  /** 剥掉日期/时间词后的标题；空字符串表示用户只输入了日期，UI 要拦 */
  title: string;
  dueDate?: ISODate;
  dueTime?: string;
  form: TaskForm;
  priority?: Priority;
  /** 命中的解析信号，给 UI 做「识别到：明天 15:00」这种提示 */
  signals: string[];
}

const CN_NUM: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

const WEEKDAY_CN: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7,
  '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
};

const REL_DAY: Record<string, number> = {
  大后天: 3, 后天: 2, 明天: 1, 明日: 1, 今天: 0, 今日: 0, 昨天: -1, 前天: -2,
};

/** 1–31 的中文/阿拉伯数字（支持「二十三」「三十一」）。 */
export function parseCnNumber(raw: string): number | null {
  if (raw === '') return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === '十') return 10;
  const tens = raw.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  if (tens) {
    const t = tens[1] === undefined ? 1 : CN_NUM[tens[1]];
    const o = tens[2] === undefined ? 0 : CN_NUM[tens[2]];
    return t * 10 + o;
  }
  return CN_NUM[raw] ?? null;
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

export function toISODate(d: Date): ISODate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** ISO 周几：周一=1 … 周日=7（JS 的 getDay 里周日是 0，这里必须转）。 */
export function isoWeekday(d: Date): number {
  const w = d.getDay();
  return w === 0 ? 7 : w;
}

function mondayOf(d: Date): Date {
  return addDays(startOfDay(d), 1 - isoWeekday(d));
}

/** 「周五」不带前缀时取最近的周五（含今天）；已过则顺延到下周。 */
function nearestWeekday(now: Date, weekday: number): Date {
  const monday = mondayOf(now);
  const candidate = addDays(monday, weekday - 1);
  return candidate < startOfDay(now) ? addDays(candidate, 7) : candidate;
}

/** 把 [index, index+length) 这一段连同紧跟的「前 / 之前 / 以前」一起删掉，「周五前交报告」才不会留个「前」。 */
function cutToken(src: string, index: number, length: number): string {
  let end = index + length;
  const tail = src.slice(end).match(/^(之前|以前|前)/);
  if (tail) end += tail[0].length;
  return (src.slice(0, index) + ' ' + src.slice(end)).replace(/\s+/g, ' ').trim();
}

interface ClockHit {
  time: string;
  index: number;
  length: number;
}

/** 时钟：优先匹配 `15:30`，其次 `下午三点半`。 */
function parseClock(src: string): ClockHit | null {
  const colon = src.match(/(?<!\d)(\d{1,2})[:：](\d{2})(?!\d)/);
  if (colon?.index !== undefined) {
    const h = Number(colon[1]);
    const min = Number(colon[2]);
    if (h <= 23 && min <= 59) {
      return { time: `${pad2(h)}:${pad2(min)}`, index: colon.index, length: colon[0].length };
    }
  }

  // (?<![小个多几]) 防「复习2小时」「3分钟」被当成时间
  const cn = src.match(
    /(上午|下午|中午|晚上|早上|早晨|凌晨|傍晚)?\s*(?<![小个多几])(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[点时](半|\d{1,2}分?)?/,
  );
  if (cn?.index === undefined) return null;

  const period = cn[1] ?? '';
  const hourRaw = parseCnNumber(cn[2]);
  if (hourRaw === null) return null;

  let hour = hourRaw;
  const minuteWord = cn[3] ?? '';
  const minute = minuteWord === '半' ? 30 : minuteWord ? Number(minuteWord.replace('分', '')) || 0 : 0;

  if ((period === '下午' || period === '晚上' || period === '傍晚') && hour < 12) hour += 12;
  else if (period === '中午' && hour < 11) hour += 12;
  else if (period === '凌晨' && hour === 12) hour = 0;

  if (hour > 23 || minute > 59) return null;
  return { time: `${pad2(hour)}:${pad2(minute)}`, index: cn.index, length: cn[0].length };
}

interface DayHit {
  date: Date;
  index: number;
  length: number;
}

/** 日期：依次尝试 ISO → X月Y日 → M/D → M-D → 相对词 → 周几。 */
function parseDay(src: string, now: Date): DayHit | null {
  const iso = src.match(/(?<!\d)(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)/);
  if (iso?.index !== undefined) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    if (!Number.isNaN(d.getTime())) return { date: d, index: iso.index, length: iso[0].length };
  }

  const md = src.match(
    /(?<!\d)(\d{1,2}|[一二三四五六七八九十]{1,3})\s*月\s*(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[日号]/,
  );
  if (md?.index !== undefined) {
    const month = parseCnNumber(md[1]);
    const day = parseCnNumber(md[2]);
    if (month !== null && day !== null && month >= 1 && month <= 12) {
      return { date: resolveYear(now, month, day), index: md.index, length: md[0].length };
    }
  }

  const slash = src.match(/(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/);
  if (slash?.index !== undefined) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { date: resolveYear(now, month, day), index: slash.index, length: slash[0].length };
    }
  }

  const dash = src.match(/(?<!\d)(\d{1,2})-(\d{1,2})(?!\d)/);
  if (dash?.index !== undefined) {
    const month = Number(dash[1]);
    const day = Number(dash[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { date: resolveYear(now, month, day), index: dash.index, length: dash[0].length };
    }
  }

  const rel = src.match(/(大后天|后天|明天|明日|今天|今日|昨天|前天)/);
  if (rel?.index !== undefined) {
    return { date: addDays(startOfDay(now), REL_DAY[rel[0]]), index: rel.index, length: rel[0].length };
  }

  const week = src.match(/(下下|下|本|这|这个)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天1-7])/);
  if (week?.index !== undefined) {
    const prefix = week[1] ?? '';
    const weekday = WEEKDAY_CN[week[2]];
    if (!weekday) return null;
    let date: Date;
    if (prefix === '下') date = addDays(mondayOf(now), 7 + weekday - 1);
    else if (prefix === '下下') date = addDays(mondayOf(now), 14 + weekday - 1);
    else if (prefix === '本' || prefix === '这' || prefix === '这个') date = addDays(mondayOf(now), weekday - 1);
    else date = nearestWeekday(now, weekday);
    return { date, index: week.index, length: week[0].length };
  }

  return null;
}

/** 只写月日时补年份：算出来比今天早半年以上，说明说的是明年。 */
function resolveYear(now: Date, month: number, day: number): Date {
  const candidate = new Date(now.getFullYear(), month - 1, day);
  const halfYearAgo = addDays(startOfDay(now), -183);
  return candidate < halfYearAgo ? new Date(now.getFullYear() + 1, month - 1, day) : candidate;
}

/** 解析一行输入。 */
export function parseQuickInput(raw: string, now: Date = new Date()): QuickCaptureDraft {
  const signals: string[] = [];
  let work = raw.replace(/\s+/g, ' ').trim();

  // 寒暄前缀：「记得交作业」→「交作业」
  work = work.replace(/^(记得|别忘了|别忘|提醒我|帮我记一下|帮我记|待办[:：])\s*/, '').trim();

  // 时间先摘：它最独特，摘完不影响日期识别
  const clock = parseClock(work);
  if (clock) {
    work = cutToken(work, clock.index, clock.length);
    signals.push(`时间 ${clock.time}`);
  }

  let dueDate: ISODate | undefined;
  const day = parseDay(work, now);
  if (day) {
    dueDate = toISODate(day.date);
    work = cutToken(work, day.index, day.length);
    signals.push(`日期 ${dueDate}`);
  }

  // 截止标记：抽掉但不进标题
  if (/截止|deadline|ddl|due/i.test(raw)) signals.push('截止词');
  work = work.replace(/截止时间|截止日期|截止|deadline|ddl|due/gi, ' ');

  // 收尾清洗：句首介词与首尾标点
  work = work
    .replace(/\s+/g, ' ')
    .replace(/^(在|于|把|将)\s*/, '')
    .replace(/^[，,。.、;；:：\-—\s]+/, '')
    .replace(/[，,。.、;；:：\-—\s]+$/, '')
    .trim();

  return {
    title: work,
    dueDate,
    dueTime: clock?.time,
    form: 'deadline',
    signals,
  };
}

/**
 * 草稿 → TaskInput。
 *
 * 这是整个模块最容易被低估的一步：契约里 TaskInput 实际有 9 个必填字段
 * （title / form / typeId / priority / weight / skillTags / subtasks / tags / crossSemester），
 * 而用户只输入了一行字。所有兜底值必须集中在这一个函数里，不许散落到 UI。
 */
export function buildTaskInput(draft: QuickCaptureDraft, now: Date = new Date()): TaskInput {
  return {
    title: draft.title.trim(),
    form: draft.form,
    dueDate: draft.dueDate,
    startDate: draft.form === 'time-block' ? toISODate(now) : undefined,
    typeId: DEFAULT_TYPE_ID,
    priority: draft.priority ?? 'medium',
    weight: 1,
    skillTags: [],
    subtasks: [],
    tags: [],
    crossSemester: false,
    status: 'not-started',
    notes: draft.signals.length > 0 ? `快速录入解析：${draft.signals.join(' / ')}` : undefined,
  };
}
