import { describe, expect, it } from 'vitest';
import {
  CSV_BOM,
  WEEKLY_SUMMARY_HEADER,
  WEEKLY_TASK_HEADER,
  buildWeeklySummaryCsv,
  buildWeeklyTaskCsv,
  buildWeeklyTaskRows,
  escapeCell,
  parseCsvText,
  parseWeeklySummaryCsv,
  parseWeeklyTaskCsv,
  toCsvText,
  weeklyCsvFilename,
} from '../../src/modules/stats/lib/csv';
import { weekWindow } from '../../src/modules/stats/lib/dates';
import type { StatsTask, TaskTypeInfo } from '../../src/modules/stats/lib/metrics';
import { TASK_TYPES, TODAY, makeTask } from '../fixtures/tasks';

const WEEK = weekWindow(TODAY);

const TASKS: StatsTask[] = [
  makeTask({
    id: 'c1',
    title: '含逗号, 的标题',
    dueDate: '2025-03-04',
    status: 'done',
    planMinutes: 90,
    direction: 'kaoyan',
    typeId: 'type-course',
  }),
  makeTask({
    id: 'c2',
    title: '带"引号"的标题',
    dueDate: '2025-03-06',
    status: 'in-progress',
    weight: 1.5,
    typeId: 'type-exam',
  }),
  makeTask({
    id: 'c3',
    title: '换行\n标题',
    dueDate: '2025-02-26',
    status: 'not-started',
    planMinutes: 45,
    direction: 'abroad',
    typeId: 'type-course',
  }),
  makeTask({ id: 'c4', title: '下周任务', dueDate: '2025-03-20' }),
  makeTask({ id: 'c5', title: '已删除任务', dueDate: '2025-03-04', deletedAt: '2025-03-01T00:00:00' }),
];

const OPTIONS = { week: WEEK, today: TODAY, taskTypes: TASK_TYPES };

describe('单元格转义', () => {
  it('只在必要时加引号', () => {
    expect(escapeCell('普通文本')).toBe('普通文本');
    expect(escapeCell('')).toBe('');
    expect(escapeCell(null)).toBe('');
    expect(escapeCell(undefined)).toBe('');
    expect(escapeCell(12)).toBe('12');
    expect(escapeCell(true)).toBe('是');
    expect(escapeCell(false)).toBe('否');
  });

  it('逗号、引号、换行、首尾空格都要加引号并加倍内部引号', () => {
    expect(escapeCell('a,b')).toBe('"a,b"');
    expect(escapeCell('say "hi"')).toBe('"say ""hi"""');
    expect(escapeCell('line1\nline2')).toBe('"line1\nline2"');
    expect(escapeCell(' padded ')).toBe('" padded "');
  });
});

describe('CSV 文本', () => {
  it('带 BOM、使用 CRLF 换行（Excel 友好）', () => {
    const text = toCsvText([['a', 'b'], ['1', '2']]);
    expect(text.startsWith(CSV_BOM)).toBe(true);
    expect(text).toBe(`${CSV_BOM}a,b\r\n1,2\r\n`);
  });

  it('parseCsvText 能吃掉引号内的逗号、引号与换行', () => {
    const text = 'a,"b,c","d""e"\r\n"multi\nline",2,3\n';
    expect(parseCsvText(text)).toEqual([
      ['a', 'b,c', 'd"e'],
      ['multi\nline', '2', '3'],
    ]);
  });

  it('parseCsvText 忽略 BOM 与结尾空行', () => {
    expect(parseCsvText(`${CSV_BOM}x,y\r\n`)).toEqual([['x', 'y']]);
    expect(parseCsvText('')).toEqual([]);
  });
});

describe('周报任务明细 CSV', () => {
  it('只导出本周截止、本周新增与当前逾期任务，已删除任务不导出', () => {
    const rows = buildWeeklyTaskRows(TASKS, OPTIONS);
    expect(rows.map((row) => row.taskId)).toEqual(['c3', 'c1', 'c2']); // 按截止日升序
  });

  it('字段与标记正确', () => {
    const rows = buildWeeklyTaskRows(TASKS, OPTIONS);
    const completed = rows.find((row) => row.taskId === 'c1');
    expect(completed?.done).toBe('是');
    expect(completed?.overdue).toBe('否');
    expect(completed?.planMinutes).toBe('90');
    expect(completed?.weightedMinutes).toBe('90');
    expect(completed?.typeName).toBe('课程作业');
    expect(completed?.direction).toBe('kaoyan');

    const overdue = rows.find((row) => row.taskId === 'c3');
    expect(overdue?.overdue).toBe('是');
    expect(overdue?.daysOverdue).toBe('7');

    const noMinutes = rows.find((row) => row.taskId === 'c2');
    expect(noMinutes?.planMinutes).toBe('');
    expect(noMinutes?.weightedMinutes).toBe('');
    expect(noMinutes?.weight).toBe('1.5');
    expect(noMinutes?.direction).toBe('未标注');
  });

  it('表头完整且导出 → 回读完全一致', () => {
    const csv = buildWeeklyTaskCsv(TASKS, OPTIONS);
    expect(csv.startsWith(CSV_BOM)).toBe(true);

    const parsed = parseWeeklyTaskCsv(csv);
    const built = buildWeeklyTaskRows(TASKS, OPTIONS);
    expect(parsed).toHaveLength(built.length);
    expect(parsed).toEqual(built);
    expect(parseCsvText(csv)[0]).toEqual([...WEEKLY_TASK_HEADER]);
  });

  it('表头被改动时回读报错（避免静默错列）', () => {
    const csv = buildWeeklyTaskCsv(TASKS, OPTIONS);
    const broken = csv.replace('任务标题', '标题');
    expect(() => parseWeeklyTaskCsv(broken)).toThrow(/表头不匹配/);
  });

  it('空数据也能导出，只有表头', () => {
    const csv = buildWeeklyTaskCsv([], OPTIONS);
    expect(parseWeeklyTaskCsv(csv)).toEqual([]);
  });
});

describe('周报汇总 CSV', () => {
  it('表头与关键指标值正确', () => {
    const csv = buildWeeklySummaryCsv(TASKS, OPTIONS);
    expect(parseCsvText(csv)[0]).toEqual([...WEEKLY_SUMMARY_HEADER]);

    const rows = parseWeeklySummaryCsv(csv);
    const byLabel = new Map(rows.map((row) => [row.label, row.value]));
    expect(byLabel.get('本周截止任务数')).toBe('2');
    expect(byLabel.get('本周完成数')).toBe('1');
    expect(byLabel.get('本周完成率(%)')).toBe('50.0');
    expect(byLabel.get('本周逾期数')).toBe('0');
    expect(byLabel.get('当前逾期总数')).toBe('1');
    expect(byLabel.get('计划时长合计(分钟)')).toBe('135');
    expect(byLabel.get('未填时长任务数')).toBe('2');
    expect(byLabel.get('未填时长占比(%)')).toBe('50.0');
    expect(byLabel.get('未标注方向任务数')).toBe('2');
    expect(byLabel.get('数据不足')).toBe('是');
  });

  it('每行都是三列（指标 / 值 / 说明）', () => {
    const rows = parseWeeklySummaryCsv(buildWeeklySummaryCsv(TASKS, OPTIONS));
    expect(rows.length).toBeGreaterThan(10);
    rows.forEach((row) => {
      expect(row.label.length).toBeGreaterThan(0);
      expect(row.value.length).toBeGreaterThan(0);
      expect(row.note.length).toBeGreaterThan(0);
    });
  });

  it('汇总 CSV 也带 BOM', () => {
    expect(buildWeeklySummaryCsv(TASKS, OPTIONS).startsWith(CSV_BOM)).toBe(true);
  });
});

describe('导出文件名', () => {
  it('包含周窗口与类型，便于归档', () => {
    expect(weeklyCsvFilename('tasks', WEEK)).toBe('周报-2025-03-03_2025-03-09-任务明细.csv');
    expect(weeklyCsvFilename('summary', WEEK)).toBe('周报-2025-03-03_2025-03-09-汇总.csv');
  });
});

describe('CSV 与统计口径一致', () => {
  it('明细里的「是否本周截止」与周窗口一致', () => {
    const rows = buildWeeklyTaskRows(TASKS, OPTIONS);
    const inWeek = rows.filter((row) => row.dueThisWeek === '是').map((row) => row.taskId);
    expect(inWeek).toEqual(['c1', 'c2']);
  });

  it('明细行数与「本周截止 ∪ 逾期 ∪ 新增」一致', () => {
    const rows = buildWeeklyTaskRows(TASKS, OPTIONS);
    const expected = new Set(['c1', 'c2', 'c3']);
    expect(new Set(rows.map((row) => row.taskId))).toEqual(expected);
  });
});

describe('类型名回退', () => {
  it('未知类型在 CSV 中显示「未知类型」', () => {
    const tasks: StatsTask[] = [
      makeTask({ id: 'u1', dueDate: '2025-03-04', typeId: 'not-exist' }),
    ];
    const rows = buildWeeklyTaskRows(tasks, OPTIONS);
    expect(rows[0]?.typeName).toBe('未知类型');
  });

  it('样式表相关的 TaskTypeInfo 不参与 CSV 计算时也能工作', () => {
    const types: TaskTypeInfo[] = [];
    const rows = buildWeeklyTaskRows(TASKS, { ...OPTIONS, taskTypes: types });
    expect(rows).toHaveLength(3);
  });
});
