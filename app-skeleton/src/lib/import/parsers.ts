// F8（v1.0）导入解析：课程表 CSV/Excel、任务 CSV、.ics 日历事件。
//
// 核心解析为纯函数、零依赖；仅 parseCourseXlsx 按需动态加载 xlsx 库。
// 返回「已规范化 + 行号错误」，由 src/app/import-service.ts 负责写学期状态 / 任务仓库。
// 表头中英文别名都接受。

import type { Direction, InvestmentAttr, Priority } from '@contracts/types';

export interface CsvTable {
  headers: string[];
  /** 数据行，含原始行号（从 2 开始，表头算第 1 行） */
  rows: Array<{ line: number; cells: string[] }>;
}

export interface ParseIssue {
  line: number;
  message: string;
}

/** RFC 4180：支持引号、双引号转义、CRLF、BOM */
export function parseCsv(text: string): CsvTable {
  const source = text.replace(/^\uFEFF/, '');
  const raw: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      raw.push(row);
      row = [];
      field = '';
    } else if (ch === '\r') {
      if (source[i + 1] !== '\n') {
        row.push(field);
        raw.push(row);
        row = [];
        field = '';
      }
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    raw.push(row);
  }

  const nonEmpty = raw.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };
  const [head, ...body] = nonEmpty;
  // 数据行号：以原始行中的空行不计数会有偏差，但错误提示的「第 N 行」以有效表格为准更易定位
  return {
    headers: head.map((h) => h.trim()),
    rows: body.map((cells, index) => ({ line: index + 2, cells: cells.map((c) => c.trim()) })),
  };
}

/** 按别名找列号；返回 -1 表示缺失 */
export function columnOf(headers: readonly string[], aliases: readonly string[]): number {
  const lower = headers.map((h) => h.toLowerCase().replace(/\s+/g, ''));
  for (const alias of aliases) {
    const key = alias.toLowerCase().replace(/\s+/g, '');
    const index = lower.indexOf(key);
    if (index >= 0) return index;
  }
  for (const alias of aliases) {
    const key = alias.toLowerCase().replace(/\s+/g, '');
    const index = lower.findIndex((h) => h.includes(key));
    if (index >= 0) return index;
  }
  return -1;
}

function cell(cells: readonly string[], index: number): string {
  return index >= 0 ? (cells[index] ?? '').trim() : '';
}

/* ------------------------------------------------------------------ */
/* 课程表 CSV                                                          */
/* ------------------------------------------------------------------ */

export interface ParsedCourse {
  name: string;
  teacher?: string;
  location?: string;
  weekday: number;
  startSection: number;
  endSection: number;
  oddEven: 'all' | 'odd' | 'even';
  credits?: number;
  color?: string;
}

const WEEKDAY_CN: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  日: 7,
  天: 7,
};

export function parseWeekday(raw: string): number | null {
  const text = raw.trim();
  if (!text) return null;
  const cn = /(?:周|星期|礼拜)?\s*([一二三四五六日天])/.exec(text);
  if (cn) return WEEKDAY_CN[cn[1]] ?? null;
  const num = /(?:周|星期|礼拜)?\s*([1-7])\b/.exec(text);
  if (num) return Number(num[1]);
  return null;
}

export function parseOddEven(raw: string): 'all' | 'odd' | 'even' {
  const t = raw.trim().toLowerCase();
  if (!t) return 'all';
  if (t.includes('单') || t === 'odd' || t === '1') return 'odd';
  if (t.includes('双') || t === 'even' || t === '2') return 'even';
  return 'all';
}

export interface CourseParseResult {
  courses: ParsedCourse[];
  issues: ParseIssue[];
}

export function parseCourseCsv(text: string): CourseParseResult {
  const { headers, rows } = parseCsv(text);
  const issues: ParseIssue[] = [];
  if (headers.length === 0) return { courses: [], issues: [{ line: 1, message: '文件为空' }] };

  const col = {
    name: columnOf(headers, ['课程名', '课程名称', '课程', 'name', 'course']),
    teacher: columnOf(headers, ['教师', '老师', 'teacher']),
    location: columnOf(headers, ['地点', '教室', 'location', 'room']),
    weekday: columnOf(headers, ['星期', '周几', '上课日', 'weekday', 'day']),
    start: columnOf(headers, ['开始节', '起始节', 'startSection', 'start']),
    end: columnOf(headers, ['结束节', '终止节', 'endSection', 'end']),
    oddEven: columnOf(headers, ['单双周', '周次', 'oddEven', 'week']),
    credits: columnOf(headers, ['学分', 'credits']),
    color: columnOf(headers, ['颜色', 'color']),
  };

  if (col.name < 0 || col.weekday < 0 || col.start < 0 || col.end < 0) {
    return {
      courses: [],
      issues: [
        {
          line: 1,
          message: '缺少必需列：课程名 / 星期 / 开始节 / 结束节（中英文表头均可）',
        },
      ],
    };
  }

  const courses: ParsedCourse[] = [];
  for (const { line, cells } of rows) {
    const name = cell(cells, col.name);
    if (!name) {
      issues.push({ line, message: '课程名为空' });
      continue;
    }
    const weekday = parseWeekday(cell(cells, col.weekday));
    if (!weekday) {
      issues.push({ line, message: `无法识别星期「${cell(cells, col.weekday)}」` });
      continue;
    }
    const startSection = Number(cell(cells, col.start));
    const endSection = Number(cell(cells, col.end));
    if (
      !Number.isInteger(startSection) ||
      !Number.isInteger(endSection) ||
      startSection < 1 ||
      endSection < startSection ||
      endSection > 12
    ) {
      issues.push({ line, message: `节次不合法（${cell(cells, col.start)}–${cell(cells, col.end)}，应在 1–12）` });
      continue;
    }
    const creditsRaw = cell(cells, col.credits);
    const credits = creditsRaw ? Number(creditsRaw) : undefined;
    courses.push({
      name,
      teacher: cell(cells, col.teacher) || undefined,
      location: cell(cells, col.location) || undefined,
      weekday,
      startSection,
      endSection,
      oddEven: parseOddEven(cell(cells, col.oddEven)),
      credits: Number.isFinite(credits) ? credits : undefined,
      color: cell(cells, col.color) || undefined,
    });
  }
  return { courses, issues };
}

/* ------------------------------------------------------------------ */
/* 任务 CSV                                                            */
/* ------------------------------------------------------------------ */

export interface ParsedTask {
  title: string;
  typeName?: string;
  form: 'deadline' | 'time-block' | 'long-term';
  dueDate?: string;
  startDate?: string;
  endDate?: string;
  planMinutes?: number;
  priority: Priority;
  tags: string[];
  notes?: string;
  direction?: Direction;
  investment?: InvestmentAttr;
  weight: number;
}

const PRIORITY_MAP: Record<string, Priority> = {
  高: 'high',
  中: 'medium',
  低: 'low',
  high: 'high',
  medium: 'medium',
  low: 'low',
  紧急: 'high',
  普通: 'medium',
};

const FORM_MAP: Record<string, 'deadline' | 'time-block' | 'long-term'> = {
  截止型: 'deadline',
  截止: 'deadline',
  deadline: 'deadline',
  时间块型: 'time-block',
  时间块: 'time-block',
  'time-block': 'time-block',
  timeblock: 'time-block',
  长期型: 'long-term',
  长期: 'long-term',
  'long-term': 'long-term',
  longterm: 'long-term',
};

const DIRECTION_MAP: Record<string, Direction> = {
  baoyan: 'baoyan',
  保研: 'baoyan',
  kaoyan: 'kaoyan',
  考研: 'kaoyan',
  employment: 'employment',
  就业: 'employment',
  abroad: 'abroad',
  出国: 'abroad',
  exploration: 'exploration',
  探索: 'exploration',
  personal: 'personal',
  个人: 'personal',
};

const INVESTMENT_MAP: Record<string, InvestmentAttr> = {
  investment: 'investment',
  投资型: 'investment',
  投资: 'investment',
  consumption: 'consumption',
  消耗型: 'consumption',
  消耗: 'consumption',
  exploration: 'exploration',
  探索型: 'exploration',
  探索: 'exploration',
};

/** 把 2026/10/20、2026年10月20日、10/20/2026 统一成 YYYY-MM-DD */
export function normalizeDate(raw: string): string | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (iso) {
    const m = iso[2].padStart(2, '0');
    const d = iso[3].padStart(2, '0');
    return `${iso[1]}-${m}-${d}`;
  }
  const cn = /^(\d{4})\s*[年/.]\s*(\d{1,2})\s*[月/.]\s*(\d{1,2})/.exec(text);
  if (cn) {
    return `${cn[1]}-${cn[2].padStart(2, '0')}-${cn[3].padStart(2, '0')}`;
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (us) {
    return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  }
  return undefined;
}

export interface TaskParseResult {
  tasks: ParsedTask[];
  issues: ParseIssue[];
}

export function parseTaskCsv(text: string): TaskParseResult {
  const { headers, rows } = parseCsv(text);
  const issues: ParseIssue[] = [];
  if (headers.length === 0) return { tasks: [], issues: [{ line: 1, message: '文件为空' }] };

  const col = {
    title: columnOf(headers, ['标题', '任务', '任务名', 'title', 'task']),
    type: columnOf(headers, ['任务类型', '类型', 'type']),
    form: columnOf(headers, ['任务形态', '形态', 'form']),
    due: columnOf(headers, ['截止日期', '截止时间', '截止', 'duedate', 'due']),
    start: columnOf(headers, ['开始日期', '开始时间', '开始', 'startdate', 'start']),
    end: columnOf(headers, ['结束日期', '结束时间', '结束', 'enddate', 'end']),
    plan: columnOf(headers, ['计划时长', '计划时长（分钟）', '时长', 'planminutes', 'plan']),
    priority: columnOf(headers, ['优先级', 'priority']),
    tags: columnOf(headers, ['标签', 'tags']),
    notes: columnOf(headers, ['备注', 'notes', 'note']),
    direction: columnOf(headers, ['方向标签', '方向', 'direction']),
    investment: columnOf(headers, ['投资属性', '投资', 'investment']),
    weight: columnOf(headers, ['投入权重', '权重', 'weight']),
  };

  if (col.title < 0) {
    return { tasks: [], issues: [{ line: 1, message: '缺少必需列：标题/title' }] };
  }

  const tasks: ParsedTask[] = [];
  for (const { line, cells } of rows) {
    const title = cell(cells, col.title);
    if (!title) {
      issues.push({ line, message: '标题为空' });
      continue;
    }
    const form = FORM_MAP[cell(cells, col.form).toLowerCase()] ?? 'deadline';
    const dueDate = normalizeDate(cell(cells, col.due));
    const startDate = normalizeDate(cell(cells, col.start));
    const endDate = normalizeDate(cell(cells, col.end));

    if (form === 'time-block' && !endDate) {
      issues.push({ line, message: '时间块型任务缺少结束日期' });
      continue;
    }
    if (form === 'deadline' && !dueDate) {
      issues.push({ line, message: '截止型任务缺少截止日期' });
      continue;
    }

    const planRaw = cell(cells, col.plan);
    const planMinutes = planRaw ? Number(planRaw) : undefined;
    if (planRaw && (!Number.isFinite(planMinutes) || (planMinutes as number) < 0)) {
      issues.push({ line, message: `计划时长不合法「${planRaw}」` });
      continue;
    }
    const weightRaw = cell(cells, col.weight);
    const weight = weightRaw ? Number(weightRaw) : 1;
    if (!Number.isFinite(weight) || weight < 0.5 || weight > 2) {
      issues.push({ line, message: `投入权重不合法「${weightRaw}」（0.5–2.0）` });
      continue;
    }

    tasks.push({
      title,
      typeName: cell(cells, col.type) || undefined,
      form,
      dueDate,
      startDate,
      endDate,
      planMinutes: Number.isFinite(planMinutes) ? planMinutes : undefined,
      priority: PRIORITY_MAP[cell(cells, col.priority).toLowerCase()] ?? PRIORITY_MAP[cell(cells, col.priority)] ?? 'medium',
      tags: cell(cells, col.tags)
        .split(/[,，;；\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      notes: cell(cells, col.notes) || undefined,
      direction: DIRECTION_MAP[cell(cells, col.direction)] ?? DIRECTION_MAP[cell(cells, col.direction).toLowerCase()],
      investment:
        INVESTMENT_MAP[cell(cells, col.investment)] ?? INVESTMENT_MAP[cell(cells, col.investment).toLowerCase()],
      weight,
    });
  }
  return { tasks, issues };
}

/* ------------------------------------------------------------------ */
/* .ics 日历事件                                                        */
/* ------------------------------------------------------------------ */

export interface ParsedIcsEvent {
  uid?: string;
  title: string;
  date: string;
  endDate?: string;
  description?: string;
  location?: string;
}

export interface IcsParseResult {
  events: ParsedIcsEvent[];
  issues: ParseIssue[];
}

function unescapeIcs(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function icsDate(value: string): string | undefined {
  const digits = value.replace(/[^0-9]/g, '');
  if (digits.length < 8) return undefined;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

/** 最小可用 ICS 解析：VEVENT 的 SUMMARY/DTSTART/DTEND/DESCRIPTION/LOCATION */
export function parseIcs(text: string): IcsParseResult {
  const unfolded = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const lines = unfolded.split('\n');
  const events: ParsedIcsEvent[] = [];
  const issues: ParseIssue[] = [];

  let current: Partial<ParsedIcsEvent> & { cancelled?: boolean } | null = null;
  let lineNo = 0;

  for (const raw of lines) {
    lineNo += 1;
    const line = raw.trim();
    if (line === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (!current) continue;
      if (current.cancelled) {
        current = null;
        continue;
      }
      const title = current.title?.trim();
      if (!title || !current.date) {
        issues.push({ line: lineNo, message: '事件缺少 SUMMARY 或 DTSTART，已跳过' });
        current = null;
        continue;
      }
      events.push({
        uid: current.uid,
        title,
        date: current.date,
        endDate: current.endDate,
        description: current.description,
        location: current.location,
      });
      current = null;
      continue;
    }
    if (!current) continue;

    const sep = line.indexOf(':');
    if (sep < 0) continue;
    const left = line.slice(0, sep);
    const value = unescapeIcs(line.slice(sep + 1));
    const name = left.split(';')[0].toUpperCase();

    switch (name) {
      case 'UID':
        current.uid = value;
        break;
      case 'SUMMARY':
        current.title = value;
        break;
      case 'DTSTART':
        current.date = icsDate(value);
        break;
      case 'DTEND':
        current.endDate = icsDate(value);
        break;
      case 'DESCRIPTION':
        current.description = value;
        break;
      case 'LOCATION':
        current.location = value;
        break;
      case 'STATUS':
        if (value.toUpperCase() === 'CANCELLED') current.cancelled = true;
        break;
      default:
        break;
    }
  }

  return { events, issues };
}

/* ------------------------------------------------------------------ */
/* 课程表 Excel (.xlsx)                                                  */
/* ------------------------------------------------------------------ */

/** 读取 .xlsx 第一个工作表并复用 CSV 解析；xlsx 库按需动态加载 */
export async function parseCourseXlsx(data: Uint8Array): Promise<CourseParseResult> {
  try {
    const XLSX = await import('xlsx');
    const workbook = XLSX.read(data, { type: 'array' });
    const first = workbook.SheetNames[0];
    if (!first) return { courses: [], issues: [{ line: 1, message: 'Excel 中没有工作表' }] };
    const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[first]);
    return parseCourseCsv(csv);
  } catch (err) {
    return {
      courses: [],
      issues: [{ line: 1, message: `Excel 解析失败：${err instanceof Error ? err.message : String(err)}` }],
    };
  }
}
