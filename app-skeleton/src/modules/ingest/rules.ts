// B2 智能摄入 · 规则抽取内核（纯函数，不依赖 React / Tauri / 网络）
//
// 为什么要自己解析而不是复用 B1：module-entry.md 第 2 条禁止模块互相 import 内部实现。
// 所以这里有一份面向「通知/公告文本」的轻量解析器，比 B1 那版多做了两件事：
//   1. 多条目切分（一张群通知里常有 5 个 DDL）；
//   2. 置信度（确认面板要把低置信度的行标黄，让人先看）。
//
// 规格依据：F17.2「v1.0 默认本地规则模板」、F17.4「确认面板逐条展示字段」。

import type { ISODate, TaskForm, TaskInput } from '@contracts/types';

/** TaskInput.typeId 必填的兜底（契约缺口，见交付/依赖矩阵与申请单.md B1）。 */
export const DEFAULT_TYPE_ID = 'type-other';

/** 低置信度阈值（面板高亮用）。 */
export const LOW_CONFIDENCE = 0.6;

/** 本地时区的 YYYY-MM-DD（绝不用 new Date(string)，会被当成 UTC）。 */
export function isoDate(d: Date): ISODate {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

function mondayOf(d: Date): Date {
  const w = d.getDay();
  return addDays(startOfDay(d), 1 - (w === 0 ? 7 : w));
}

const WEEKDAY: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7,
  '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7,
};

const CN_DIGIT: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};

/** 「二十三」「十一」「八」→ 数字；通知里中文日期很常见，不认会漏一半。 */
export function cnNumber(raw: string): number | null {
  if (/^\d+$/.test(raw)) return Number(raw);
  if (raw === '十') return 10;
  const m = raw.match(/^([一二两三四五六七八九])?十([一二三四五六七八九])?$/);
  if (m) {
    const tens = m[1] ? CN_DIGIT[m[1]] : 1;
    const ones = m[2] ? CN_DIGIT[m[2]] : 0;
    return tens * 10 + ones;
  }
  return CN_DIGIT[raw] ?? null;
}

/** 截止类关键词：命中说明这句话大概率是在给 DDL。 */
const DEADLINE_WORDS = ['截止', '之前', '以前', '最晚', '务必', '前', 'ddl', 'due', 'deadline'];

/** 作业类关键词：用来推断「这是个学业任务」，同时提高置信度。 */
const ASSIGNMENT_WORDS = [
  '作业', '实验', '报告', '论文', '复习', '预习', '考试', '测验', '小测', '期中', '期末',
  '小组', '展示', '答辩', '汇报', '阅读', '章节', '习题', '课程设计', '提交',
];

export interface IngestCandidate {
  id: string;
  /** 该条候选对应的原文片段，用于「原文与结果并排对照」（F17.2） */
  rawText: string;
  title: string;
  /** 开始时间，默认导入日（F17.4） */
  startDate: ISODate;
  dueDate?: ISODate;
  dueTime?: string;
  form: TaskForm;
  typeId: string;
  courseName?: string;
  planMinutes?: number;
  /** 0–1，低于 LOW_CONFIDENCE 的要在面板上高亮 */
  confidence: number;
  signals: string[];
  /** 面板勾选状态（默认全选，重复项默认不选） */
  selected: boolean;
  /** 去重结果，非空时面板显示「疑似重复」 */
  duplicateOf?: string;
}

export interface ExtractContext {
  /** 导入日，作为默认开始时间 */
  importDate: ISODate;
  /** 当前学期的课程名，用来识别「这门课」 */
  courses?: string[];
  /** 注入时钟，便于测试 |
   */
  now?: Date;
}

// ---------- 切分 ----------

const NUMBERED = /^\s*(?:\d{1,2}[.、)）]|[一二三四五六七八九十]{1,2}[、.]|[-*•·])\s*/;

/**
 * 把一段通知切成若干条候选。
 * 不只按行切：一行里出现多个「1. 2. 3.」也要拆开。
 */
export function splitBlocks(raw: string): string[] {
  const normalized = raw.replace(/\r\n?/g, '\n').replace(/\u3000/g, ' ');
  const out: string[] = [];

  for (const line of normalized.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;

    const parts = trimmed.split(/\s+(?=(?:\d{1,2}[.、)）]|[一二三四五六七八九十]{1,2}[、.])\s*)/);
    for (const part of parts) {
      const cleaned = part.replace(NUMBERED, '').trim();
      if (cleaned !== '') out.push(cleaned);
    }
  }
  return out;
}

// ---------- 日期与时间 ----------

interface DateHit {
  date: Date;
  index: number;
  length: number;
}

function resolveYear(now: Date, month: number, day: number): Date {
  const candidate = new Date(now.getFullYear(), month - 1, day);
  const halfYearAgo = addDays(startOfDay(now), -183);
  return candidate < halfYearAgo ? new Date(now.getFullYear() + 1, month - 1, day) : candidate;
}

export function findDate(text: string, now: Date): DateHit | null {
  const iso = text.match(/(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/);
  if (iso?.index !== undefined) {
    const d = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    if (!Number.isNaN(d.getTime())) return { date: d, index: iso.index, length: iso[0].length };
  }

  const md = text.match(
    /(?<!\d)(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*月\s*(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*[日号]/,
  );
  if (md?.index !== undefined) {
    const month = cnNumber(md[1]);
    const day = cnNumber(md[2]);
    if (month !== null && day !== null && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { date: resolveYear(now, month, day), index: md.index, length: md[0].length };
    }
  }

  const slash = text.match(/(?<!\d)(\d{1,2})\/(\d{1,2})(?!\d)/);
  if (slash?.index !== undefined) {
    const month = Number(slash[1]);
    const day = Number(slash[2]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { date: resolveYear(now, month, day), index: slash.index, length: slash[0].length };
    }
  }

  const rel = text.match(/(大后天|后天|明天|明日|明晚|今天|今日|今晚)/);
  if (rel?.index !== undefined) {
    const map: Record<string, number> = {
      大后天: 3, 后天: 2, 明天: 1, 明日: 1, 明晚: 1, 今天: 0, 今日: 0, 今晚: 0,
    };
    return { date: addDays(startOfDay(now), map[rel[0]]), index: rel.index, length: rel[0].length };
  }

  const week = text.match(/(下下|下|本|这)?\s*(?:周|星期|礼拜)\s*([一二三四五六日天1-7])/);
  if (week?.index !== undefined) {
    const prefix = week[1] ?? '';
    const wd = WEEKDAY[week[2]];
    if (!wd) return null;
    const monday = mondayOf(now);
    let d: Date;
    if (prefix === '下') d = addDays(monday, 7 + wd - 1);
    else if (prefix === '下下') d = addDays(monday, 14 + wd - 1);
    else if (prefix === '本' || prefix === '这') d = addDays(monday, wd - 1);
    else {
      d = addDays(monday, wd - 1);
      if (d < startOfDay(now)) d = addDays(d, 7);
    }
    return { date: d, index: week.index, length: week[0].length };
  }

  return null;
}

export function findTime(text: string): { time: string; index: number; length: number } | null {
  const colon = text.match(/(?<!\d)(\d{1,2})[:：](\d{2})(?!\d)/);
  if (colon?.index !== undefined) {
    const h = Number(colon[1]);
    const min = Number(colon[2]);
    if (h <= 23 && min <= 59) {
      return {
        time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`,
        index: colon.index,
        length: colon[0].length,
      };
    }
  }

  const cn = text.match(
    /(上午|下午|中午|晚上|早上|凌晨|傍晚)?\s*(?<![小个多几])(\d{1,2}|[一二两三四五六七八九十]{1,3})\s*[点时](半)?/,
  );
  if (cn?.index !== undefined) {
    const raw = cnNumber(cn[2]);
    if (raw === null) return null;
    let hour = raw;
    const minute = cn[3] === '半' ? 30 : 0;
    if ((cn[1] === '下午' || cn[1] === '晚上' || cn[1] === '傍晚') && hour < 12) hour += 12;
    else if (cn[1] === '中午' && hour < 11) hour += 12;
    else if (cn[1] === '凌晨' && hour === 12) hour = 0;
    if (hour <= 23) {
      return {
        time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        index: cn.index,
        length: cn[0].length,
      };
    }
  }
  return null;
}

// ---------- 课程与关键词 ----------

const BRACKETED = /[【《「"]([^】》」"]{2,20})[】》」"]/;

/** 从「【】《》""」或已知课程名里找出这门课。 */
export function findCourse(text: string, courses: string[] = []): string | undefined {
  const bracketed = text.match(BRACKETED);
  if (bracketed) return bracketed[1].trim();

  // 已知课程名最长优先，避免「高数」先于「高等数学」命中
  const sorted = [...courses].filter((c) => c.trim() !== '').sort((a, b) => b.length - a.length);
  for (const c of sorted) {
    if (text.includes(c)) return c;
  }

  const selfNamed = text.match(/([\u4e00-\u9fa5]{2,10})(?:课|课程)(?:的|作业|实验)/);
  if (selfNamed) return selfNamed[1];
  return undefined;
}

export function hitKeywords(text: string): string[] {
  const lower = text.toLowerCase();
  return ASSIGNMENT_WORDS.filter((w) => lower.includes(w));
}

function hasDeadlineWord(text: string): boolean {
  const lower = text.toLowerCase();
  return DEADLINE_WORDS.some((w) => lower.includes(w));
}

/** 可解释的置信度：每一档加分都有明确来源，便于面板上告诉用户「为什么低」。 */
export function computeConfidence(input: {
  hasDate: boolean;
  hasDeadlineWord: boolean;
  hasCourse: boolean;
  keywordCount: number;
  titleLength: number;
}): number {
  let score = 0.3;
  if (input.hasDate) score += 0.3;
  if (input.hasDeadlineWord) score += 0.15;
  if (input.hasCourse) score += 0.15;
  if (input.keywordCount > 0) score += 0.1;
  if (input.titleLength >= 4) score += 0.05;
  return Math.min(1, Math.round(score * 100) / 100);
}

// ---------- 单条抽取 ----------

function cleanTitle(text: string, drop: string[]): string {
  let t = text;
  for (const piece of drop) {
    if (piece) t = t.split(piece).join(' ');
  }
  return (
    t
      // 通知常带后果句：「，逾期不收」「，否则扣分」——不属于标题
      .replace(/[，,](逾期|否则|过期|不收|扣分|后果)[^，,。]*$/, '')
      .replace(/\s+/g, ' ')
      .replace(/^[，,。.、;；:：\-—\s]+/, '')
      .replace(/[，,。.、;；:：\-—\s]+$/, '')
      .trim()
  );
}

export function extractFromBlock(block: string, ctx: ExtractContext): IngestCandidate {
  const now = ctx.now ?? new Date();
  const signals: string[] = [];

  const dateHit = findDate(block, now);
  const timeHit = findTime(block);
  const course = findCourse(block, ctx.courses);
  const keywords = hitKeywords(block);
  const deadline = hasDeadlineWord(block);

  if (dateHit) signals.push(`日期 ${isoDate(dateHit.date)}`);
  if (timeHit) signals.push(`时间 ${timeHit.time}`);
  if (course) signals.push(`课程 ${course}`);
  if (deadline) signals.push('截止词');
  if (keywords.length > 0) signals.push(`关键词 ${keywords.slice(0, 3).join('/')}`);

  // 标题 = 原文去掉日期/时间/课程标签/截止词，保留动作本身
  const dropList = [
    // 有时段时先整段干掉，否则会残留「-12:00」这种半截（顺序不能调）
    block.match(/(\d{1,2})[:：](\d{2})\s*[-~—]\s*(\d{1,2})[:：](\d{2})/)?.[0] ?? '',
    dateHit ? block.slice(dateHit.index, dateHit.index + dateHit.length) : '',
    timeHit ? block.slice(timeHit.index, timeHit.index + timeHit.length) : '',
    block.match(BRACKETED)?.[0] ?? '',
    '截止', '之前', '以前', '最晚', '务必', 'DDL', 'ddl',
  ];
  // 标题为空说明这一条只有日期/课程标签，没有实际动作——留给面板提示用户补，
  // 绝不能回退成原文（否则「10月8日」会变成标题，入库时还查不出来）。
  const title = cleanTitle(block, dropList);

  const confidence = computeConfidence({
    hasDate: Boolean(dateHit),
    hasDeadlineWord: deadline,
    hasCourse: Boolean(course),
    keywordCount: keywords.length,
    titleLength: title.length,
  });

  // 形如「08:00-09:40」的时段 → 时间块型，顺手算出计划时长
  const span = block.match(/(\d{1,2})[:：](\d{2})\s*[-~—]\s*(\d{1,2})[:：](\d{2})/);
  let form: TaskForm = 'deadline';
  let planMinutes: number | undefined;
  if (span) {
    const minutes =
      Number(span[3]) * 60 + Number(span[4]) - (Number(span[1]) * 60 + Number(span[2]));
    if (minutes > 0) {
      form = 'time-block';
      planMinutes = minutes;
      signals.push(`时段 ${minutes} 分钟`);
    }
  }

  return {
    id: `cand-${Math.random().toString(36).slice(2, 10)}`,
    rawText: block,
    title: title.length > 80 ? `${title.slice(0, 80)}…` : title,
    startDate: ctx.importDate,
    dueDate: dateHit ? isoDate(dateHit.date) : undefined,
    dueTime: timeHit?.time,
    form,
    typeId: DEFAULT_TYPE_ID,
    courseName: course,
    planMinutes,
    confidence,
    signals,
    selected: true,
  };
}

/**
 * 抬头/寒暄行：真实通知里一定有「各位同学注意：」「考试通知」这种没有动作的行。
 * 只在这一行既没有日期、也没有课程时才丢掉——避免把「10月8日考试通知」误删。
 */
const BOILERPLATE = /^(各位|同学们|请注意|通知|提醒|说明|要求|课程名称|课程表|实验报告要求|考试通知)/;

/**
 * 明显不是任务的「噪声行」：纯数字/时间/符号、英文短串、表格头（第X周/学年/学期/星期）。
 * 课表截图会切出大量这种行，若不过滤就会变成一堆乱码任务标题。
 * 注意：只排除「确定无意义」的，不要求必须有任务词——否则「把这章看一下」会被误删。
 */
function isNoiseBlock(block: string): boolean {
  const text = block.trim();
  if (text === '') return true;
  // 纯数字 / 时间 / 符号 / 拉丁字母（含 08:05 (H)、iAP、ey,）
  if (/^[\d\s:：\-~—.()（）A-Za-z]+$/.test(text)) return true;
  if (/^[一二三四五六日天\d\s=+\-—–]+$/.test(text)) return true;
  if (/^第\s*\d+\s*周$/.test(text)) return true;
  if (/20\d{2}\s*[-–—]\s*20\d{2}/.test(text)) return true;
  if (/^第\s*[一二三四五六七八九十\d]+\s*学期$/.test(text)) return true;
  if (/^\d{1,2}\s*月$/.test(text)) return true;
  if (/^[+\-=—–]+$/.test(text)) return true;
  return false;
}

/** 整段原文 → 候选列表。 */
export function extractCandidates(raw: string, ctx: ExtractContext): IngestCandidate[] {
  const now = ctx.now ?? new Date();
  return splitBlocks(raw)
    .filter((block) => {
      if (isNoiseBlock(block)) return false;
      if (!BOILERPLATE.test(block)) return true;
      return Boolean(findDate(block, now)) || Boolean(findCourse(block, ctx.courses));
    })
    .map((block) => extractFromBlock(block, { ...ctx, now }));
}

/** 候选 → TaskInput（入库时用，集中处理必填字段兜底）。 */
export function candidateToTaskInput(
  candidate: IngestCandidate,
  opts: { parserVersion: string; source?: 'image' | 'text' },
): TaskInput {
  return {
    title: candidate.title.trim(),
    form: candidate.form,
    startDate: candidate.startDate,
    dueDate: candidate.dueDate,
    planMinutes: candidate.planMinutes,
    durationSource: candidate.planMinutes === undefined ? undefined : 'manual',
    typeId: candidate.typeId || DEFAULT_TYPE_ID,
    priority: 'medium',
    weight: 1,
    skillTags: [],
    subtasks: [],
    tags: [
      '摄入',
      ...(candidate.courseName ? [`课程:${candidate.courseName}`] : []),
      ...(candidate.dueTime ? [`时段 ${candidate.dueTime}`] : []),
    ],
    crossSemester: false,
    status: 'not-started',
    notes: [candidate.rawText, `置信度 ${(candidate.confidence * 100).toFixed(0)}%`]
      .filter(Boolean)
      .join('\n'),
    ingestSource: opts.source ?? 'text',
    parserVersion: opts.parserVersion,
  };
}
