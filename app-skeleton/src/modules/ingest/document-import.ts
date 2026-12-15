// 文档导入课表：PDF / Word(.docx) / Excel(.xlsx/.xls) / CSV / TXT
//
// 设计原则：
// 1) 图片仍然走既有 OCR 链路（彩色块 + 逐格识别），文档在这里先还原成
//    「表格（行×列）」或「纯文本」，再复用课表解析与确认入库；
// 2) 解析全部本地执行：pdfjs-dist 抽文字层、JSZip 读 docx、xlsx 读表格；
// 3) 纯函数（表格识别 / PDF 行重建 / docx xml 解析）单独导出，便于单测。

import {
  parseCourseCell,
  makeDraft,
  cleanCourseName,
  isCourseNameLike,
  type CourseDraft,
} from './course-extract';
import { parseCourseCsv } from '../../lib/import/parsers';
import { hhmmFromMinutes, minutesFromHHmm, type SectionSlot } from '../semester/sections';

export type DocumentKind = 'image' | 'pdf' | 'docx' | 'xlsx' | 'csv' | 'txt' | 'unknown';

/** 按扩展名判断文档类型；未知扩展名返回 unknown（由调用方给出可读提示）。 */
export function detectDocumentKind(fileName: string): DocumentKind {
  const name = fileName.trim().toLowerCase();
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  switch (ext) {
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'bmp':
    case 'gif':
      return 'image';
    case 'pdf':
      return 'pdf';
    case 'docx':
      return 'docx';
    case 'xlsx':
    case 'xls':
      return 'xlsx';
    case 'csv':
      return 'csv';
    case 'txt':
    case 'md':
    case 'text':
      return 'txt';
    default:
      return 'unknown';
  }
}

/* ------------------------------------------------------------------ */
/* 表格课表识别（Excel / Word 表格 / PDF 重建表格共用）                */
/* ------------------------------------------------------------------ */

export interface TableParseResult {
  drafts: CourseDraft[];
  /** 表格里读到的逐节时间；不足 8 节时为空（避免覆盖用户已有的完整作息） */
  sectionTimes: SectionSlot[];
  /** 是否真的识别到了「星期表头」+ 节次轴，便于 UI 区分「不是课表」和「课表解析失败」 */
  detectedTable: boolean;
  issues: string[];
}

interface RowAxis {
  start: number;
  end: number;
  startTime?: string;
  endTime?: string;
}

const WEEKDAY_HEADER_RE = /周|星期|礼拜/i;
// 必须带「节」的严格范围：1-2节 / 第3至4节
const SECTION_RANGE_RE =
  /(?:第\s*)?(\d{1,2})\s*[-~—–至到、,，]\s*(?:第\s*)?(\d{1,2})\s*节/;
// 整格只有数字范围（1-2 / 1、2），不带「节」
const SECTION_BARE_RANGE_RE = /^\s*第?\s*(\d{1,2})\s*[-~—–至到、,，]\s*第?\s*(\d{1,2})\s*$/;
const SECTION_SINGLE_RE = /(?:第\s*)?(\d{1,2})\s*节/;
const SECTION_BARE_SINGLE_RE = /^\s*第?\s*(\d{1,2})\s*$/;
const TIME_RANGE_RE =
  /(\d{1,2})\s*[:：]\s*(\d{2})\s*[-~—–至到]\s*(\d{1,2})\s*[:：]\s*(\d{2})/;
const TIME_ANY_RE = /(\d{1,2})\s*[:：]\s*(\d{2})/g;

function hhmm(hour: string, minute: string): string {
  return `${hour.padStart(2, '0')}:${minute.padStart(2, '0')}`;
}

/** 解析一行左侧的节次/时间单元格；无节次但有时间时 start/end 返回 -1，交给顺序分配。 */
function parseSectionCell(raw: string): RowAxis | null {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const timeRange = TIME_RANGE_RE.exec(text);
  // 先看「N-M节」，再看单节，最后才接受整格纯数字范围/纯数字（避免把 08:00-09:35、1-16周 当成节次）
  const range =
    SECTION_RANGE_RE.exec(text) ??
    SECTION_BARE_RANGE_RE.exec(text);
  const single =
    SECTION_SINGLE_RE.exec(text) ??
    (/^[\d\s第]+$/.test(text) ? SECTION_BARE_SINGLE_RE.exec(text) : null);

  let start = -1;
  let end = -1;
  if (range) {
    start = Number(range[1]);
    end = Number(range[2]);
  } else if (single) {
    start = Number(single[1]);
    end = start;
  }

  let startTime: string | undefined;
  let endTime: string | undefined;
  if (timeRange) {
    startTime = hhmm(timeRange[1], timeRange[2]);
    endTime = hhmm(timeRange[3], timeRange[4]);
  } else {
    const times = [...text.matchAll(TIME_ANY_RE)].map((m) => hhmm(m[1], m[2]));
    if (times.length >= 2) {
      startTime = times[0];
      endTime = times[1];
    }
  }

  if (start < 1 && !startTime) return null;
  if (start >= 1 && end < start) end = start;
  return { start, end, startTime, endTime };
}

/** 一行的左侧可能分成「节次」和「时间」两列，需要把两列信息合并成一个节次轴。 */
function parseRowAxis(cells: string[], limit: number): RowAxis | null {
  let merged: RowAxis | null = null;
  for (let c = 0; c < limit; c += 1) {
    const part = parseSectionCell(cells[c] ?? '');
    if (!part) continue;
    if (!merged) {
      merged = { ...part };
      continue;
    }
    if (merged.start < 1 && part.start >= 1) {
      merged.start = part.start;
      merged.end = part.end;
    }
    if (!merged.startTime && part.startTime) {
      merged.startTime = part.startTime;
      merged.endTime = part.endTime;
    }
  }
  if (!merged) return null;
  if (merged.start >= 1 && merged.end < merged.start) merged.end = merged.start;
  return merged.start >= 1 || merged.startTime ? merged : null;
}

function weekdayFromHeader(raw: string): number | null {
  const text = raw.replace(/\s+/g, '').trim();
  if (!text || text.length > 12) return null;
  // 「周一至周五」是范围不是单列
  if (/[至到~—-]/.test(text) && WEEKDAY_HEADER_RE.test(text)) return null;
  return parseWeekdayLoose(text);
}

const WEEKDAY_MAP: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7,
  1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7,
  mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6, sun: 7,
};

function parseWeekdayLoose(raw: string): number | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;
  const cn = /(?:周|星期|礼拜)?\s*([一二三四五六日天])/.exec(text);
  if (cn) return WEEKDAY_MAP[cn[1]] ?? null;
  const num = /(?:周|星期|礼拜)?\s*([1-7])/.exec(text);
  if (num) return WEEKDAY_MAP[num[1]] ?? null;
  const en = /\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*\b/.exec(text);
  if (en) return WEEKDAY_MAP[en[1]] ?? null;
  if (/^\d$/.test(text)) return WEEKDAY_MAP[text] ?? null;
  return null;
}

/** 表头行打分：命中不同星期数越多越可信；带「周/星期」前缀加权。 */
function scoreHeaderRow(row: string[]): { score: number; columns: Array<{ index: number; weekday: number }> } {
  const seen = new Set<number>();
  const columns: Array<{ index: number; weekday: number }> = [];
  let score = 0;
  row.forEach((cell, index) => {
    const weekday = weekdayFromHeader(cell);
    if (weekday === null || seen.has(weekday)) return;
    seen.add(weekday);
    columns.push({ index, weekday });
    score += WEEKDAY_HEADER_RE.test(cell) ? 2 : 1;
  });
  return { score, columns };
}

function cleanCellText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    // 周次说明不是课程名：1-16周 / 第3-8周 / 单周 / 双周
    .replace(/第?\s*\d{1,2}\s*[-~—–至到]\s*\d{1,2}\s*周/g, '')
    .replace(/第?\s*\d{1,2}\s*周/g, '')
    .replace(/[（(]\s*(?:单|双)周\s*[)）]/g, '')
    .replace(/(?:^|\s)(?:单周|双周)(?:\s|$)/g, ' ')
    .replace(/[（(]\s*(?:理论课?|实验课?|实践课?|上机课?|讲授)\s*[)）]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function isLocationLine(line: string): boolean {
  return /教研楼|教学楼|实验中心|号楼|将军路|校区|[东西南北]区|[@＠]/.test(line);
}

const COMMON_SURNAMES =
  '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤';

function looksLikeTeacherLine(line: string): boolean {
  const text = line.replace(/\s+/g, '');
  return /^[\u4e00-\u9fa5]{2,3}$/.test(text) && COMMON_SURNAMES.includes(text[0]);
}

/** 一个单元格可能塞了多门课（周一/周三同一格），按「地点行」把文本切块。 */
function splitCellBlocks(text: string): string[][] {
  const lines = text
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length <= 1) return lines.length === 0 ? [] : [lines];

  const blocks: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    // 分号显式分隔多门课：先独立成块
    const parts = line.split(/[；;]/).map((part) => part.trim()).filter(Boolean);
    for (const part of parts) {
      if (/^(?:无|空|—|-)$/.test(part)) continue;
      current.push(part);
      if (isLocationLine(part)) {
        blocks.push(current);
        current = [];
      }
    }
  }
  if (current.length > 0) {
    // 地点之后的纯教师姓名行，归并到上一门课
    if (blocks.length > 0 && current.length <= 2 && current.every(looksLikeTeacherLine)) {
      blocks[blocks.length - 1].push(...current);
    } else {
      blocks.push(current);
    }
  }
  return blocks;
}

/** 单元格文本 → 课程草稿（复用 OCR 同款课程名清洗/地点分离）。 */
interface CellCourse {
  name: string;
  location?: string;
  teacher?: string;
  raw: string;
  startSection?: number;
  endSection?: number;
}

/**
 * 教务系统导出的 PDF 课表常把一门课写成一段「标签文本」：
 *   课程名★(1-2节)1-16周/校区:下沙/场地:下沙B号楼301/教师:安富海/教学班组成:...
 * 一个单元格里可能拼接多门课。按「课程名 + (N-M节)」切分，并从标签里取地点/教师。
 */
export function parseTaggedCourses(raw: string): CellCourse[] {
  // PDF 卡片折行是「显示换行」，不是字段分隔：直接去掉换行拼接，
  // 否则「肖\n立」「场\n地:」会被拆成断字，教师/地点全失败。
  const text = raw.replace(/[ \t]*\n[ \t]*/g, '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const startRe =
    /(?:^|[\s；;）)\d])([\u4e00-\u9fa5A-Za-zⅡⅢ][\u4e00-\u9fa5A-Za-z0-9ⅡⅢ·\- ]{1,25}?(?:\s*[★●○@])?\s*[（(]\s*\d{1,2}\s*[-~—–至到]\s*\d{1,2}\s*节)/g;
  const starts: number[] = [];
  for (const match of text.matchAll(startRe)) {
    if (match.index === undefined) continue;
    // 前瞻允许前导字符（数字/分号/括号）参与匹配；真正课程名从捕获组开始，
    // 直接 slice(match.index) 会把前导「2」带进课程名（如「2思想道德与法治」）。
    const offset = match[0].length - match[1].length;
    starts.push(match.index + Math.max(0, offset));
  }
  starts.sort((a, b) => a - b);
  if (starts.length === 0) return [];

  const out: CellCourse[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const chunk = text.slice(starts[i], starts[i + 1] ?? text.length).trim();
    const section = /[（(]\s*(\d{1,2})\s*[-~—–至到]\s*(\d{1,2})\s*节/.exec(chunk);
    if (!section) continue;
    const nameMatch =
      /^([\u4e00-\u9fa5A-Za-z][\u4e00-\u9fa5A-Za-z0-9ⅡⅢ·\- ]{1,25}?)(?:\s*[★●○@])?\s*[（(]\s*\d{1,2}\s*[-~—–至到]\s*\d{1,2}\s*节/.exec(chunk);
    if (!nameMatch) continue;
    const rawName = cleanCourseName(nameMatch[1]);
    // 分组标签「下午6软笔书写」「晚上10数学史」会把上午/下午/晚上+时间数字吞进名称
    const name = rawName.replace(/^(?:上午|下午|晚上|中午)\s*\d*\s*/, '').trim();
    if (!isCourseNameLike(name)) continue;
    const location = /场地[:：]\s*([^/；;\n]+)/.exec(chunk)?.[1]?.trim();
    const teacher = /教师[:：]\s*([^/；;\n]+)/.exec(chunk)?.[1]?.trim();
    out.push({
      name,
      location: location || undefined,
      teacher: teacher || undefined,
      raw: chunk,
      startSection: Number(section[1]),
      endSection: Number(section[2]),
    });
  }
  return out;
}

function cellToDrafts(raw: string): CellCourse[] {
  const text = cleanCellText(raw);
  if (!text) return [];
  // 标签化课程描述优先（PDF 教务课表），普通「课程名/教师/地点」仍走 parseCourseCell
  const tagged = parseTaggedCourses(text);
  if (tagged.length > 0) return tagged;

  const out: CellCourse[] = [];
  for (const block of splitCellBlocks(text)) {
    const parsed = parseCourseCell(block.join('\n'));
    if (!parsed.name || parsed.name.length < 2) continue;
    if (!isCourseNameLike(parsed.name)) continue;
    out.push({ name: parsed.name, location: parsed.location || undefined, teacher: parsed.teacher, raw: block.join('\n') });
  }
  if (out.length === 0) {
    // 兜底：整格按纯课程名处理（没有地点行时 parseCourseCell 通常已覆盖）
    const parsed = parseCourseCell(text);
    if (parsed.name && parsed.name.length >= 2 && isCourseNameLike(parsed.name)) {
      out.push({ name: parsed.name, location: parsed.location || undefined, teacher: parsed.teacher, raw: text });
    }
  }
  return out;
}

/**
 * PDF 卡片式课表（教务系统导出）专用解析：
 * 不先重建表格，而是按「星期表头」的 x 中心把文本项归到星期列，
 * 同一列按 y 拼成完整卡片文本，再由 parseTaggedCourses 按「课程名 + (N-M节)」切分。
 * 这样能正确处理单元格内折行、跨多节、同一格多门课。
 */
export function parsePdfCourseCards(items: PdfTextItem[]): CourseDraft[] {
  const weekdayHeaders: Array<{ weekday: number; center: number }> = [];
  for (const item of items) {
    const match = /^(?:星期|周|礼拜)([一二三四五六日天])$/.exec(item.text.trim());
    if (!match) continue;
    const weekday = WEEKDAY_MAP[match[1]];
    if (!weekday) continue;
    weekdayHeaders.push({ weekday, center: item.x + item.width / 2 });
  }
  if (weekdayHeaders.length < 3) return [];

  const groups = new Map<number, PdfTextItem[]>();
  // 页眉/表头/节次轴不属于任何课程卡片；不排除会把「星期一」「汪辰昕课表」拼进课程名
  const chromeRe =
    /^(?:时间段|节次|上午|下午|晚[上下]?|(?:星期|周|礼拜)[一二三四五六日天]|\d{1,2})$/;
  for (const item of items) {
    const value = item.text.trim();
    if (!value || chromeRe.test(value) || /课表|学号|学期|其他课程/.test(value)) continue;
    const center = item.x + item.width / 2;
    let bestWeekday = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const header of weekdayHeaders) {
      const distance = Math.abs(header.center - center);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestWeekday = header.weekday;
      }
    }
    // 表头、节次轴、页眉离最近的星期列太远，直接忽略
    if (!bestWeekday || bestDistance > 60) continue;
    const group = groups.get(bestWeekday);
    if (group) group.push(item);
    else groups.set(bestWeekday, [item]);
  }

  const drafts: CourseDraft[] = [];
  for (const [weekday, group] of groups) {
    group.sort((a, b) => a.y - b.y || a.x - b.x);
    let text = '';
    let prevY: number | null = null;
    for (const item of group) {
      // 卡片之间 y 间距明显大于卡片内行距（12pt）；插入分号，避免上一门课的字段值
      // （如「教学班组成:无」的「无」）黏到下一门课程名上。
      if (prevY !== null && item.y - prevY > 20) text += '；';
      text += item.text;
      prevY = item.y;
    }
    for (const course of parseTaggedCourses(text)) {
      const start = course.startSection ?? 1;
      const end = course.endSection ?? start;
      drafts.push(timetableDraft(course, weekday, start, end));
    }
  }
  return drafts;
}

/** 根据块内起止时间推算逐节时间；无法连续覆盖 1..max 时返回空数组。 */
function buildSectionTimes(axes: RowAxis[]): SectionSlot[] {
  const timed = axes
    .filter((axis) => axis.start >= 1 && axis.end >= axis.start && axis.startTime && axis.endTime)
    .sort((a, b) => a.start - b.start);
  if (timed.length === 0) return [];

  const maxSection = Math.max(...timed.map((axis) => axis.end));
  if (maxSection < 8) return [];

  const bySection = new Map<number, SectionSlot>();
  for (const axis of timed) {
    const startMin = minutesFromHHmm(axis.startTime!);
    const endMin = minutesFromHHmm(axis.endTime!);
    if (startMin === null || endMin === null || endMin <= startMin) continue;
    const count = axis.end - axis.start + 1;
    const total = endMin - startMin;
    // 默认课间 10 分钟；一行 1-2 节 08:00-09:35 时反推出 43 分钟/节 + 9 分钟课间
    const breakMinutes = count > 1 ? 10 : 0;
    const lessonMinutes =
      count > 1
        ? Math.max(20, Math.round((total - breakMinutes * (count - 1)) / count))
        : total;
    for (let k = 0; k < count; k += 1) {
      const section = axis.start + k;
      const start = startMin + k * (lessonMinutes + breakMinutes);
      const end = k === count - 1 ? endMin : start + lessonMinutes;
      if (end <= start) continue;
      bySection.set(section, {
        section,
        start: hhmmFromMinutes(start),
        end: hhmmFromMinutes(end),
      });
    }
  }

  const slots: SectionSlot[] = [];
  for (let section = 1; section <= maxSection; section += 1) {
    const slot = bySection.get(section);
    if (!slot) {
      // 缺一节就放弃回填，避免把不完整作息写进设置
      return [];
    }
    slots.push(slot);
  }
  return slots;
}

/**
 * 课表网格识别（Excel / Word 表格 / PDF 重建表格）。
 *
 * 识别方式：
 * - 找「星期表头行」（至少 3 个不同星期）；
 * - 用表头左侧列解析节次/时间（第 1-2 节、08:00-09:35）；
 * - 逐列取课程格；合并单元格（下方空行且节次连续）自动扩展到多节；
 * - 同一格多门课按地点行切块。
 */
export function parseTimetableRows(inputRows: string[][]): TableParseResult {
  const issues: string[] = [];
  const rows = inputRows.map((row) => row.map((cell) => String(cell ?? '')));
  if (rows.length === 0) {
    return { drafts: [], sectionTimes: [], detectedTable: false, issues: ['表格为空'] };
  }

  // 1) 找表头行
  let headerIndex = -1;
  let headerScore = 0;
  let headerColumns: Array<{ index: number; weekday: number }> = [];
  rows.forEach((row, index) => {
    const scored = scoreHeaderRow(row);
    if (scored.score >= 3 && scored.score > headerScore) {
      headerScore = scored.score;
      headerIndex = index;
      headerColumns = scored.columns;
    }
  });
  if (headerIndex < 0 || headerColumns.length < 3) {
    return { drafts: [], sectionTimes: [], detectedTable: false, issues: ['未找到星期表头（周一…周日）'] };
  }

  const weekdayColumns = [...headerColumns].sort((a, b) => a.index - b.index);
  const firstWeekdayCol = weekdayColumns[0].index;
  const axes: RowAxis[] = [];
  const drafts: CourseDraft[] = [];
  const seen = new Set<string>();
  type ActiveCourse = { text: string; weekday: number; start: number; end: number };
  const active = new Map<number, ActiveCourse>();

  // PDF 重建表格会把「一个课程格里的多行（课程名/教师/地点）」拆成独立行，
  // 这些续行没有节次轴；按「列」记住当前卡片的起始行，把续行追加到那张卡片上。
  // 不能按「上一个有节次的行」：卡片续行常落在下一个节次行之后（实测 PDF 就是如此）。
  const lastCourseRow = new Map<number, number>();
  for (let r = headerIndex + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (row.every((cell) => cell.trim() === '')) continue;
    const hasAxis = parseRowAxis(row, firstWeekdayCol) !== null;
    for (const { index: col } of weekdayColumns) {
      const text = (row[col] ?? '').trim();
      if (!text) continue;
      if (hasAxis) {
        lastCourseRow.set(col, r);
        continue;
      }
      const targetRow = lastCourseRow.get(col);
      if (targetRow === undefined || targetRow === r) continue;
      const target = rows[targetRow];
      target[col] = target[col]?.trim() ? `${target[col]}\n${text}` : text;
      row[col] = '';
    }
  }

  let cursor = 1;

  const flushCourse = (course: ActiveCourse) => {
    const key = `${course.text}|${course.weekday}|${course.start}|${course.end}`;
    if (seen.has(key)) return;
    seen.add(key);
    for (const item of cellToDrafts(course.text)) {
      drafts.push(timetableDraft(item, course.weekday, course.start, course.end));
    }
  };

  for (let r = headerIndex + 1; r < rows.length; r += 1) {
    const row = rows[r];
    if (row.every((cell) => cell.trim() === '')) continue;

    // 2) 左侧节次列：取第一个能解析的单元格
    const axis = parseRowAxis(row, firstWeekdayCol);
    if (!axis) {
      // 没有节次列时，整行可能只是标题/日期/备注
      continue;
    }

    // 3) 只有时间、没有节次号：按顺序分配节次
    if (axis.start < 1) {
      const startMin = axis.startTime ? minutesFromHHmm(axis.startTime) : null;
      const endMin = axis.endTime ? minutesFromHHmm(axis.endTime) : null;
      const duration = startMin !== null && endMin !== null ? endMin - startMin : 50;
      const count = duration <= 60 ? 1 : duration <= 115 ? 2 : duration <= 170 ? 3 : Math.max(1, Math.round(duration / 50));
      axis.start = cursor;
      axis.end = cursor + count - 1;
      cursor = axis.end + 1;
    }
    if (axis.start > 20 || axis.end > 20) {
      issues.push(`第 ${r + 1} 行节次超范围：${axis.start}-${axis.end}`);
      continue;
    }
    axes.push(axis);

    // 4) 逐星期列取课程格
    for (const { index: col, weekday } of weekdayColumns) {
      const text = cleanCellText(row[col] ?? '');
      const previous = active.get(weekday);

      // 空单元格不猜测延伸（否则上一门课会被「无课」的空行错误拉长）；
      // Excel/Word 的合并单元格在解析阶段已展开成每行有值。
      if (!text) continue;

      // 同名课程且节次连续 → 同一门课的合并格/连排，扩展到当前节
      if (previous && previous.text === text && axis.start <= previous.end + 1) {
        previous.end = Math.max(previous.end, axis.end);
        continue;
      }

      if (previous) flushCourse(previous);
      active.set(weekday, { text, weekday, start: axis.start, end: axis.end });
    }
  }
  for (const course of active.values()) flushCourse(course);

  const sectionTimes = buildSectionTimes(axes);
  if (drafts.length === 0) {
    issues.push('识别到星期表头与节次轴，但课程格没有解析出课程名');
  }
  return { drafts, sectionTimes, detectedTable: true, issues };
}

function timetableDraft(
  item: CellCourse,
  weekday: number,
  startSection: number,
  endSection: number,
): CourseDraft {
  const draft = makeDraft(item.name, item.location ?? '', item.raw);
  draft.weekday = weekday;
  // 课程文本自带「(N-M节)」时以它为准（PDF 卡片跨 3-5 节等情况）
  const start = item.startSection && item.startSection >= 1 ? item.startSection : startSection;
  const end = item.endSection && item.endSection >= start ? item.endSection : Math.max(start, endSection);
  draft.startSection = start;
  draft.endSection = end;
  draft.teacher = item.teacher;
  return draft;
}

/* ------------------------------------------------------------------ */
/* 标准列（课程名/星期/开始节/结束节）表格回退                         */
/* ------------------------------------------------------------------ */

function csvCell(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/** 有些用户导出的是「一行一门课」的标准列 CSV，先尝试既有解析器。 */
export function parseColumnarCourses(rows: string[][]): CourseDraft[] {
  if (rows.length < 2) return [];
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n');
  const parsed = parseCourseCsv(csv);
  return parsed.courses.map((course) => {
    const draft = makeDraft(course.name, course.location ?? '', `${course.name} ${course.location ?? ''}`);
    draft.teacher = course.teacher;
    draft.weekday = course.weekday;
    draft.startSection = course.startSection;
    draft.endSection = course.endSection;
    draft.oddEven = course.oddEven;
    return draft;
  });
}

/* ------------------------------------------------------------------ */
/* 纯文本课表特征                                                      */
/* ------------------------------------------------------------------ */

/** 文本看起来像课表（有 3 个以上星期词，或 2 处以上「1-2 节」）。 */
export function looksLikeTimetableText(text: string): boolean {
  const weekdayHits = ['周一', '星期二', '周三', '星期四', '周五', '周六', '周日', '星期一', '星期三', '星期五', '星期六', '星期日'].filter(
    (key) => text.includes(key),
  ).length;
  // 上面的数组漏了「周一」重复项，这里直接用正则统计不同星期词
  const distinct = new Set(
    (text.match(/(?:周|星期|礼拜)[一二三四五六日天]/g) ?? []).map((word) => word.replace(/^星期|^礼拜/, '周')),
  );
  const sectionHits = (text.match(/第?\s*\d{1,2}\s*[-~—–至到]\s*\d{1,2}\s*节/g) ?? []).length;
  return (weekdayHits >= 3 || distinct.size >= 3) && sectionHits >= 1
    ? true
    : distinct.size >= 3 || sectionHits >= 2;
}

/**
 * 纯文本课表规范化：把「周一 / 1-2节 / 时间范围 / 楼名」拆成独立行，
 * 便于既有 extractCourses 用「地点锚点」取课程名，避免把星期/节次拼进课程名。
 */
export function normalizeTimetableText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/((?:周|星期|礼拜)[一二三四五六日天])/g, '\n$1')
    .replace(/(第?\s*\d{1,2}\s*[-~—–至到]\s*\d{1,2}\s*节)/g, '\n$1\n')
    .replace(/(\d{1,2}\s*[:：]\s*\d{2}\s*[-~—–至到]\s*\d{1,2}\s*[:：]\s*\d{2})/g, '\n$1\n')
    .replace(/(第?\s*\d+\s*(?:教研楼|教学楼))/g, '\n$1')
    .replace(/((?:大学物理)?实验中心|将军路|校区)/g, '\n$1')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** 文档字节解码：优先 UTF-8；出现大量替换字符时回退 GB18030（中文 Windows 导出的 CSV/TXT）。 */
export function decodeDocumentText(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data);
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.slice(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.slice(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.slice(2));
  }
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const bad = (utf8.match(/\uFFFD/g) ?? []).length;
  if (bad > 0 && bad / Math.max(1, utf8.length) > 0.005) {
    try {
      return new TextDecoder('gb18030').decode(bytes);
    } catch {
      /* 当前 WebView 不支持 gb18030 时保留 UTF-8 结果 */
    }
  }
  return utf8;
}

/* ------------------------------------------------------------------ */
/* Word .docx                                                          */
/* ------------------------------------------------------------------ */

export interface DocumentContent {
  text: string;
  tables: string[][][];
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** 从 docx 的 word/document.xml 提取所有表格与正文（纯字符串解析，可单测）。 */
export function parseWordDocumentXml(xml: string): DocumentContent {
  const tables: string[][][] = [];
  const tableRe = /<w:tbl(?:\s[^>]*)?>([\s\S]*?)<\/w:tbl>/g;
  let tableMatch: RegExpExecArray | null;

  const cellText = (cellXml: string): string => {
    const lines: string[] = [];
    const paragraphRe = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
    let paragraph: RegExpExecArray | null;
    while ((paragraph = paragraphRe.exec(cellXml)) !== null) {
      const runs = [...paragraph[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) =>
        decodeXmlEntities(m[1]),
      );
      const breaks = (paragraph[1].match(/<w:(?:br|cr)\s*\/>/g) ?? []).length;
      const text = runs.join('');
      if (text || breaks > 0) lines.push(text);
    }
    if (lines.length === 0) {
      const runs = [...cellXml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) =>
        decodeXmlEntities(m[1]),
      );
      return runs.join('');
    }
    return lines.join('\n');
  };

  while ((tableMatch = tableRe.exec(xml)) !== null) {
    const tableXml = tableMatch[1];
    const rows: string[][] = [];
    const rowRe = /<w:tr(?:\s[^>]*)?>([\s\S]*?)<\/w:tr>/g;
    let rowMatch: RegExpExecArray | null;
    let previousCells: string[] = [];
    while ((rowMatch = rowRe.exec(tableXml)) !== null) {
      const cells: string[] = [];
      const cellRe = /<w:tc(?:\s[^>]*)?>([\s\S]*?)<\/w:tc>/g;
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
        const cellXml = cellMatch[1];
        const text = cellText(cellXml);
        // 纵向合并单元格：后续行只有 <w:vMerge/>（无 restart），沿用上一行同列文本
        const vMerge = /<w:vMerge[^>]*\/?>/.exec(cellXml);
        const isContinue = vMerge !== null && !/w:val="restart"/.test(vMerge[0]);
        cells.push(text || (isContinue ? previousCells[cells.length] ?? '' : ''));
      }
      rows.push(cells);
      previousCells = cells;
    }
    if (rows.length > 0) tables.push(rows);
  }

  // 正文段落（表格之外的内容也拼接，供纯文本课表解析使用）
  const withoutTables = xml.replace(tableRe, '\n');
  const paragraphs: string[] = [];
  const paragraphRe = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  let paragraph: RegExpExecArray | null;
  while ((paragraph = paragraphRe.exec(withoutTables)) !== null) {
    const text = [...paragraph[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
      .map((m) => decodeXmlEntities(m[1]))
      .join('');
    if (text.trim()) paragraphs.push(text);
  }

  return { text: paragraphs.join('\n'), tables };
}

/** 读 .docx（zip + word/document.xml）。 */
export async function extractDocx(data: ArrayBuffer): Promise<DocumentContent> {
  const JSZip = (await import('jszip')).default;
  let zip: Awaited<ReturnType<typeof JSZip.loadAsync>>;
  try {
    zip = await JSZip.loadAsync(data);
  } catch {
    throw new Error('DOCX_OPEN_FAILED：文件不是有效的 Word(.docx) 压缩包');
  }
  const entry = zip.file('word/document.xml');
  if (!entry) throw new Error('DOCX_NOT_WORD：压缩包里没有 word/document.xml（老 .doc 请另存为 .docx）');
  const xml = await entry.async('string');
  const content = parseWordDocumentXml(xml);
  if (!content.text.trim() && content.tables.length === 0) {
    throw new Error('DOCX_EMPTY：没有读到正文或表格');
  }
  return content;
}

/* ------------------------------------------------------------------ */
/* Excel / CSV                                                         */
/* ------------------------------------------------------------------ */

export async function extractXlsx(data: ArrayBuffer): Promise<DocumentContent> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(new Uint8Array(data), { type: 'array' });
  const tables: string[][][] = [];
  const texts: string[] = [];
  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json<string[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: true,
    });
    const normalized = rows.map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '')) : []));
    // 展开合并单元格：xlsx 只在左上角保留值，课表里「1-4 节」常是合并格，
    // 不展开会只剩首行，导致课程节次被截短。
    for (const merge of sheet['!merges'] ?? []) {
      const source = normalized[merge.s.r]?.[merge.s.c] ?? '';
      if (!source) continue;
      for (let r = merge.s.r; r <= merge.e.r; r += 1) {
        if (!normalized[r]) normalized[r] = [];
        for (let c = merge.s.c; c <= merge.e.c; c += 1) {
          if (!normalized[r][c]) normalized[r][c] = source;
        }
      }
    }
    if (normalized.length === 0) continue;
    tables.push(normalized);
    texts.push(normalized.map((row) => row.filter(Boolean).join('\t')).join('\n'));
  }
  if (tables.length === 0) throw new Error('XLSX_EMPTY：Excel 里没有工作表内容');
  return { text: texts.join('\n\n'), tables };
}

/** CSV 网格：CSV 第一行也可能是星期表头，所以保留全部行（不能用 parseCsv 的表头语义）。 */
export function extractCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');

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
    } else if (ch === ',' || ch === '\t') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\r') {
      if (source[i + 1] !== '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      }
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ''));
}

/* ------------------------------------------------------------------ */
/* PDF                                                                 */
/* ------------------------------------------------------------------ */

export interface PdfTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfPageContent {
  index: number;
  width: number;
  height: number;
  items: PdfTextItem[];
  text: string;
}

export interface PdfTextResult {
  pages: PdfPageContent[];
  charCount: number;
}

type PdfJsModule = typeof import('pdfjs-dist');

let pdfjsPromise: Promise<PdfJsModule> | null = null;

async function getPdfjs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const pdfjs = await import('pdfjs-dist');
      // Vite 把 worker 作为静态资源打包，运行时不联网
      const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    })();
  }
  return pdfjsPromise;
}

/** 运行时资源 URL：Vite dev 与 Tauri 生产都从站点根提供 public/pdfjs 资源。 */
function pdfAssetUrl(path: string): string {
  if (typeof window === 'undefined') return path;
  return new URL(path, window.location.href).href;
}

/**
 * pdfjs 会把底层 ArrayBuffer transfer 给 worker，原 buffer 会变成 detached；
 * 每次解析都传独立副本，避免「先抽文字层、再渲染扫描页」时第二次构造失败。
 */
function pdfDocumentParams(data: ArrayBuffer): {
  data: Uint8Array;
  isEvalSupported: boolean;
  useSystemFonts: boolean;
  cMapUrl: string;
  cMapPacked: boolean;
  standardFontDataUrl: string;
} {
  return {
    data: new Uint8Array(data.slice(0)),
    isEvalSupported: false,
    useSystemFonts: true,
    // 中文 CID 字体（UniGB-UCS2-H 等）必须有 CMap 才能抽出文字；
    // 缺失时 pdfjs 的 translateFont 会失败、text items 为空，被误判成扫描件。
    cMapUrl: pdfAssetUrl('/pdfjs/cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: pdfAssetUrl('/pdfjs/standard_fonts/'),
  };
}

function itemsToText(items: PdfTextItem[]): string {
  if (items.length === 0) return '';
  const rows: PdfTextItem[][] = [];
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const item of sorted) {
    const line = rows.find((row) => {
      const avgY = row.reduce((sum, it) => sum + it.y, 0) / row.length;
      return Math.abs(avgY - item.y) <= Math.max(3, item.height * 0.5);
    });
    if (line) line.push(item);
    else rows.push([item]);
  }
  rows.sort((a, b) => a[0].y - b[0].y);
  return rows
    .map((line) => line.sort((a, b) => a.x - b.x).map((it) => it.text).join(''))
    .join('\n');
}

/** 读取 PDF 文字层（每页 text items 带坐标）。扫描件没有文字层时 items 为空。 */
export async function extractPdfText(data: ArrayBuffer): Promise<PdfTextResult> {
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({
    ...pdfDocumentParams(data),
  }).promise;
  const pages: PdfPageContent[] = [];
  let charCount = 0;
  try {
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items: PdfTextItem[] = [];
      for (const raw of content.items) {
        if (!('str' in raw)) continue;
        const text = raw.str.trim();
        if (!text) continue;
        const tx = pdfjs.Util.transform(viewport.transform, raw.transform);
        const height = Math.abs(raw.height) || Math.hypot(tx[2], tx[3]) || 10;
        items.push({
          text: raw.str,
          x: tx[4],
          y: tx[5],
          width: raw.width || text.length * height * 0.6,
          height,
        });
      }
      const text = itemsToText(items);
      charCount += text.replace(/\s/g, '').length;
      pages.push({ index: i, width: viewport.width, height: viewport.height, items, text });
    }
  } finally {
    await doc.destroy();
  }
  return { pages, charCount };
}

/** 把 PDF 页面渲染成 JPEG 字节，供扫描件走既有 OCR 链路。 */
export async function renderPdfPagesToJpeg(
  data: ArrayBuffer,
  scale = 2,
): Promise<Array<{ bytes: Uint8Array; width: number; height: number }>> {
  if (typeof document === 'undefined') {
    throw new Error('PDF_RENDER_UNAVAILABLE：当前环境没有 canvas，无法渲染扫描版 PDF');
  }
  const pdfjs = await getPdfjs();
  const doc = await pdfjs.getDocument({
    ...pdfDocumentParams(data),
  }).promise;
  const pages: Array<{ bytes: Uint8Array; width: number; height: number }> = [];
  try {
    for (let i = 1; i <= doc.numPages; i += 1) {
      const page = await doc.getPage(i);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('PDF_RENDER_UNAVAILABLE：canvas 2d 上下文创建失败');
      await page.render({ canvasContext: context, viewport }).promise;
      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const base64 = dataUrl.split(',')[1] ?? '';
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let k = 0; k < binary.length; k += 1) bytes[k] = binary.charCodeAt(k);
      pages.push({ bytes, width: canvas.width, height: canvas.height });
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}

/**
 * 把 PDF 文字层重建为二维表格。
 *
 * 算法：按 y 聚类成行 → 行内按间距合并成格片段 → 所有片段 x 起点聚类成全局列边界
 * → 每行按列边界落位。这样不会出现「每行各自分列」导致的星期列错位。
 */
export function rebuildTableRows(items: PdfTextItem[], tolerance = 6): string[][] {
  if (items.length === 0) return [];

  // 1) 按 y 聚类成行
  const lines: Array<{ y: number; items: PdfTextItem[] }> = [];
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const item of sorted) {
    const line = lines.find((entry) => Math.abs(entry.y - item.y) <= Math.max(3, item.height * 0.5));
    if (line) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  lines.sort((a, b) => a.y - b.y);

  // 2) 行内合并成格片段（同一格的词间距很小）
  const segments: Array<{ line: number; x: number; end: number; center: number; text: string }> = [];
  lines.forEach((line, lineIndex) => {
    line.items.sort((a, b) => a.x - b.x);
    let current: { x: number; end: number; text: string } | null = null;
    for (const item of line.items) {
      const gap = current ? item.x - current.end : 0;
      const threshold = Math.max(tolerance, item.height * 0.8);
      if (current && gap <= threshold) {
        current.text += item.text;
        current.end = Math.max(current.end, item.x + item.width);
      } else {
        if (current) segments.push({ line: lineIndex, center: (current.x + current.end) / 2, ...current });
        current = { x: item.x, end: item.x + item.width, text: item.text };
      }
    }
    if (current) segments.push({ line: lineIndex, center: (current.x + current.end) / 2, ...current });
  });

  // 3) 全局列中心聚类。
  // 用「格片段中心」而不是起点：表头文字与课程卡片常因内边距缩进不同（实测差 ~20pt），
  // 起点聚类会把同一列拆成两列；中心聚类对缩进不敏感。
  const columnTolerance = Math.max(24, tolerance * 5);
  const centers = segments.map((segment) => segment.center).sort((a, b) => a - b);
  const columns: number[] = [];
  for (const center of centers) {
    if (columns.length === 0 || center - columns[columns.length - 1] > columnTolerance) {
      columns.push(center);
    }
  }

  // 4) 行 × 列落位
  const rows: string[][] = lines.map(() => columns.map(() => ''));
  for (const segment of segments) {
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    columns.forEach((column, index) => {
      const distance = Math.abs(column - segment.center);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    });
    // 离群片段（页眉、学号等）不强行塞进课表列
    if (bestDistance > columnTolerance) continue;
    rows[segment.line][best] = rows[segment.line][best]
      ? `${rows[segment.line][best]} ${segment.text}`
      : segment.text;
  }
  return rows.filter((row) => row.some((cell) => cell.trim() !== ''));
}