// 上午 / 下午 / 晚上三段式作息生成与反推（纯函数）
//
// 用户口径：
// - 每段独立设置：开始时间、每节时长、节数、常规课间；
// - 大课间按「第 N 节后额外休息 X 分钟」表示，可多条；
// - 生成逐节时间时，今天上午结束后，下午从下午的开始时间重新起算（午休自动由两段之间的空档表达）。
//
// 生成的 sectionTimes 是实际权威数据；periods 只用于手动编辑器回显。

import {
  buildSectionSlots,
  hhmmFromMinutes,
  minutesFromHHmm,
  normalizeSchedule,
  type PeriodConfig,
  type PeriodKey,
  type ScheduleConfig,
  type SectionSlot,
} from './sections';

export const PERIOD_LABELS: Record<PeriodKey, string> = {
  morning: '上午',
  afternoon: '下午',
  evening: '晚上',
};

export const DEFAULT_PERIOD_COUNTS = [5, 4, 3] as const;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)];
}

function slotMinutes(slot: SectionSlot): { start: number; end: number } | null {
  const start = minutesFromHHmm(slot.start);
  const end = minutesFromHHmm(slot.end);
  if (start === null || end === null || end <= start) return null;
  return { start, end };
}

/** 默认三段配置：5 / 4 / 3，开始时间取自当前作息或 08:00 / 13:30 / 18:30。 */
export function defaultPeriods(config: Partial<ScheduleConfig> = {}): PeriodConfig[] {
  const normalized = normalizeSchedule(config);
  const slots = normalized.sectionTimes && normalized.sectionTimes.length > 0
    ? normalized.sectionTimes
    : buildSectionSlots(normalized);
  const total = slots.length;
  const storedCounts =
    config.periods && config.periods.length === 3
      ? config.periods.map((period) => Math.max(0, period.sectionCount))
      : [...DEFAULT_PERIOD_COUNTS];
  const counts = [
    Math.min(storedCounts[0] ?? DEFAULT_PERIOD_COUNTS[0], total),
    0,
    0,
  ];
  counts[1] = Math.min(
    storedCounts[1] ?? DEFAULT_PERIOD_COUNTS[1],
    Math.max(0, total - counts[0]),
  );
  counts[2] = Math.max(0, total - counts[0] - counts[1]);
  const fallbackStarts = ['08:00', '13:30', '18:30'];
  const result: PeriodConfig[] = [];
  let offset = 0;
  (['morning', 'afternoon', 'evening'] as PeriodKey[]).forEach((key, index) => {
    const group = slots.slice(offset, offset + counts[index]);
    const lessonMinutes = group.length > 0
      ? Math.round(median(group.map((slot) => {
          const m = slotMinutes(slot);
          return m ? m.end - m.start : 45;
        })))
      : 45;
    const gaps: number[] = [];
    for (let i = 1; i < group.length; i += 1) {
      const prev = slotMinutes(group[i - 1]);
      const current = slotMinutes(group[i]);
      if (prev && current) gaps.push(current.start - prev.end);
    }
    const smallGaps = gaps.filter((gap) => gap >= 0 && gap <= 30);
    const breakMinutes = smallGaps.length > 0 ? Math.round(median(smallGaps)) : 10;
    // 大课间 minutes 是「替代常规课间后的总休息时长」，不是额外叠加；
    // 只有明显大于常规课间的那一处才写进大课间（例如常规 5、实际间隔 10 → 大课间 10）。
    const extraBreaks = gaps
      .map((gap, i) => ({ afterSection: i + 1, minutes: gap }))
      .filter((item) => item.minutes > breakMinutes && item.minutes <= 120);
    result.push({
      key,
      startTime: group[0]?.start ?? fallbackStarts[index],
      lessonMinutes,
      breakMinutes,
      sectionCount: counts[index],
      extraBreaks,
    });
    offset += counts[index];
  });
  return result;
}

/**
 * 从当前作息还原三段配置：
 * 1) 保存过 periods 就优先用它；
 * 2) 否则按 5/4/3 切开逐节时间，反推每段开始时间、时长、常规课间和大课间。
 */
export function periodsFromSchedule(config: Partial<ScheduleConfig>): PeriodConfig[] {
  const normalized = normalizeSchedule(config);
  // 有逐节时间时以它为准反推，避免旧版「额外叠加」的大课间配置继续把 5+10 显示成 15。
  if (normalized.sectionTimes && normalized.sectionTimes.length >= 4) {
    return defaultPeriods(normalized);
  }
  if (normalized.periods && normalized.periods.length === 3) return normalized.periods;
  return defaultPeriods(normalized);
}

/** 三段配置 → 逐节起止时间。关闭的时段（节数 0）跳过。 */
export function periodsToSectionTimes(periods: PeriodConfig[]): SectionSlot[] {
  const slots: SectionSlot[] = [];
  for (const period of periods) {
    if (period.sectionCount <= 0) continue;
    const start = minutesFromHHmm(period.startTime);
    if (start === null) continue;
    let current = start;
    for (let i = 0; i < period.sectionCount; i += 1) {
      const end = current + period.lessonMinutes;
      slots.push({
        section: slots.length + 1,
        start: hhmmFromMinutes(current),
        end: hhmmFromMinutes(end),
      });
      current = end;
      if (i < period.sectionCount - 1) {
        // 大课间是总时长：有配置时直接用它，不再叠加常规课间
        const extra = period.extraBreaks
          .filter((item) => item.afterSection === i + 1)
          .reduce((sum, item) => sum + item.minutes, 0);
        current += extra > 0 ? extra : period.breakMinutes;
      }
    }
  }
  return slots;
}

/**
 * 三段配置 → 完整 ScheduleConfig（写入作息表用）。
 * 返回 null 表示所有时段都被关闭。
 */
export function periodsToSchedule(
  base: Partial<ScheduleConfig>,
  periods: PeriodConfig[],
): ScheduleConfig | null {
  const slots = periodsToSectionTimes(periods);
  if (slots.length === 0) return null;
  const firstPeriod = periods.find((period) => period.sectionCount > 0);
  if (!firstPeriod) return null;
  return normalizeSchedule({
    ...base,
    firstStartTime: slots[0].start,
    lessonMinutes: firstPeriod.lessonMinutes,
    breakMinutes: firstPeriod.breakMinutes,
    sectionCount: slots.length,
    sectionTimes: slots,
    periods,
    manualOverride: true,
  });
}

/** 校验手动配置；返回可读错误，null = 合法。 */
export function validatePeriods(periods: PeriodConfig[]): string | null {
  if (periods.every((period) => period.sectionCount <= 0)) {
    return '至少保留一个时段（上午/下午/晚上）的课';
  }
  let previousEnd = -1;
  let previousLabel = '';
  for (const period of periods) {
    if (period.sectionCount <= 0) continue;
    const label = PERIOD_LABELS[period.key];
    const start = minutesFromHHmm(period.startTime);
    if (start === null) return `${label}的开始时间不合法`;
    if (period.lessonMinutes < 20 || period.lessonMinutes > 120) {
      return `${label}每节时长应在 20–120 分钟`;
    }
    if (period.breakMinutes < 0 || period.breakMinutes > 60) {
      return `${label}常规课间应在 0–60 分钟`;
    }
    if (period.sectionCount > 8) return `${label}节数暂不支持超过 8 节`;
    for (const item of period.extraBreaks) {
      if (item.afterSection < 1 || item.afterSection >= period.sectionCount) {
        return `${label}大课间应放在第 1–${period.sectionCount - 1} 节之后`;
      }
      if (item.minutes < 1 || item.minutes > 120) {
        return `${label}大课间时长应在 1–120 分钟`;
      }
    }
    // 大课间是总时长：有配置时替代常规课间，不再相加
    let totalBreaks = 0;
    for (let i = 1; i < period.sectionCount; i += 1) {
      const big = period.extraBreaks
        .filter((item) => item.afterSection === i)
        .reduce((sum, item) => sum + Math.max(0, item.minutes), 0);
      totalBreaks += big > 0 ? big : period.breakMinutes;
    }
    const end = start + period.sectionCount * period.lessonMinutes + totalBreaks;
    if (previousEnd >= 0 && start < previousEnd) {
      return `${label}开始时间早于${previousLabel}结束时间`;
    }
    previousEnd = end;
    previousLabel = label;
  }
  return null;
}