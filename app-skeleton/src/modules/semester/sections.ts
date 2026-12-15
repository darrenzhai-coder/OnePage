// B3 · 作息表换算内核（纯函数）
//
// 规格（F3）：第 1–12 节起止时刻，默认 08:00 起、45 分钟/节、课间 10 分钟，可改。
// 只填节次时按作息表换算时间块 —— 所以这里是整个课表模块的地基，必须能单测。

export type PeriodKey = 'morning' | 'afternoon' | 'evening';

export interface PeriodBreak {
  /** 本时段第几节后（1 起） */
  afterSection: number;
  /** 额外休息分钟（在常规课间之外） */
  minutes: number;
}

export interface PeriodConfig {
  key: PeriodKey;
  /** 该时段开始时刻，HH:mm */
  startTime: string;
  /** 每节时长（分钟） */
  lessonMinutes: number;
  /** 常规课间（分钟） */
  breakMinutes: number;
  /** 该时段节数；0 = 关闭该时段 */
  sectionCount: number;
  /** 大课间：第 N 节后额外休息 X 分钟，可多条 */
  extraBreaks: PeriodBreak[];
}

export interface ScheduleConfig {
  /** 第 1 节的开始时刻，HH:mm */
  firstStartTime: string;
  /** 每节课时长（分钟） */
  lessonMinutes: number;
  /** 课间休息（分钟） */
  breakMinutes: number;
  /** 总节数，大学常见 10–13 节 */
  sectionCount: number;
  /**
   * 截图识别出的逐节时间（含午休/晚休等不规则间隔）。
   * 存在时 buildSectionSlots 优先使用它；手动修改统一作息参数后会被清空。
   */
  sectionTimes?: SectionSlot[];
  /** 手动编辑器的上午/下午/晚上配置（仅用于回显，实际时间以 sectionTimes 为准） */
  periods?: PeriodConfig[];
  /** true = 用户手动保存过作息；后续截图识别不自动覆盖，除非点“使用识别结果” */
  manualOverride?: boolean;
}

export const DEFAULT_SCHEDULE: ScheduleConfig = {
  firstStartTime: '08:00',
  lessonMinutes: 45,
  breakMinutes: 10,
  sectionCount: 12,
};

export interface SectionSlot {
  section: number;
  /** HH:mm */
  start: string;
  /** HH:mm */
  end: string;
}

export function minutesFromHHmm(hhmm: string): number | null {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** 分钟数 → HH:mm；超过 24 小时按 24 取模（不出现 25:30 这种显示）。 */
export function hhmmFromMinutes(total: number): string {
  const wrapped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/**
 * 规整作息配置。表单里什么都能填，这里统一兜住，
 * 保证 buildSectionSlots 永远返回可用结果而不是抛异常。
 */
export function normalizeSchedule(input: Partial<ScheduleConfig>): ScheduleConfig {
  const start = minutesFromHHmm(input.firstStartTime ?? '');
  const base: ScheduleConfig = {
    firstStartTime: start === null ? DEFAULT_SCHEDULE.firstStartTime : hhmmFromMinutes(start),
    lessonMinutes: clamp(input.lessonMinutes ?? DEFAULT_SCHEDULE.lessonMinutes, 20, 120),
    breakMinutes: clamp(input.breakMinutes ?? DEFAULT_SCHEDULE.breakMinutes, 0, 60),
    sectionCount: clamp(input.sectionCount ?? DEFAULT_SCHEDULE.sectionCount, 1, 20),
  };

  // 逐节时间：只接受合法的 HH:mm 且结束晚于开始；重新按出现顺序编号
  const rawSlots = Array.isArray(input.sectionTimes) ? input.sectionTimes : [];
  const sectionTimes: SectionSlot[] = [];
  for (const slot of rawSlots.slice(0, 20)) {
    const slotStart = minutesFromHHmm(slot?.start ?? '');
    const slotEnd = minutesFromHHmm(slot?.end ?? '');
    if (slotStart === null || slotEnd === null || slotEnd <= slotStart) continue;
    sectionTimes.push({
      section: sectionTimes.length + 1,
      start: hhmmFromMinutes(slotStart),
      end: hhmmFromMinutes(slotEnd),
    });
  }
  // 手动编辑器三段配置：只做结构校验，实际节次时间仍以 sectionTimes 为准
  const rawPeriods = Array.isArray(input.periods) ? input.periods : [];
  const periods: PeriodConfig[] = rawPeriods.slice(0, 3).map((period, index) => {
    const key = (['morning', 'afternoon', 'evening'] as const)[index];
    const fallbackStart = ['08:00', '13:30', '18:30'][index];
    const start = minutesFromHHmm(period?.startTime ?? '');
    const extraBreaks = Array.isArray(period?.extraBreaks)
      ? period.extraBreaks
          .filter((item) => Number.isFinite(item?.afterSection) && Number.isFinite(item?.minutes))
          .map((item) => ({
            afterSection: clamp(item.afterSection, 1, 20),
            minutes: clamp(item.minutes, 1, 120),
          }))
      : [];
    return {
      key,
      startTime: start === null ? fallbackStart : hhmmFromMinutes(start),
      lessonMinutes: clamp(period?.lessonMinutes ?? 45, 20, 120),
      breakMinutes: clamp(period?.breakMinutes ?? 10, 0, 60),
      sectionCount: clamp(period?.sectionCount ?? [5, 4, 3][index], 0, 20),
      extraBreaks,
    };
  });

  return {
    ...base,
    ...(sectionTimes.length > 0 ? { sectionCount: sectionTimes.length, sectionTimes } : {}),
    ...(periods.length > 0 ? { periods } : {}),
    ...(input.manualOverride === true ? { manualOverride: true } : {}),
  };
}

/** 生成 1..sectionCount 的节次时刻表。 */
export function buildSectionSlots(config: Partial<ScheduleConfig> = {}): SectionSlot[] {
  const c = normalizeSchedule(config);
  // 截图识别的逐节时间优先（能表达午休/晚休等不规则间隔）
  if (c.sectionTimes && c.sectionTimes.length > 0) return c.sectionTimes;
  const first = minutesFromHHmm(c.firstStartTime) ?? 480;
  const step = c.lessonMinutes + c.breakMinutes;

  const slots: SectionSlot[] = [];
  for (let i = 0; i < c.sectionCount; i += 1) {
    const start = first + i * step;
    slots.push({
      section: i + 1,
      start: hhmmFromMinutes(start),
      end: hhmmFromMinutes(start + c.lessonMinutes),
    });
  }
  return slots;
}

/** 节次区间 → 时间块（含首尾）；节次越界时夹到有效范围内。 */
export function sectionRangeToBlock(
  startSection: number,
  endSection: number,
  config: Partial<ScheduleConfig> = {},
): { start: string; end: string; startSection: number; endSection: number } | null {
  const slots = buildSectionSlots(config);
  if (slots.length === 0) return null;

  const lo = Math.min(startSection, endSection);
  const hi = Math.max(startSection, endSection);
  if (hi < 1 || lo > slots.length) return null;

  const first = slots[Math.max(1, lo) - 1];
  const last = slots[Math.min(slots.length, hi) - 1];
  return { start: first.start, end: last.end, startSection: first.section, endSection: last.section };
}

/** 两节课之间是否重叠（用于新建课程时的冲突提示，规格 F3「冲突提示」）。 */
export function sectionsOverlap(
  a: { startSection: number; endSection: number },
  b: { startSection: number; endSection: number },
): boolean {
  const aLo = Math.min(a.startSection, a.endSection);
  const aHi = Math.max(a.startSection, a.endSection);
  const bLo = Math.min(b.startSection, b.endSection);
  const bHi = Math.max(b.startSection, b.endSection);
  return aLo <= bHi && bLo <= aHi;
}

/** 开始到结束的分钟数（写进任务的 planMinutes）。 */
export function durationMinutes(start: string, end: string): number {
  const s = minutesFromHHmm(start);
  const e = minutesFromHHmm(end);
  if (s === null || e === null) return 0;
  return Math.max(0, e - s);
}
