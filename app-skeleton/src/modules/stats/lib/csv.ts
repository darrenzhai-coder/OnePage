// 周报 CSV 导出（UTF-8 带 BOM，Excel 直接双击可读；Csv 文本一律 CRLF）。
// 设计约束：导出 = 可回读。build* / parse* 互为逆操作，单测直接断言「回读一致」。
import type { ISODate } from '@contracts/types';
import { compareISODate, diffInDays, isWithin, timestampToDate, type WeekWindow } from './dates';
import {
  MIN_MEASURED_TASKS,
  activeTasks,
  computeDataQuality,
  computeWeekCompletion,
  isDone,
  type StatsTask,
  type TaskTypeInfo,
} from './metrics';
import { computeTypeDuration } from './duration';

export const CSV_BOM = '\uFEFF';
export const CSV_NEWLINE = '\r\n';

export const WEEKLY_TASK_HEADER = [
  '周起始日',
  '周结束日',
  '任务ID',
  '任务标题',
  '任务类型',
  '方向',
  '状态',
  '截止日期',
  '计划时长(分钟)',
  '投入权重',
  '加权时长(分钟)',
  '是否本周截止',
  '是否完成',
  '是否逾期',
  '逾期天数',
  '创建日期',
] as const;

export type WeeklyTaskHeaderCell = (typeof WEEKLY_TASK_HEADER)[number];

export const WEEKLY_SUMMARY_HEADER = ['指标', '值', '说明'] as const;

export interface WeeklyTaskRow {
  weekStart: ISODate;
  weekEnd: ISODate;
  taskId: string;
  title: string;
  typeName: string;
  direction: string;
  status: string;
  dueDate: string;
  planMinutes: string;
  weight: string;
  weightedMinutes: string;
  dueThisWeek: string;
  done: string;
  overdue: string;
  daysOverdue: string;
  createdAt: string;
}

export interface WeeklySummaryRow {
  label: string;
  value: string;
  note: string;
}

const YES = '是';
const NO = '否';

/** 单元格转义：含分隔符、引号、换行或首尾空格时用双引号包裹，内部引号翻倍。 */
export function escapeCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'boolean' ? (value ? YES : NO) : String(value);
  if (text === '') return '';
  const needsQuote = /[",\r\n]/.test(text) || text !== text.trim();
  if (!needsQuote) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsvText(
  rows: readonly (readonly (string | number | boolean | null | undefined)[])[],
  options: { bom?: boolean } = {},
): string {
  const body = rows
    .map((row) => row.map((cell) => escapeCell(cell)).join(','))
    .join(CSV_NEWLINE);
  const withBom = options.bom !== false;
  return `${withBom ? CSV_BOM : ''}${body}${CSV_NEWLINE}`;
}

/** 解析 CSV 文本（容忍 BOM、CRLF/LF、引号内的逗号与换行）。 */
export function parseCsvText(text: string): string[][] {
  const input = text.startsWith(CSV_BOM) ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let index = 0;

  const pushField = (): void => {
    row.push(field);
    field = '';
  };
  const pushRow = (): void => {
    pushField();
    rows.push(row);
    row = [];
  };

  while (index < input.length) {
    const char = input[index] as string;
    if (inQuotes) {
      if (char === '"') {
        const next = input[index + 1];
        if (next === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
        index += 1;
        continue;
      }
      field += char;
      index += 1;
      continue;
    }
    if (char === '"' && field === '') {
      inQuotes = true;
      index += 1;
      continue;
    }
    if (char === ',') {
      pushField();
      index += 1;
      continue;
    }
    if (char === '\r') {
      if (input[index + 1] === '\n') index += 1;
      pushRow();
      index += 1;
      continue;
    }
    if (char === '\n') {
      pushRow();
      index += 1;
      continue;
    }
    field += char;
    index += 1;
  }

  if (field !== '' || row.length > 0) pushRow();
  // 去掉文末空行
  while (rows.length > 0 && rows[rows.length - 1]?.every((cell) => cell === '')) rows.pop();
  return rows;
}

function cellMap(header: readonly string[], row: readonly string[]): Map<string, string> {
  const map = new Map<string, string>();
  header.forEach((name, index) => {
    map.set(name, row[index] ?? '');
  });
  return map;
}

function rowValues(row: WeeklyTaskRow): (string | number)[] {
  return [
    row.weekStart,
    row.weekEnd,
    row.taskId,
    row.title,
    row.typeName,
    row.direction,
    row.status,
    row.dueDate,
    row.planMinutes,
    row.weight,
    row.weightedMinutes,
    row.dueThisWeek,
    row.done,
    row.overdue,
    row.daysOverdue,
    row.createdAt,
  ];
}

export interface WeeklyTaskCsvOptions {
  week: WeekWindow;
  today: ISODate;
  taskTypes?: readonly TaskTypeInfo[];
}

/** 周报任务明细：本周截止 + 本周新增 + 当前逾期（去重后按截止日排序）。 */
export function buildWeeklyTaskRows(
  tasks: readonly StatsTask[],
  options: WeeklyTaskCsvOptions,
): WeeklyTaskRow[] {
  const typeById = new Map((options.taskTypes ?? []).map((type) => [type.id, type]));
  const selected = activeTasks(tasks).filter((task) => {
    const due = task.dueDate;
    const created = timestampToDate(task.createdAt);
    const dueThisWeek = due ? isWithin(due, options.week) : false;
    const createdThisWeek = created ? isWithin(created, options.week) : false;
    const overdue = due ? compareISODate(due, options.today) < 0 && !isDone(task) : false;
    return dueThisWeek || createdThisWeek || overdue;
  });

  return selected
    .map((task) => {
      const due = task.dueDate;
      const created = timestampToDate(task.createdAt) ?? '';
      const done = isDone(task);
      const overdue = due ? compareISODate(due, options.today) < 0 && !done : false;
      const planMinutes =
        typeof task.planMinutes === 'number' && Number.isFinite(task.planMinutes)
          ? task.planMinutes
          : '';
      const weight = Number.isFinite(task.weight) ? task.weight : 1;
      const weighted =
        planMinutes === '' ? '' : Math.round(planMinutes * weight * 100) / 100;
      return {
        weekStart: options.week.start,
        weekEnd: options.week.end,
        taskId: task.id,
        title: task.title,
        typeName: typeById.get(task.typeId)?.name ?? '未知类型',
        direction: task.direction ?? '未标注',
        status: task.status,
        dueDate: due ?? '',
        planMinutes: planMinutes === '' ? '' : String(planMinutes),
        weight: String(weight),
        weightedMinutes: weighted === '' ? '' : String(weighted),
        dueThisWeek: due && isWithin(due, options.week) ? YES : NO,
        done: done ? YES : NO,
        overdue: overdue ? YES : NO,
        daysOverdue: overdue && due ? String(diffInDays(due, options.today)) : '0',
        createdAt: created,
      } satisfies WeeklyTaskRow;
    })
    .sort((a, b) => {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
        return compareISODate(a.dueDate, b.dueDate);
      }
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return a.title.localeCompare(b.title, 'zh-Hans-CN');
    });
}

export function buildWeeklyTaskCsv(
  tasks: readonly StatsTask[],
  options: WeeklyTaskCsvOptions,
): string {
  const rows = buildWeeklyTaskRows(tasks, options);
  return toCsvText([
    [...WEEKLY_TASK_HEADER],
    ...rows.map((row) => [...rowValues(row)]),
  ]);
}

export function buildWeeklySummaryRows(
  tasks: readonly StatsTask[],
  options: WeeklyTaskCsvOptions,
): WeeklySummaryRow[] {
  const week = computeWeekCompletion(tasks, options.week, options.today);
  const quality = computeDataQuality(tasks, options.taskTypes ?? []);
  const duration = computeTypeDuration(tasks, options.taskTypes ?? []);
  const percent = (value: number | null): string =>
    value === null ? '数据不足' : (value * 100).toFixed(1);

  return [
    {
      label: '周起始日',
      value: options.week.start,
      note: '本地日期 YYYY-MM-DD',
    },
    {
      label: '周结束日',
      value: options.week.end,
      note: '本地日期 YYYY-MM-DD',
    },
    {
      label: '本周截止任务数',
      value: String(week.dueCount),
      note: '本周完成率分母',
    },
    {
      label: '本周完成数',
      value: String(week.completedCount),
      note: '本周截止任务中状态为已完成的数量',
    },
    {
      label: '本周完成率(%)',
      value: percent(week.completionRate),
      note: '本周完成数 / 本周截止任务数',
    },
    {
      label: '本周新增任务数',
      value: String(week.createdCount),
      note: '按创建日期所在周计',
    },
    {
      label: '本周逾期数',
      value: String(week.overdueCount),
      note: '本周截止且当前仍未完成',
    },
    {
      label: '本周逾期率(%)',
      value: percent(week.overdueRate),
      note: '按当前状态回算（无 completedAt 字段）',
    },
    {
      label: '当前逾期总数',
      value: String(
        activeTasks(tasks).filter((task) => {
          if (!task.dueDate || isDone(task)) return false;
          return compareISODate(task.dueDate, options.today) < 0;
        }).length,
      ),
      note: '截止日早于今天且未完成',
    },
    {
      label: '计划时长合计(分钟)',
      value: String(Math.round(duration.measuredMinutes)),
      note: 'Σ(计划时长 × 投入权重)，只含真实填写值',
    },
    {
      label: '估算时长合计(分钟)',
      value: String(Math.round(duration.estimatedMinutes)),
      note: '同类型中位数估算，仅展示、不计入占比',
    },
    {
      label: '未填时长任务数',
      value: String(quality.missingMinutes.count),
      note: '估算值不改变该计数',
    },
    {
      label: '未填时长占比(%)',
      value: percent(quality.missingMinutes.ratio),
      note: '未填计划时长任务数 / 任务总数',
    },
    {
      label: '未标注方向任务数',
      value: String(quality.missingDirection.count),
      note: '任务方向留空计数（F11.1 覆盖率）',
    },
    {
      label: '未标注方向占比(%)',
      value: percent(quality.missingDirection.ratio),
      note: '未标注方向任务数 / 任务总数',
    },
    {
      label: '数据不足',
      value: duration.hasEnoughData ? '否' : '是',
      note: `真实填写计划时长的任务少于 ${MIN_MEASURED_TASKS} 个时不出占比图`,
    },
  ];
}

export function buildWeeklySummaryCsv(
  tasks: readonly StatsTask[],
  options: WeeklyTaskCsvOptions,
): string {
  const rows = buildWeeklySummaryRows(tasks, options);
  return toCsvText([
    [...WEEKLY_SUMMARY_HEADER],
    ...rows.map((row) => [row.label, row.value, row.note]),
  ]);
}

/** 回读任务明细（带表头校验，字段缺失直接报错，避免静默丢数据）。 */
export function parseWeeklyTaskCsv(text: string): WeeklyTaskRow[] {
  const table = parseCsvText(text);
  const header = table[0];
  if (!header) return [];
  const expected = [...WEEKLY_TASK_HEADER];
  const normalizedHeader = header.map((name) => name.trim());
  expected.forEach((name, index) => {
    if (normalizedHeader[index] !== name) {
      throw new Error(`CSV 表头不匹配：第 ${index + 1} 列应为「${name}」，实际为「${String(header[index])}」`);
    }
  });

  return table.slice(1).map((row) => {
    const map = cellMap(expected, row);
    const read = (key: WeeklyTaskHeaderCell): string => map.get(key) ?? '';
    return {
      weekStart: read('周起始日'),
      weekEnd: read('周结束日'),
      taskId: read('任务ID'),
      title: read('任务标题'),
      typeName: read('任务类型'),
      direction: read('方向'),
      status: read('状态'),
      dueDate: read('截止日期'),
      planMinutes: read('计划时长(分钟)'),
      weight: read('投入权重'),
      weightedMinutes: read('加权时长(分钟)'),
      dueThisWeek: read('是否本周截止'),
      done: read('是否完成'),
      overdue: read('是否逾期'),
      daysOverdue: read('逾期天数'),
      createdAt: read('创建日期'),
    } satisfies WeeklyTaskRow;
  });
}

/** 回读汇总表（保持行序，值按字符串比较，便于断言）。 */
export function parseWeeklySummaryCsv(text: string): WeeklySummaryRow[] {
  const table = parseCsvText(text);
  const header = table[0];
  if (!header) return [];
  const expected = [...WEEKLY_SUMMARY_HEADER];
  header.forEach((name, index) => {
    if (name.trim() !== expected[index]) {
      throw new Error(`汇总 CSV 表头不匹配：第 ${index + 1} 列应为「${String(expected[index])}」`);
    }
  });
  return table.slice(1).map((row) => {
    const map = cellMap(expected, row);
    return {
      label: map.get('指标') ?? '',
      value: map.get('值') ?? '',
      note: map.get('说明') ?? '',
    };
  });
}

export function weeklyCsvFilename(kind: 'tasks' | 'summary', week: WeekWindow): string {
  return `周报-${week.start}_${week.end}-${kind === 'tasks' ? '任务明细' : '汇总'}.csv`;
}
