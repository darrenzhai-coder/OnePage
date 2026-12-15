// 日期工具（A1 / hhy）
// 约定（见 F2.1 与开发者任务书第 7 节「时间与时区」）：
//   - 数据库统一存「本地日期」ISO 字符串 YYYY-MM-DD，不混用 UTC；
//   - 时间戳 YYYY-MM-DDTHH:mm:ss 亦为本地时间；
//   - 所有函数不做时区换算，只用本地年月日。

/** YYYY-MM-DD */
export function toISODate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** YYYY-MM-DDTHH:mm:ss（本地） */
export function toISODateTime(d: Date): string {
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${toISODate(d)}T${hh}:${mi}:${ss}`;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isISODate(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO_DATE_RE.test(v)) return false;
  const d = parseISODate(v);
  return toISODate(d) === v;
}

/** 解析为本地零点。非法输入抛出，避免静默产生 Invalid Date 污染数据。 */
export function parseISODate(v: string): Date {
  const m = ISO_DATE_RE.exec(v);
  if (!m) throw new Error(`INVALID_ISO_DATE: ${v}`);
  const [y, mo, d] = v.split('-').map(Number);
  const date = new Date(y, mo - 1, d, 0, 0, 0, 0);
  if (Number.isNaN(date.getTime())) throw new Error(`INVALID_ISO_DATE: ${v}`);
  return date;
}

/** 本地零点 */
export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function addDays(iso: string, n: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** b - a，单位「天」；同一返回 0。用 UTC 归一避免夏令时造成的 ±1 小时误差。 */
export function diffDays(a: string, b: string): number {
  const da = parseISODate(a);
  const db = parseISODate(b);
  const ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate());
  const ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate());
  return Math.round((ub - ua) / 86_400_000);
}

/** 周一为一周起点（中国习惯） */
export function startOfWeek(iso: string): string {
  const d = parseISODate(iso);
  const dow = d.getDay(); // 0=周日
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + offset);
  return toISODate(d);
}

export function endOfWeek(iso: string): string {
  return addDays(startOfWeek(iso), 6);
}

export function startOfMonth(iso: string): string {
  const d = parseISODate(iso);
  return toISODate(new Date(d.getFullYear(), d.getMonth(), 1));
}

export function endOfMonth(iso: string): string {
  const d = parseISODate(iso);
  return toISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

export function minDate(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a <= b ? a : b;
}

export function maxDate(a: string | undefined, b: string | undefined): string | undefined {
  if (!a) return b;
  if (!b) return a;
  return a >= b ? a : b;
}

/** 把日期夹在 [lo, hi] 内 */
export function clampDate(v: string, lo?: string, hi?: string): string {
  let r = v;
  if (lo && r < lo) r = lo;
  if (hi && r > hi) r = hi;
  return r;
}

/** 星期中文简称，用于时间轴刻度 */
export const WEEKDAY_CN = ['日', '一', '二', '三', '四', '五', '六'] as const;

export function weekdayOf(iso: string): number {
  return parseISODate(iso).getDay();
}

/** 「今天」的本地日期；抽成函数便于测试注入 */
export function todayISO(now: Date = new Date()): string {
  return toISODate(now);
}

export function nowISODateTime(now: Date = new Date()): string {
  return toISODateTime(now);
}
