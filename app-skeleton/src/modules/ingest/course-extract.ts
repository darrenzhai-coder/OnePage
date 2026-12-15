// 从 OCR 文本/词坐标中抽取「课程候选」（课表导入 B 路线）。
//
// 两条路径：
// 1) 有词坐标（真 OCR）：以「教研/实验中心」为锚点，按坐标把同一格的词聚起来，
//    再拼课程名/地点。能解决「OCR 把一行拆成多行」导致的匹配失败。
// 2) 无坐标（粘贴文本）：以「第X教研楼」为锚点，按文本切片。
//
// 纯函数，不依赖 React / Tauri，便于用真实 OCR 词坐标做单测。

import { hhmmFromMinutes } from '../semester/sections';

export interface CourseDraft {
  id: string;
  name: string;
  teacher?: string;
  location?: string;
  weekday: number | null;
  startSection: number | null;
  endSection: number | null;
  oddEven: 'all' | 'odd' | 'even';
  raw: string;
  selected: boolean;
}

export interface OcrWordLike {
  text: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

const LOCATION_RE =
  /第\s*\d+\s*教研楼\s*[南北]?\s*\d{1,4}[A-Z]?|大学物理实验中心|第\s*\d+\s*教学楼\s*\d{1,4}[A-Z]?/g;

const NAME_STOP_WORDS = [
  '第一学期', '第二学期', '学期', '第周', '星期', '教研楼', '实验中心', '上午', '下午', '晚上',
  '月', '节', '时间', '地点', '教师', '课程',
];

function squash(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function looksLikeName(candidate: string): boolean {
  const text = squash(candidate);
  if (!/[\u4e00-\u9fa5]/.test(text)) return false;
  if (text.length < 2 || text.length > 40) return false;
  if (/教研楼|实验中心|教学楼|第一学期|第二学期/.test(text)) return false;
  for (const stop of NAME_STOP_WORDS) {
    if (text === stop) return false;
  }
  if (/^[\d\s:：\-~—.]+$/.test(text)) return false;
  return true;
}

function pickName(before: string): string {
  const candidates = [...before.matchAll(/[\u4e00-\u9fa5][\u4e00-\u9fa5A-Za-z0-9()（）·\-]{1,29}/g)]
    .map((m) => squash(m[0]))
    .filter(looksLikeName);
  if (candidates.length === 0) return '';
  const last = candidates[candidates.length - 1];
  if (last.length <= 3 && candidates.length >= 2) {
    return candidates[candidates.length - 2];
  }
  return last;
}

let seq = 0;
function newId(): string {
  seq += 1;
  return `course-draft-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 6)}`;
}

export function makeDraft(name: string, location: string, raw: string): CourseDraft {
  return {
    id: newId(),
    name,
    location,
    weekday: null,
    startSection: null,
    endSection: null,
    oddEven: 'all',
    raw,
    selected: true,
  };
}

function verticalCenter(word: OcrWordLike): number {
  return word.top + word.height / 2;
}

/**
 * 按「词框垂直中心」聚成视觉行，而不是按 top 差值。
 *
 * OCR 常把同一行文字拆成高度不同的框：真实课表里「学」被识别成 51px 高、「大」只有 22px，
 * 两者 top 相差 19px。旧的「top 差 ≤8px」规则会把它们拆成两行，于是「大学物理2(H)」
 * 被拼成「学2大物理1H)」。改用垂直中心 + min(高度)/2 容差后，同一视觉行的碎框会归回一行；
 * 而更高的框（如误识成 51px 的「学」）也不会把下一行整行并进来。
 */
function groupByTop(words: OcrWordLike[], tolerance = 10): OcrWordLike[][] {
  const sorted = [...words].sort(
    (a, b) => verticalCenter(a) - verticalCenter(b) || a.left - b.left,
  );
  const lines: OcrWordLike[][] = [];
  const centers: number[] = [];
  for (const word of sorted) {
    const center = verticalCenter(word);
    let best = -1;
    let bestDiff = Infinity;
    centers.forEach((c, index) => {
      const diff = Math.abs(center - c);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = index;
      }
    });
    if (best >= 0) {
      const rep = lines[best][0];
      const allowed = Math.max(tolerance, Math.min(rep.height, word.height) / 2);
      if (bestDiff <= allowed) {
        lines[best].push(word);
        centers[best] =
          lines[best].reduce((sum, item) => sum + verticalCenter(item), 0) / lines[best].length;
        continue;
      }
    }
    lines.push([word]);
    centers.push(center);
  }
  return lines
    .map((line) => line.sort((a, b) => a.left - b.left))
    .sort((a, b) => verticalCenter(a[0]) - verticalCenter(b[0]));
}

function isLocationFragment(text: string): boolean {
  // 「”第」「楼」这类被拆出来的地点碎片也要排除，否则会混进课程名（旧代码漏了带引号的「第」）
  return /教研|实验中心|教学楼|^[南北]$|^[”"'`]?第$|^楼$|^\d{1,4}[A-Z]?$|^\d{3,4}$/.test(text);
}

/** 以「教研/实验中心」锚点，按坐标拼出地点（某教研楼A室） */
function pickLocationByWords(anchor: OcrWordLike, words: OcrWordLike[]): string {
  // 只取地点类词，排除课程名/教师/拉丁噪声（它们常混在同一 y 附近）
  const near = words.filter(
    (w) =>
      Math.abs(w.top - anchor.top) <= 45 &&
      Math.abs(w.left - anchor.left) <= 110 &&
      (isLocationFragment(w.text) || w.text === '楼'),
  );
  const texts = near.map((w) => w.text);
  if (texts.some((t) => t.includes('实验中心'))) return '大学物理实验中心';

  // 楼号：1-2 位纯数字中离锚点最近的那个；房号：带字母或 3-4 位数字
  const numbers = near
    .filter((w) => /^\d{1,4}[A-Z]?$/.test(w.text))
    .sort((a, b) => Math.abs(a.left - anchor.left) - Math.abs(b.left - anchor.left));
  const floor = numbers.find((w) => /^\d{1,2}$/.test(w.text));
  if (!floor) return '';
  const room =
    numbers.find((w) => /^\d{1,4}[A-Z]$/.test(w.text)) ??
    numbers.find((w) => /^\d{3,4}$/.test(w.text));
  const dir = texts.find((t) => t === '北' || t === '南') ?? '';
  return `第${floor.text}教研楼${dir}${room ? room.text : ''}`;
}

/** 以锚点为中心，把同格词按行拼起来，取最像课程名的一段 */
function pickNameByWords(anchor: OcrWordLike, words: OcrWordLike[]): string {
  const cell = words.filter(
    (w) => Math.abs(w.left - anchor.left) <= 110 && Math.abs(w.top - anchor.top) <= 120,
  );
  const lines = groupByTop(cell, 12);
  const candidates: string[] = [];
  for (const line of lines) {
    const text = line
      .filter((w) => !isLocationFragment(w.text) && !/^\d{1,2}:\d{2}$/.test(w.text))
      .map((w) => w.text)
      .join('');
    const cleaned = text.replace(/\s+/g, '');
    if (/[\u4e00-\u9fa5]/.test(cleaned) && cleaned.replace(/[^\u4e00-\u9fa5]/g, '').length >= 2) {
      candidates.push(cleaned);
    }
  }
  const best = candidates.find((c) => looksLikeName(c));
  return best ?? '';
}

/** 坐标路径：有词坐标时优先使用 */
function extractByWords(words: OcrWordLike[]): CourseDraft[] {
  const anchors = words.filter((w) => w.text.includes('教研') || w.text.includes('实验中心'));
  const drafts: CourseDraft[] = [];
  const seen = new Set<string>();
  for (const anchor of anchors) {
    const location = pickLocationByWords(anchor, words);
    if (!location) continue;
    const name = pickNameByWords(anchor, words);
    const key = `${name}|${location}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const cell = words.filter(
      (w) => Math.abs(w.left - anchor.left) <= 110 && Math.abs(w.top - anchor.top) <= 120,
    );
    drafts.push(makeDraft(name, location, squash(cell.map((w) => w.text).join(' '))));
  }
  return drafts;
}

/** 文本路径：粘贴文本、或没有坐标时的兜底 */
function extractByText(text: string): CourseDraft[] {
  const flat = text.replace(/\r?\n/g, ' ');
  const matches = [...flat.matchAll(LOCATION_RE)];
  const drafts: CourseDraft[] = [];
  const seen = new Set<string>();
  matches.forEach((match, index) => {
    const location = match[0].replace(/\s+/g, '');
    const start = match.index ?? 0;
    const previousEnd =
      index > 0 ? (matches[index - 1].index ?? 0) + matches[index - 1][0].length : 0;
    const before = flat.slice(Math.max(previousEnd, start - 60), start);
    const name = pickName(before);
    const key = `${name}|${location}`;
    if (seen.has(key)) return;
    seen.add(key);
    drafts.push(makeDraft(name, location, squash(before + ' ' + match[0])));
  });
  return drafts;
}

/**
 * 抽课程候选。
 * @param text OCR 文本或粘贴的课表文本
 * @param words 可选：OCR 词坐标。有坐标时优先按坐标聚格，课程名/地点更完整。
 */
export function extractCourses(text: string, words?: OcrWordLike[]): CourseDraft[] {
  if (words && words.length >= 20) {
    const byWords = extractByWords(words);
    if (byWords.length >= 2) return byWords;
  }
  return extractByText(text);
}

/** 面板里「能不能提交」：勾选的每条都要有课程名 + 星期 + 起止节次 */
export function draftIssue(draft: CourseDraft): string | null {
  if (draft.name.trim() === '') return '缺课程名';
  if (draft.weekday === null) return '缺星期';
  if (draft.startSection === null || draft.endSection === null) return '缺节次';
  if (draft.endSection < draft.startSection) return '结束节次小于开始节次';
  return null;
}
// ---------- 逐格识别（课表更准的路径） ----------

export interface CourseCell {
  x: number;
  y: number;
  width: number;
  height: number;
  /** 1-7（周一~周日）；无法推断时 null */
  weekday: number | null;
  startSection: number | null;
  endSection: number | null;
}

export interface SectionMark {
  /** 第几节（1 起） */
  section: number;
  top: number;
  height: number;
}

export interface GridInfo {
  /** 课程区每列的 x 中心（从左到右 = 周一~周日） */
  columns: number[];
  /** 左侧时间行的 y（每节通常两个：开始/结束） */
  timeYs: number[];
  /** 手机课表 App 的节次数字轴；桌面教务截图为空 */
  sectionMarks?: SectionMark[];
}

/** 列宽估计：优先用彩色块间距（相邻块中心差），否则用块宽，再否则按 1080 宽截图的常见列宽兜底 */
function estimateColumnStep(blocks: CourseBlock[] | undefined): number {
  const widths = (blocks ?? [])
    .map((b) => b.width)
    .filter((w) => w > 20)
    .sort((a, b) => a - b);
  const blockWidth = widths.length > 0 ? widths[Math.floor(widths.length / 2)] : 0;

  if (blocks && blocks.length >= 2) {
    const centers = blocks
      .map((b) => b.x + b.width / 2)
      .sort((a, b) => a - b);
    const gaps: number[] = [];
    for (let i = 1; i < centers.length; i += 1) {
      const gap = centers[i] - centers[i - 1];
      if (gap > 20) gaps.push(gap);
    }
    const isolated: number[] = [];
    let last = centers[0];
    for (const center of centers.slice(1)) {
      if (Math.abs(center - last) > 20) {
        isolated.push(center - last);
        last = center;
      }
    }
    const diffs = isolated.length > 0 ? isolated : gaps;
    if (diffs.length > 0) {
      diffs.sort((a, b) => a - b);
      const median = diffs[Math.floor(diffs.length / 2)];
      // 两列都缺课时块间距会是「多倍列宽」，此时不要拿它当列宽
      if (!blockWidth || Math.abs(median - blockWidth) <= blockWidth * 0.4) {
        return median;
      }
    }
  }
  return blockWidth > 20 ? blockWidth : 190;
}

const WEEKDAY_CHARS: Record<string, number> = {
  一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7,
};

/** 表头里的「一/二/三/四/五」：Windows OCR 常只认出其中一个，可用于校准列位置 */
function weekdayLabels(words: OcrWordLike[]): Array<{ weekday: number; x: number }> {
  const labels: Array<{ weekday: number; x: number }> = [];
  for (const word of words) {
    if (word.top > 520 || word.width < 8 || word.height < 8) continue;
    const match = word.text.trim().match(/^(?:周|星期)?([一二三四五六日天])$/);
    if (!match) continue;
    const weekday = WEEKDAY_CHARS[match[1]];
    if (!weekday) continue;
    labels.push({ weekday, x: word.left + word.width / 2 });
  }
  return labels.sort((a, b) => a.x - b.x);
}

/**
 * 列推断：
 * 1) Tesseract 常把表头日期（12/13/14…）识别成数字，直接用它；
 * 2) Windows OCR 常只认出「一/二/…/五」里的一个，用该标签 + 列宽校准出完整 7 列；
 * 3) 再不行用彩色块聚类，按「最左列 = 周一」兜底（常见课表截图从周一截起）。
 */
function inferColumns(words: OcrWordLike[], blocks: CourseBlock[] | undefined): number[] {
  const headXs = words
    .filter(
      (w) => w.top > 100 && w.top < 230 && w.left > 150 && /^\d{1,2}$/.test(w.text),
    )
    .map((w) => w.left + w.width / 2)
    .sort((a, b) => a - b);
  const byDate: number[] = [];
  for (const x of headXs) {
    if (!byDate.some((c) => Math.abs(c - x) < 40)) byDate.push(x);
  }
  if (byDate.length >= 2) return byDate;

  const step = estimateColumnStep(blocks);
  const labels = weekdayLabels(words);
  const blockCenters = (blocks ?? [])
    .map((b) => b.x + b.width / 2)
    .sort((a, b) => a - b);

  let anchorWeekday: number | null = null;
  let anchorX: number | null = null;
  if (labels.length > 0) {
    const label = labels[labels.length - 1];
    anchorWeekday = label.weekday;
    anchorX = label.x;
    // 用最近的彩色块中心微调（表头日期数字通常比列中心略偏右）
    if (blockCenters.length > 0) {
      const nearest = blockCenters.reduce(
        (best, x) => (Math.abs(x - label.x) < Math.abs(best - label.x) ? x : best),
        blockCenters[0],
      );
      if (Math.abs(nearest - label.x) <= step * 0.6) anchorX = nearest;
    }
  } else if (blockCenters.length > 0) {
    anchorWeekday = 1;
    anchorX = blockCenters[0];
  }
  if (anchorWeekday === null || anchorX === null) return [];

  // 返回固定 7 列（周一~周日）。即使截图只截了周一到周五，索引 0..6 也始终对应星期，
  // 不会因为中间某天没课而让后面的课整体错一天。
  return Array.from({ length: 7 }, (_, i) => anchorX! + (i + 1 - anchorWeekday!) * step);
}

/** 从词坐标推断「列」与「节次时间行」 */
export function inferGrid(
  words: OcrWordLike[],
  blocks?: CourseBlock[],
  sectionMarks: SectionMark[] = [],
): GridInfo {
  const columns = inferColumns(words, blocks);

  // 节次：左侧时间行。Windows OCR 会把「08:05」拆成「08」「：」「05」三个词，
  // 所以先按视觉行聚合，再匹配 HH:MM；不能只认单个词。
  const timeYs: number[] = [];
  for (const line of groupByTop(words.filter((w) => w.left < 170), 8)) {
    const text = line.map((w) => w.text).join('').replace(/\s+/g, '');
    if (!/^\d{1,2}[:：]\d{2}$/.test(text)) continue;
    const top = Math.min(...line.map((w) => w.top));
    if (!timeYs.some((y) => Math.abs(y - top) < 30)) timeYs.push(top);
  }
  timeYs.sort((a, b) => a - b);
  // 有 HH:MM 时间轴的桌面教务截图优先用时间轴；手机 App 只有节次数字轴，才用 sectionMarks
  return {
    columns,
    timeYs,
    sectionMarks: isSectionNumberAxis(sectionMarks) ? sectionMarks : [],
  };
}

/** 是否是「节次数字轴」：1..N 的编号行，间距均匀（约 150–240px），不是时间双行。 */
export function isSectionNumberAxis(marks: SectionMark[]): boolean {
  if (marks.length < 5 || marks.length > 20) return false;
  const gaps = marks.slice(1).map((mark, index) => mark.top - marks[index].top);
  if (gaps.length === 0 || gaps.some((gap) => gap < 60)) return false;
  const sorted = [...gaps].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  // 午休/晚休会形成一个约 3 倍的大间隔，允许到 4 倍
  return gaps.every((gap) => gap >= median * 0.4 && gap <= median * 4);
}

/** 单节高度：用相邻节次标记的 y 差 / 节次差，取中位数（跳过午休造成的大间距） */
function estimateSectionHeight(marks: SectionMark[]): number {
  const heights: number[] = [];
  for (let i = 1; i < marks.length; i += 1) {
    const deltaSection = marks[i].section - marks[i - 1].section;
    if (deltaSection <= 0) continue;
    const height = (marks[i].top - marks[i - 1].top) / deltaSection;
    if (height > 20) heights.push(height);
  }
  if (heights.length === 0) return 0;
  heights.sort((a, b) => a - b);
  return heights[Math.floor(heights.length / 2)];
}

export interface TimeMark {
  /** HH:mm */
  time: string;
  /** 词/行在原图中的 y */
  top: number;
}

function clockMinutes(value: string): number | null {
  const match = value.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

/**
 * 从 OCR 词坐标提取课表时间轴。兼容：
 * - Tesseract 的单个「08:05」；
 * - Windows OCR 拆成「08」「：」「05」三个词；
 * - 一行里写「08:00-08:45」两个时刻。
 * 过滤顶部状态栏（手机截图左上角当前时间）与课程名里的非时间文本。
 */
export function extractTimeMarks(words: OcrWordLike[]): TimeMark[] {
  if (!words || words.length === 0) return [];
  const marks: TimeMark[] = [];
  for (const line of groupByTop(words, 8)) {
    const top = Math.min(...line.map((w) => w.top));
    if (top < 80) continue; // 状态栏
    const text = line
      .slice()
      .sort((a, b) => a.left - b.left)
      .map((w) => w.text)
      .join('')
      .replace(/\s+/g, '');
    const regex = /(\d{1,2})[:：](\d{2})/g;
    let match: RegExpExecArray | null;
    let order = 0;
    while ((match = regex.exec(text)) !== null) {
      const hour = Number(match[1]);
      const minute = Number(match[2]);
      if (hour > 23 || minute > 59) continue;
      const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      marks.push({ time, top: top + order * 0.01 });
      order += 1;
    }
  }
  const unique: TimeMark[] = [];
  for (const mark of marks.sort((a, b) => a.top - b.top)) {
    if (!unique.some((m) => m.time === mark.time && Math.abs(m.top - mark.top) < 20)) {
      unique.push(mark);
    }
  }
  return unique.slice(0, 80);
}

export interface DetectedSchedule {
  firstStartTime: string;
  /** 无法从时间轴判断时返回 null（沿用当前设置） */
  lessonMinutes: number | null;
  breakMinutes: number | null;
  /** 成对时间轴还原出的逐节起止时间（含午休/晚休），用于精确回填作息表 */
  sectionTimes?: Array<{ section: number; start: string; end: string }>;
  evidence: string;
}

/**
 * 由时间轴推断作息：
 * - 时间轴按「开始 / 结束」成对出现时，单节时长 = 结束-开始，课间 = 下一节开始-本节结束；
 * - 只列出每节开始时间（如 08:00 / 08:55 / 09:50）时，无法判断时长，只改第 1 节开始；
 * - 只有一对 08:00-08:45 时可判断 45 分钟；一对 08:00-09:40 视为两节连上，不当作单节时长。
 */
export function detectScheduleFromMarks(marks: TimeMark[]): DetectedSchedule | null {
  if (!marks || marks.length === 0) return null;
  let times = marks
    .map((mark) => ({ ...mark, minutes: clockMinutes(mark.time) }))
    .filter(
      (mark): mark is TimeMark & { minutes: number } =>
        mark.minutes !== null && mark.minutes >= 5 * 60 && mark.minutes <= 23 * 60,
    )
    .sort((a, b) => a.top - b.top);
  if (times.length === 0) return null;

  // 顶部状态栏时间离群（如 19:02 与课程时间相隔很远）
  if (times.length >= 2 && times[0].top < 160 && times[1].top - times[0].top > 200) {
    times = times.slice(1);
  }

  const unique: Array<TimeMark & { minutes: number }> = [];
  for (const time of times) {
    if (!unique.some((m) => m.minutes === time.minutes && Math.abs(m.top - time.top) < 30)) {
      unique.push(time);
    }
  }
  if (unique.length === 0) return null;

  const firstStartTime = unique[0].time;
  const values = unique.map((m) => m.minutes);

  // 成对：每节开始/结束
  const pairs: Array<[number, number]> = [];
  for (let i = 0; i + 1 < values.length; i += 2) {
    pairs.push([values[i], values[i + 1]]);
  }
  const lessonPairs = pairs.filter(([start, end]) => end - start >= 20 && end - start <= 60);
  if (lessonPairs.length >= 2) {
    const breaks: number[] = [];
    for (let i = 1; i < lessonPairs.length; i += 1) {
      const gap = lessonPairs[i][0] - lessonPairs[i - 1][1];
      if (gap >= 0 && gap <= 30) breaks.push(gap);
    }
    const medianBreak = breaks.length > 0 ? medianOf(breaks) : null;
    // 只列开始时间时也会被两两配对，但「课间」会接近一节课的间隔；
    // 这里要求课间 ≤30 分钟，避免把 08:00/08:55/09:50 误判成 55 分钟一节课。
    // 必须有真实课间（0..30 分钟）才能确认是「开始/结束」成对；
    // 两对之间间隔很大时更可能是「每节开始时间」被误配对。
    if (medianBreak !== null && medianBreak <= 30) {
      // 逐节时间：保留所有合法的「开始/结束」对（单节可能 40/45/50 分钟）
      const timePairs = pairs.filter(([start, end]) => end - start >= 20 && end - start <= 120);
      const sectionTimes = timePairs.map(([start, end], index) => ({
        section: index + 1,
        start: hhmmFromMinutes(start),
        end: hhmmFromMinutes(end),
      }));
      return {
        firstStartTime,
        lessonMinutes: Math.round(medianOf(lessonPairs.map(([start, end]) => end - start))),
        breakMinutes: Math.round(medianBreak),
        sectionTimes: sectionTimes.length >= 2 ? sectionTimes : undefined,
        evidence: `识别到时间轴 ${unique.length} 个时刻`,
      };
    }
  }

  // 只有一对开始/结束：20..60 分钟按单节处理；更长视为两节连上，不当作单节时长
  if (unique.length === 2) {
    const duration = values[1] - values[0];
    if (duration >= 20 && duration <= 60) {
      return {
        firstStartTime,
        lessonMinutes: duration,
        breakMinutes: null,
        evidence: `识别到第 1 节 ${unique[0].time}-${unique[1].time}`,
      };
    }
  }

  return {
    firstStartTime,
    lessonMinutes: null,
    breakMinutes: null,
    evidence:
      unique.length === 1
        ? `识别到开课时间 ${firstStartTime}`
        : `识别到 ${unique.length} 个时刻（无法判断单节时长）`,
  };
}

function nearestColumn(x: number, columns: number[]): number | null {
  if (columns.length === 0) return null;
  let best = 0;
  let dist = Infinity;
  columns.forEach((c, i) => {
    const d = Math.abs(c - x);
    if (d < dist) {
      dist = d;
      best = i;
    }
  });
  return best + 1;
}

/** 课程块在截图里的矩形（彩色底色块，由 Rust detect_course_blocks 给出） */
export interface CourseBlock {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 规范化彩色块：过滤表头/底部导航图标，并把粘连的相邻卡片按列宽/行高切开。
 * 手机课表 App 里相邻同色卡片会连成一个 340×626 的大块（实际是 2 列 × 2 行）；
 * 不切开的话 OCR 会把两门课的文字混成一行，课程名/地点/教师都会串。
 */
export function normalizeCourseBlocks(
  blocks: CourseBlock[],
  imageWidth: number,
  imageHeight: number,
): CourseBlock[] {
  if (blocks.length === 0) return [];
  const filtered = blocks.filter((block) => {
    if (block.width < 40 || block.height < 40) return false;
    // 顶部状态栏/表头：横跨大半个图片且贴着顶部
    if (
      imageWidth > 0 &&
      block.width > imageWidth * 0.5 &&
      block.y < imageHeight * 0.12
    ) {
      return false;
    }
    // 底部导航图标：靠底部、宽度不大、接近方形
    if (
      imageHeight > 0 &&
      block.y > imageHeight * 0.8 &&
      block.width < imageWidth * 0.2 &&
      block.height < imageHeight * 0.1
    ) {
      return false;
    }
    return true;
  });
  if (filtered.length === 0) return [];

  // 下中位数：只有 1 张大块 + 1 张单卡时也能得到单卡尺寸，而不是被大块带偏
  const median = (values: number[]): number => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor((sorted.length - 1) / 2)];
  };
  const colWidth = median(filtered.map((b) => b.width));
  const rowHeight = median(filtered.map((b) => b.height));
  if (colWidth <= 0 || rowHeight <= 0) return filtered;

  const out: CourseBlock[] = [];
  for (const block of filtered) {
    const cols = block.width > colWidth * 1.6 ? Math.max(2, Math.round(block.width / colWidth)) : 1;
    const rows = block.height > rowHeight * 1.6 ? Math.max(2, Math.round(block.height / rowHeight)) : 1;
    if (cols === 1 && rows === 1) {
      out.push(block);
      continue;
    }
    const cellWidth = block.width / cols;
    const cellHeight = block.height / rows;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        out.push({
          x: Math.round(block.x + col * cellWidth),
          y: Math.round(block.y + row * cellHeight),
          width: Math.round(cellWidth),
          height: Math.round(cellHeight),
        });
      }
    }
  }
  return out;
}

/**
 * 按「彩色课程块」的 y 范围推算节次区间。
 * 时间行每节两个（开始/结束）：top 之前的行数决定起始节，bottom 之前的行数决定结束节。
 * 例：真实截图 timeYs=[244,340,422,518,…]，块 y=572..1094 → 第 3~5 节。
 */
export function sectionsFromSpan(
  top: number,
  bottom: number,
  timeYs: number[],
  sectionMarks: SectionMark[] = [],
): { startSection: number | null; endSection: number | null } {
  // ① 节次数字轴优先：1..N 的编号行直接给出节次，不受时间轴缺行影响
  if (sectionMarks.length >= 3) {
    const sectionHeight = estimateSectionHeight(sectionMarks);
    if (sectionHeight <= 0) return { startSection: null, endSection: null };
    // 编号行在每节顶部；卡片底部留 6px，避免把下一节编号算进来
    const covered = sectionMarks.filter((m) => m.top >= top - 20 && m.top <= bottom - 6);
    let startSection: number | null = null;
    let endSection: number | null = null;
    if (covered.length > 0) {
      startSection = Math.min(...covered.map((m) => m.section));
      endSection = Math.max(...covered.map((m) => m.section));
    } else {
      const center = (top + bottom) / 2;
      const nearest = sectionMarks.reduce((best, mark) => {
        const bestDistance = Math.abs(best.top + best.height / 2 - center);
        const distance = Math.abs(mark.top + mark.height / 2 - center);
        return distance < bestDistance ? mark : best;
      }, sectionMarks[0]);
      const approx = nearest.section + (center - (nearest.top + nearest.height / 2)) / sectionHeight;
      endSection = Math.max(1, Math.round(approx));
      startSection = endSection;
    }
    // 卡片高度对应几节；若 OCR 漏掉了某个数字（例如只认出 4 没认出 3），按高度补齐起始节
    const span = Math.max(1, Math.round((bottom - top) / sectionHeight));
    if (endSection - startSection + 1 < span) {
      startSection = Math.max(1, endSection - span + 1);
    }
    return { startSection, endSection };
  }

  // ② 桌面教务时间轴：每节开始/结束两行
  if (timeYs.length >= 4) {
    const maxSection = Math.floor(timeYs.length / 2);
    const rowsBefore = timeYs.filter((t) => t <= top).length;
    const rowsThrough = timeYs.filter((t) => t <= bottom).length;
    const startSection = Math.min(maxSection, Math.floor(rowsBefore / 2) + 1);
    const endSection = Math.min(maxSection, Math.max(startSection, Math.floor(rowsThrough / 2)));
    return { startSection, endSection };
  }

  return { startSection: null, endSection: null };
}

/**
 * 块 OCR 失败时的兜底：用全图 OCR 的词坐标，把落在该块内的词按行拼成文本。
 * 全图 OCR 往往能拿到该格的词，只是被「地点锚点/裁切范围」丢掉了；这里按块 bbox 重新聚一次。
 */
export function cellTextFromWords(block: CourseBlock, words: OcrWordLike[]): string {
  const inside = words.filter(
    (w) =>
      w.left + w.width >= block.x - 6 &&
      w.left <= block.x + block.width + 6 &&
      w.top + w.height >= block.y - 6 &&
      w.top <= block.y + block.height + 6,
  );
  if (inside.length === 0) return '';
  return groupByTop(inside, 12)
    .map((line) => line.map((w) => w.text).join(' '))
    .join('\n');
}

/**
 * 课程块覆盖的星期/节次区间。
 * 网格补扫时用它判断哪些格子「已经有块认过」，只补没被任何块覆盖的空位，避免重复 OCR。
 */
export function blockSpan(
  block: CourseBlock,
  grid: GridInfo,
): { weekday: number | null; startSection: number | null; endSection: number | null } {
  const span = sectionsFromSpan(block.y, block.y + block.height, grid.timeYs, grid.sectionMarks);
  return {
    weekday: nearestColumn(block.x + block.width / 2, grid.columns),
    startSection: span.startSection,
    endSection: span.endSection,
  };
}

/**
 * 是否是像课程名的文本：
 * - 至少 2 个汉字（「第12」「巧6」只有一个汉字，属于节次/统计噪声）；
 * - 排除「周一」「上午」「第12周」「节次」这类表头；
 * - 排除纯房间号。
 */
export function isCourseNameLike(name: string): boolean {
  const text = name.replace(/\s+/g, '');
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) ?? []).length;
  if (cjk < 2) return false;
  if (
    /^(周[一二三四五六日天]|星期[一二三四五六日天]|上午|下午|晚上|第?\d+周?|节次|时间)$/.test(
      text,
    )
  ) {
    return false;
  }
  if (/^[A-Za-z]?\d{2,5}[A-Za-z]?$/.test(text)) return false;
  if (/^[\u4e00-\u9fa5]{1,4}(楼|室|馆)[A-Za-z]?\d{0,5}$/.test(text)) return false;
  return true;
}

/** 把一个课程块的 OCR 文本变成候选课程：星期按块中心所在列，节次按块的上下沿 */
export function draftFromBlock(block: CourseBlock, cellText: string, grid: GridInfo): CourseDraft | null {
  const parsed = parseCourseCell(cellText);
  if (!isCourseNameLike(parsed.name)) return null;
  const draft = makeDraft(parsed.name, parsed.location, cellText);
  draft.teacher = parsed.teacher;
  draft.weekday = nearestColumn(block.x + block.width / 2, grid.columns);
  const span = sectionsFromSpan(block.y, block.y + block.height, grid.timeYs, grid.sectionMarks);
  draft.startSection = span.startSection;
  draft.endSection = span.endSection;
  return draft;
}

/**
 * 固定课程顺序：周一→周日、同一天按节次先后，和截图的阅读顺序一致。
 * 星期/节次缺失的排到最后（由用户在确认面板补齐），避免列表顺序乱跳。
 */
export function orderDrafts(drafts: CourseDraft[]): CourseDraft[] {
  return [...drafts].sort((a, b) => {
    const wa = a.weekday ?? 99;
    const wb = b.weekday ?? 99;
    if (wa !== wb) return wa - wb;
    const sa = a.startSection ?? 99;
    const sb = b.startSection ?? 99;
    if (sa !== sb) return sa - sb;
    return a.name.localeCompare(b.name, 'zh');
  });
}

/** 时间行每节两个（开始/结束），索引 → 节次；没有时间轴时用节次数字轴 */
function nearestSection(
  y: number,
  timeYs: number[],
  sectionMarks: SectionMark[] = [],
): number | null {
  if (sectionMarks.length >= 3) {
    return sectionMarks.reduce((best, mark) => {
      const bestDistance = Math.abs(best.top + best.height / 2 - y);
      const distance = Math.abs(mark.top + mark.height / 2 - y);
      return distance < bestDistance ? mark : best;
    }, sectionMarks[0]).section;
  }
  if (timeYs.length > 0) {
    let best = 0;
    let dist = Infinity;
    timeYs.forEach((t, i) => {
      const d = Math.abs(t - y);
      if (d < dist) {
        dist = d;
        best = i;
      }
    });
    return Math.floor(best / 2) + 1;
  }
  return null;
}

/**
 * 根据词坐标算出每个课程格的 bbox，并尽量推断星期/起止节次。
 * 锚点取「楼 / 实验中心」：图里「教研」常被拆成「教」「研」两个词，只认「教研」会漏格。
 * 同一格内 x±90、y±45 的锚点只保留一个。
 */
export function findCourseCells(words: OcrWordLike[], sectionMarks: SectionMark[] = []): CourseCell[] {
  if (!words || words.length < 20) return [];
  const grid = inferGrid(words, undefined, sectionMarks);
  const anchors = words.filter(
    (w) => w.text.includes('楼') || w.text.includes('实验中心') || w.text.includes('@'),
  );
  const unique: OcrWordLike[] = [];
  for (const anchor of anchors) {
    if (
      unique.some(
        (u) => Math.abs(u.left - anchor.left) <= 90 && Math.abs(u.top - anchor.top) <= 45,
      )
    ) {
      continue;
    }
    unique.push(anchor);
  }
  return unique.map((anchor) => {
    const top = Math.max(0, anchor.top - 160);
    const bottom = anchor.top + 60;
    return {
      x: Math.max(0, anchor.left - 95),
      y: top,
      width: 200,
      height: bottom - top,
      weekday: nearestColumn(anchor.left, grid.columns),
      startSection: nearestSection(top, grid.timeYs, grid.sectionMarks),
      endSection: nearestSection(bottom, grid.timeYs, grid.sectionMarks),
    };
  });
}

/**
 * 网格补扫：按「列 × 节次」生成所有单元 bbox。
 * 用于锚点漏掉的课程格（例如地点被 OCR 识别成一堆乱码、没有「楼」字）。
 */
export function findGridCells(
  words: OcrWordLike[],
  sectionMarks: SectionMark[] = [],
): CourseCell[] {
  const grid = inferGrid(words, undefined, sectionMarks);
  if (grid.columns.length < 2) return [];
  const marks = grid.sectionMarks ?? [];
  const cells: CourseCell[] = [];
  const colStep =
    grid.columns.length > 1
      ? (grid.columns[grid.columns.length - 1] - grid.columns[0]) / (grid.columns.length - 1)
      : 190;
  const width = Math.round(colStep * 0.95);

  // 有逐节编号轴时，按每节一个单元补扫（比时间轴缺行更可靠）
  if (marks.length >= 3) {
    const gaps = marks
      .slice(1)
      .map((mark, index) => mark.top - marks[index].top)
      .filter((gap) => gap > 0);
    const step = gaps.length > 0 ? medianOf(gaps) : 150;
    for (let c = 0; c < grid.columns.length; c += 1) {
      for (const mark of marks) {
        cells.push({
          x: Math.max(0, Math.round(grid.columns[c] - width / 2)),
          y: Math.max(0, Math.round(mark.top - 12)),
          width,
          height: Math.max(60, Math.round(step * 0.95)),
          weekday: c + 1,
          startSection: mark.section,
          endSection: mark.section,
        });
      }
    }
    return cells;
  }

  if (grid.timeYs.length < 4) return [];
  const sectionCount = Math.floor(grid.timeYs.length / 2);
  for (let c = 0; c < grid.columns.length; c += 1) {
    for (let s = 0; s < sectionCount; s += 1) {
      const top = grid.timeYs[s * 2] - 12;
      const bottom = (grid.timeYs[s * 2 + 1] ?? grid.timeYs[s * 2] + 80) + 12;
      cells.push({
        x: Math.max(0, Math.round(grid.columns[c] - width / 2)),
        y: Math.max(0, top),
        width,
        height: Math.max(60, bottom - top),
        weekday: c + 1,
        startSection: s + 1,
        endSection: s + 1,
      });
    }
  }
  return cells;
}

export interface ParsedCell {
  name: string;
  location: string;
  teacher?: string;
}



/**
 * 把被 OCR 插进中文字之间的后缀（数字 / 字母 / 括号）挪到中文之后。
 *
 * 例：「大学物2理(H)」→「大学物理2(H)」；「大(H)学物理2」→「大学物理2(H)」。
 * 括号统一放到最后，数字/字母保持原相对顺序（所以「A2(H)」不会变成「2A(H)」）。
 * 纯中文、或后缀本来就在末尾的名称原样返回；以英文开头的（如「C语言程序设计」）也不动。
 */
function reorderNameSuffix(text: string): string {
  const parens = text.match(/[（(][^)）]*[)）]/g) ?? [];
  // 括号组整体从骨架里剥离，避免括号里的中文（如「(甲)」）被误判成名称正文
  const skeleton = text.replace(/[（(][^)）]*[)）]/g, '');
  const chars = [...skeleton];
  const isCjk = (c: string): boolean => /[\u4e00-\u9fa5]/.test(c);
  const cjkPositions = chars.map((c, i) => (isCjk(c) ? i : -1)).filter((i) => i >= 0);
  if (cjkPositions.length < 2) return text;
  const first = cjkPositions[0];
  const last = cjkPositions[cjkPositions.length - 1];
  // 数字/字母被夹在两个字之间
  const hasSuffixInside = chars.some((c, i) => !isCjk(c) && i > first && i < last);
  // 括号夹在中文中间（前面和后面都还有中文）
  const bracketInside = parens.some((paren) => {
    const index = text.indexOf(paren);
    const before = text.slice(0, index);
    const after = text.slice(index + paren.length);
    return /[\u4e00-\u9fa5]/.test(before) && /[\u4e00-\u9fa5]/.test(after);
  });
  if (!hasSuffixInside && !bracketInside) return text;
  const cjk = chars.filter(isCjk).join('');
  const rest = chars.filter((c) => !isCjk(c)).join('');
  return cjk + rest + parens.join('');
}

/** 常见姓氏：把「地点前的 2-3 个汉字」判为教师姓名（避免把「体育」「美术」这类课程名删空） */
const COMMON_SURNAMES =
  '王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤蔚乔傅章';

function looksLikeTeacherName(text: string): boolean {
  const name = squash(text);
  if (!/^[\u4e00-\u9fa5]{2,3}$/.test(name)) return false;
  return COMMON_SURNAMES.includes(name[0]);
}

/**
 * 清洗课程名：保留 (H)/A2 这类有效英文，删除 OCR 噪声（Ohio/AGTEARATEH/iAP…）。
 * 同时删掉误入名称的地点碎片，保证名称里「课程名所包含的信息」都在、但不含乱码。
 */
export function cleanCourseName(raw: string): string {
  // 罗马数字级别后缀（I/II/III/IV…）常被「删除 2+ 大写字母」的噪声规则误删，
  // 先摘出来，清洗完再拼回。
  const trimmed = raw.trim();
  // 只认「中文之后的罗马数字」：避免把英文缩写（如 AI）误当级别后缀；
  // 也避免把「IV」这类孤立的拉丁字符强行拼回课程名。
  const romanMatch = trimmed.match(
    /(?<=[\u4e00-\u9fa5])(?:I{1,3}|IV|V|VI{0,3}|IX|X)$/,
  );
  const romanSuffix = romanMatch?.[0] ?? '';
  const body = romanSuffix ? trimmed.slice(0, -romanSuffix.length) : trimmed;
  let text = body
    // 邻格地点碎片常带引号（「”第」），先连同引号一起删，避免删引号后残留一个「第」混进课程名
    .replace(/[”"'`]第/g, '')
    .replace(/[\\=“”"'`·/|<>[\]{}]/g, '')
    .replace(/[£$¥]\s*\d+/g, '')
    .replace(/(?<![0-9(（])[a-z]{2,}(?![)）])/g, '')
    .replace(/(?<![0-9(（])[A-Z]{2,}(?![)）])/g, '')
    .replace(/(?<![0-9(（])[a-z](?![0-9)）])/g, '')
    .replace(/(?<![0-9(（])[A-Z](?![0-9)）])/g, '')
    .replace(/第?\d{0,2}教研楼[南北]?\d{0,4}[A-Z]?/g, '')
    .replace(/第?\d{0,2}教学楼\d{0,4}[A-Z]?/g, '')
    .replace(/实验中心/g, '')
    // 手机版课表 App 的地点：「示例路一号楼10001 / 示例路东区三号楼A001」
    .replace(/(?:将军路|校区)[\u4e00-\u9fa5]{0,8}(?:号楼|楼)[南北东西]?\d{0,5}[A-Za-z]?/g, '')
    .replace(/(?:将军路|校区)[\u4e00-\u9fa5]{0,4}[一二三四五六七八九十]\d{0,5}[A-Za-z]?/g, '')
    .replace(/[东西南北]区[\u4e00-\u9fa5]{0,8}(?:号楼|楼)[南北东西]?\d{0,5}[A-Za-z]?/g, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9()（）]/g, '')
    .replace(/\s+/g, '');

  // chi_sim 常见单字/短语混淆（只做保守修正，不改动正常词）：
  // 「理论」常被识成「里论」；「人工智能」的「人」常被识成「入」；
  // 「信号」常被多插一个「和」变成「信和号」；「大学物理」常被识成「天物物理 / 大物理学」。
  text = text
    .replace(/里论/g, '理论')
    .replace(/入工智能/g, '人工智能')
    .replace(/信和号/g, '信号')
    .replace(/天物物理/g, '大学物理')
    .replace(/大物理学(?![院])/g, '大学物理')
    // 这张课表里的「I / III」常被 OCR 读成 1/111
    .replace(/大学高阶英语(?!I)/g, '大学高阶英语I')
    .replace(/形势与政策1{3}/g, '形势与政策III');

  // (H) 常被 chi_sim 误识成「1H)」「IH)」：先归一，再处理后缀顺序
  text = text.replace(/1H[)）]/g, '(H)').replace(/IH[)）]/g, '(H)');
  // 括号里的「甲/乙/丙」常被识成拉丁字母（如「(甲)」→「(FA)」）
  text = text.replace(/[(（]\s*F\s*A\s*[)）]/gi, '(甲)');

  // 后缀（数字/字母/括号）被 OCR 插进中文字之间时，重排成「中文 + 数字/字母 + 括号」
  text = reorderNameSuffix(text);

  // 括号后缀被 OCR 排到前面时移到末尾：「(H)示例课程2」→「示例课程2(H)」
  const leading = text.match(/^[(（][^)）]{1,3}[)）]/);
  if (leading && text.length > leading[0].length) {
    text = text.slice(leading[0].length) + leading[0];
  }
  if (romanSuffix && !text.endsWith(romanSuffix)) {
    text += romanSuffix;
  }
  return text.trim();
}

/** 从单格 OCR 文本中解析课程名/教师/地点（地点之前的行才是课程名） */
export function parseCourseCell(text: string): ParsedCell {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  // 行内空格去掉后再找地点行（「第 1 教研楼南」→「第1教研楼南」）
  const compact = lines.map((line) => line.replace(/\s+/g, ''));

  // 地点行：老教务系统是「某教研楼A室」，手机课表 App 是「示例路一号楼10001」。
  // 手机截图常把地点拆成「示例路一」+「号楼」+「10001」三行，这里一并重组。
  // 优先找带「楼」的地点行（「示例路一」+「号楼」两行时，前一行不是真正的地点行）；
  // 没有「楼」字时才用路名行兜底（OCR 漏掉「号楼」的格子）。
  const buildingIndex = compact.findIndex((line) =>
    /教研|实验中心|教学楼|号楼|楼/.test(line),
  );
  const placeIndex = compact.findIndex((line) =>
    /将军路|校区|[东西南北]区|@/.test(line),
  );
  const locationIndex = buildingIndex >= 0 ? buildingIndex : placeIndex;
  let location = '';
  let locationStart = locationIndex;
  let inlineName = '';
  if (locationIndex >= 0) {
    let line = compact[locationIndex];
    if (/实验中心/.test(line)) {
      // 保留原始实验中心名称（如「实验中心A201」），不要硬编码成「大学物理实验中心」
      location = line.replace(/\s+/g, '');
    } else if (/教研楼|教学楼/.test(line)) {
      const dir = line.match(/[南北]/)?.[0] ?? '';
      const building = /教学楼/.test(line) ? '教学楼' : '教研楼';
      // 只有「第 N 教研楼」里的 N 才是楼号；「教研楼302」的 30 是房间号前两位，不能当楼层
      let floor = line.match(/第\s*(\d{1,2})/)?.[1] ?? '';
      let room = line.match(/(?:教研楼|教学楼)[南北]?(\d{1,4}[A-Z]?)/)?.[1] ?? '';
      // 楼号/房号常被拆到后两行（「7」「216A」）；行内已有房号时不再猜楼层
      for (let k = 1; k <= 2 && room === ''; k += 1) {
        const next = compact[locationIndex + k];
        if (!next) break;
        if (/^\d{1,2}$/.test(next) && floor === '') {
          floor = next;
        } else if (/^\d{1,4}[A-Z]?$/.test(next) && room === '') {
          room = next;
        }
      }
      location = floor
        ? `第${floor}${building}${dir}${room}`
        : `${building}${dir}${room}`;
    } else if (/号楼|楼|将军路|校区|[东西南北]区|@/.test(line)) {
      // 地点被拆成「示例路一」+「号楼」：把上一行并入地点
      const prev = compact[locationIndex - 1];
      if (prev && !/号楼|楼/.test(prev) && /(?:将军路|校区|[东西南北]区)/.test(prev)) {
        line = prev + line;
        locationStart = locationIndex - 1;
      }
      // 同一行前面可能是课程名：「示例课程示例路二号楼20001」
      let locStart = 0;
      for (const key of ['将军路', '校区', '东区', '西区', '南区', '北区', '@']) {
        const idx = line.indexOf(key);
        if (idx >= 0 && (locStart === 0 || idx < locStart)) locStart = idx;
      }
      const prefix = line.slice(0, locStart);
      if (prefix.replace(/[^\u4e00-\u9fa5]/g, '').length >= 2) inlineName = prefix;
      // OCR 有时漏掉「号楼」：只剩「示例路一」+「10001」，按路名+序号补回「号楼」
      let place = line.slice(locStart);
      if (!/楼/.test(place) && /[一二三四五六七八九十\d]$/.test(place)) {
        place = `${place}号楼`;
      }
      if (/@/.test(place)) {
        // 「@人文 10001」「@校区 体育馆」「@示例楼 20001(备注)」：
        // @ 地点后面的行都是地点/房间补充，整段并入地点。
        location = (place + compact.slice(locationIndex + 1).join('')).replace(
          /[^\u4e00-\u9fa5A-Za-z0-9]/g,
          '',
        );
      } else {
        // 房间号可能被拆到下一行（「10001」「A001」）
        const next = compact[locationIndex + 1];
        let room = '';
        if (
          !/[A-Za-z]?\d{2,5}[A-Za-z]?$/.test(place) &&
          next &&
          /^[A-Za-z]?\d{2,5}[A-Za-z]?$/.test(next)
        ) {
          room = next;
        }
        location = (place + room).replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '');
      }
    } else {
      location = line.replace(/\s+/g, '');
    }
  }

  // 名称/教师行保留原始空格（教师常和课程名挤在同一行，需要按空格拆开）
  const beforePaired = (locationIndex >= 0 ? lines.slice(0, Math.max(0, locationStart)) : lines)
    .map((raw) => ({ raw, compact: raw.replace(/\s+/g, '') }))
    .filter(({ compact: line }) => !/^[\d:：\-~—.]+$/.test(line));
  if (inlineName) {
    beforePaired.push({ raw: inlineName, compact: inlineName.replace(/\s+/g, '') });
  }
  const nameLines = beforePaired.map((p) => p.compact);

  let teacher: string | undefined;
  // ① 教师和课程名在同一行：「信号与系统(甲) 杜铁钧」
  if (nameLines.length >= 1) {
    const rawLast = beforePaired[beforePaired.length - 1]?.raw ?? '';
    const parts = rawLast.trim().split(/\s+/).filter(Boolean);
    const tail = parts.length >= 2 ? parts[parts.length - 1] : '';
    if (looksLikeTeacherName(tail)) {
      const rest = parts.slice(0, -1).join('');
      if (rest.replace(/[^\u4e00-\u9fa5]/g, '').length >= 2) {
        teacher = tail;
        nameLines[nameLines.length - 1] = rest.replace(/\s+/g, '');
      }
    }
  }
  // ② 教师单独占一行（地点前最后一行）
  if (!teacher && nameLines.length >= 2) {
    const last = nameLines[nameLines.length - 1];
    const remaining = nameLines.slice(0, -1).join('');
    // 只有「摘掉这一行后仍有 ≥2 个汉字」才当教师，避免把「体育」「美术」这类 2 字课程名整条删空
    // 手机课表的课程名常换行成 2-3 行（大学高阶英语 / 中级财务会计 / 统计学原理），
    // 不能把“最后一行”一律当教师；必须命中常见姓氏才摘出。
    if (looksLikeTeacherName(last) && remaining.replace(/[^\u4e00-\u9fa5]/g, '').length >= 2) {
      teacher = nameLines.pop();
    }
  }
  const name = correctCourseName(cleanCourseName(nameLines.join('')));
  return { name, location, teacher };
}

const LOCATION_IN_NAME = /(将军路|校区|号楼|教研楼|教学楼|实验中心|@)/;

/**
 * 地点是否像干净的「楼 + 房间号」格式。
 * 用来拒绝全图词坐标拼出的「示例路一示号楼号10001」这类重复/粘连地点。
 */
export function isCleanLocation(location: string): boolean {
  const text = location.trim();
  if (!text) return false;
  if (/(号楼号|楼号|将号楼|号号楼|路.*将)/.test(text)) return false;
  if (/^@?[\u4e00-\u9fa5]{1,12}$/.test(text)) return true;
  return /^(?:第?\d{0,2})?[\u4e00-\u9fa5]{0,12}(?:号楼|教研楼|教学楼|实验中心|校区)?[南北东西]?[A-Za-z]?\d{2,5}[A-Za-z]?[\u4e00-\u9fa5]{0,6}$/.test(
    text,
  );
}

/**
 * 逐卡 OCR 与全图词坐标文本互补：
 * - 名称取更完整的（逐卡裁切常把「工程材料学II」切成「工程材料」）；
 * - 但全图名称混入地点（「计算方法示例路一」）时绝不能用；
 * - 地点在「干净格式 + 房间号一致」时取全图版本（人文 → 人文10001、一号楼 → 二号楼）；
 * - 全图地点含重复/粘连字样（示例路一示号楼号）时保留逐卡版本。
 */
/** 修复 OCR 拼出的重复地点：示例路一示号楼号10001 → 示例路一号楼10001 */
export function repairLocation(location: string): string {
  return location
    .replace(/将(?=号楼)/g, '')
    .replace(/号楼号/g, '号楼')
    .replace(/楼号/g, '楼')
    .replace(/(号楼)\1+/g, '$1')
    .trim();
}

/**
 * 最终强制分离：候选名称里只要出现地点锚点（示例路/校区/@），
 * 就把锚点之后的部分从名称中切走，并优先放进地点字段。
 * 这是合并质量门槛之外的最后一道保险。
 */
export function separateNameAndLocation(draft: CourseDraft): CourseDraft {
  const match = draft.name.match(/(?:将军路|校区|@)[\s\S]*$/);
  if (!match || match.index === undefined) return draft;
  const name = cleanCourseName(draft.name.slice(0, match.index));
  if (!isCourseNameLike(name)) return draft;
  const fragment = repairLocation(draft.name.slice(match.index));
  let location = repairLocation(draft.location ?? '');
  if (!isCleanLocation(location) && fragment) {
    location = fragment;
  }
  return { ...draft, name, location };
}

export function mergeDraftFields(base: CourseDraft, extra: CourseDraft | null): CourseDraft {
  if (!extra) return base;
  const badRadical = /[氵冫讠扌忄阝纟灬]/;
  const baseNameOk = isCourseNameLike(base.name) && !LOCATION_IN_NAME.test(base.name);
  const extraNameOk = isCourseNameLike(extra.name) && !LOCATION_IN_NAME.test(extra.name);
  if (
    extraNameOk &&
    (!baseNameOk ||
      badRadical.test(base.name) ||
      (extra.name.length > base.name.length && extra.name.startsWith(base.name)))
  ) {
    base.name = extra.name;
  }

  const roomOf = (location: string): string =>
    location.match(/([A-Za-z]?\d{3,5}[A-Za-z]?)$/)?.[1] ?? '';
  const baseLocation = base.location ?? '';
  const extraLocation = extra.location ?? '';
  const baseClean = isCleanLocation(baseLocation);
  const extraClean = isCleanLocation(extraLocation);
  if (!baseLocation && extraLocation) {
    base.location = extraLocation;
  } else if (extraClean && !baseClean) {
    base.location = extraLocation;
  } else if (extraClean && baseClean && extraLocation !== baseLocation) {
    const baseRoom = roomOf(baseLocation);
    const extraRoom = roomOf(extraLocation);
    if (extraLocation.startsWith(baseLocation) && extraLocation.length > baseLocation.length) {
      base.location = extraLocation;
    } else if (baseRoom && extraRoom && baseRoom === extraRoom) {
      // 同一房间号时全图版本通常更可靠（示例路一号楼 → 二号楼）
      base.location = extraLocation;
    }
  }
  if (!base.teacher && extra.teacher) base.teacher = extra.teacher;
  if (!base.raw) base.raw = extra.raw;
  return base;
}

/** 同名/前缀相同 + 同地点只保留一条（名称取更完整的），不同地点/时段的同一门课保留多条 */
export function mergeDrafts(drafts: CourseDraft[]): CourseDraft[] {
  const out: CourseDraft[] = [];
  for (const draft of drafts) {
    const existing = out.find((item) => {
      if (item.location !== draft.location) return false;
      if (
        !(
          item.name === draft.name ||
          item.name.startsWith(draft.name) ||
          draft.name.startsWith(item.name)
        )
      ) {
        return false;
      }
      // 同一门课一周上多次（周一/周四线性代数）必须保留：
      // 只有「同一天 + 同一节」或「星期/节次尚未识别」才视为重复。
      const sameWeekday =
        item.weekday === null || draft.weekday === null || item.weekday === draft.weekday;
      const sameStart =
        item.startSection === null ||
        draft.startSection === null ||
        item.startSection === draft.startSection;
      return sameWeekday && sameStart;
    });
    if (existing) {
      if (draft.name.length > existing.name.length) {
        existing.name = draft.name;
        existing.raw = draft.raw;
      }
      continue;
    }
    out.push(draft);
  }
  return out;
}
// ---------- 课程名纠错（OCR 轻度错字 → 标准课程名） ----------

/**
 * 常见大学课程名，用作纠错参照。
 * 只在高相似度时替换，不改变明显不同的自定义课程名。
 */
const COMMON_COURSE_NAMES = [
  '高等数学', '线性代数', '概率论与数理统计', '复变函数', '数学分析', '离散数学',
  '财务管理', '大学体育', '公司治理', '大学高阶英语I',
  '统计学原理', '经济法', '中级财务会计',
  '大学物理', '大学物理实验', '大学化学', '物理化学', '有机化学', '无机化学',
  '大学英语', '雅思英语', '学术英语', '英语读写', '科技英语阅读',
  '计算方法', '工程材料学', '工程力学',
  '毛泽东思想和中国特色社会主义理论体系概论', '习近平新时代中国特色社会主义思想概论',
  '马克思主义基本原理', '思想道德与法治', '中国近现代史纲要', '形势与政策',
  '体育', '军事理论', '心理健康教育', '大学生职业生涯规划',
  '大学计算机基础', '程序设计基础', 'C语言程序设计', '数据结构', '算法设计与分析',
  '操作系统', '计算机网络', '数据库原理', '软件工程', '编译原理',
  '信号与系统', '数字信号处理', '通信原理', '电路分析基础', '模拟电子技术',
  '数字电子技术', '电磁场与电磁波', '单片机原理', '自动控制原理', '嵌入式系统',
  '工程制图', '机械设计基础', '机械原理', '理论力学', '材料力学', '工程力学',
  '电工电子技术', '电气控制技术', '人工智能导论', '机器学习', '深度学习',
  '计算机视觉', '具身智能导论', '互联网创新与创业', '创新创业基础',
  '经济学原理', '管理学原理', '会计学原理', '统计学', '心理学基础', '社会学概论', '法学概论',
];

/** 去掉标点/括号后用于相似度比较的键 */
function nameKey(text: string): string {
  return text
    .replace(/[（(][^)）]*[)）]/g, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '')
    .toLowerCase();
}

/** 字符多重集相似度（Dice）：对 OCR 的「多字/少字/字序错乱」比逐位编辑距离更宽容 */
function bagSimilarity(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of a) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let overlap = 0;
  for (const ch of b) {
    const n = counts.get(ch) ?? 0;
    if (n > 0) {
      overlap += 1;
      counts.set(ch, n - 1);
    }
  }
  return (2 * overlap) / (a.length + b.length);
}

/** 括号后缀里的 OCR 混淆归一：chi_sim 常把「甲」识成「FA」 */
function normalizeCourseSuffix(suffix: string): string {
  return suffix.replace(/[(（]\s*F\s*A\s*[)）]/gi, '(甲)');
}

/** 拆出末尾括号后缀（如 (H)/(甲)） */
function splitCourseSuffix(text: string): { base: string; suffix: string } {
  const match = text.match(/^(.*?)([（(][^)）]{1,4}[)）])\s*$/);
  if (!match) return { base: text, suffix: '' };
  return { base: match[1], suffix: normalizeCourseSuffix(match[2]) };
}

/** 末尾课程编号（大学物理2 / 大学物理实验A2），纠错后要原样保留 */
function trailingCourseTag(base: string): string {
  const match = base.match(/[A-Za-z0-9]+$/);
  if (!match) return '';
  const tag = match[0];
  // 罗马数字级别（I/II/III/IV…）要保留，例如「形势与政策III」
  if (/^(?:I{1,3}|IV|V|VI{0,3}|IX|X)$/i.test(tag)) return tag;
  // 只保留 1 位数字或 1-2 位带字母的编号；「12」这类跑进名称的行号是 OCR 噪声
  return tag.length <= 2 && (/[A-Za-z]/.test(tag) || /^\d$/.test(tag)) ? tag : '';
}

function bestDictionaryMatch(
  key: string,
  dictionary: readonly string[],
): { name: string; score: number } {
  let best = '';
  let bestScore = 0;
  for (const entry of dictionary) {
    const candidate = entry.trim();
    if (!candidate) continue;
    const candidateKey = nameKey(candidate);
    if (!candidateKey || Math.abs(candidateKey.length - key.length) > 5) continue;
    const score = bagSimilarity(key, candidateKey);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return { name: best, score: bestScore };
}

/**
 * 把 OCR 轻度错字纠正成标准课程名：例如「信和号与系统」→「信号与系统」、
 * 「械设计基础底」→「机械设计基础」、「大物理学2(H)」→「大学物理2(H)」。
 * 只在与词典高相似（≥0.8）时替换；括号后缀与课程编号保留。
 *
 * @param known 当前学期已有课程名，作为额外参照（静态词典未命中时才用，避免脏数据反向污染）
 */
export function correctCourseName(raw: string, known: readonly string[] = []): string {
  const text = raw.trim();
  if (text.length < 2) return text;
  const { base, suffix } = splitCourseSuffix(text);
  const tag = trailingCourseTag(base);
  const core = tag ? base.slice(0, base.length - tag.length) : base;
  const key = nameKey(core);
  if (key.length < 2) return text;

  let match = bestDictionaryMatch(key, COMMON_COURSE_NAMES);
  if (match.score < 0.8 && known.length > 0) {
    match = bestDictionaryMatch(key, known);
  }
  if (match.score < 0.8 || !match.name) return text;

  const bestKey = nameKey(match.name);
  // 名称本来就对：保留原有编号/括号格式，仅归一括号里的 OCR 混淆
  if (bestKey === key) return `${base}${suffix}`;
  // 输入比标准名更具体（如「大学生心理健康教育」包含「心理健康教育」）：
  // 不能截短成标准短名；OCR 漏字时 key 不会包含 bestKey，仍走补全
  if (key.length > bestKey.length && key.includes(bestKey)) return text;
  // 标准名本身已带后缀（如「大学高阶英语I」）时不要重复追加
  const keepTag = tag && !match.name.endsWith(tag) ? tag : '';
  return `${match.name}${keepTag}${suffix}`;
}

/** 对一批课程候选统一纠错（不改变已正确/自定义的名称） */
export function applyCourseNameCorrections<T extends { name: string }>(
  items: readonly T[],
  known: readonly string[] = [],
): T[] {
  return items.map((item) => {
    const name = correctCourseName(item.name, known);
    return name === item.name ? item : { ...item, name };
  });
}