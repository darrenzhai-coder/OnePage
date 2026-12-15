// F19 验收：§12.2 样例 A–H + 同窗口扣减 + 中位数估算
import { describe, expect, it } from 'vitest';
import type { Task } from '@contracts/types';
import {
  computeUrgency,
  computeUrgencyBatch,
  gradeUrgency,
  medianPlanMinutes,
  URGENCY_FORMULA_VERSION,
} from '../urgency';
import {
  DEFAULT_FIXED_BLOCKS,
  DEFAULT_WORK_WINDOW,
  freeMinutesBetween,
  freeSlotsOfDay,
  parseFixedBlocks,
  parseWorkWindow,
} from '../free-time';

function mkTask(p: Partial<Task> & Pick<Task, 'id' | 'typeId'>): Task {
  return {
    title: p.id,
    form: 'deadline',
    weight: 1,
    skillTags: [],
    settled: false,
    crossSemester: false,
    carryover: 'normal',
    status: 'not-started',
    priority: 'medium',
    progress: 0,
    subtasks: [],
    tags: [],
    createdAt: '2026-10-20T00:00:00',
    updatedAt: '2026-10-20T00:00:00',
    ...p,
  };
}

describe('F19.1 紧迫度样例（§12.2 A–H）', () => {
  it('A 180 分钟 = 3h、中 1.0、作业 1.1、可用 10h → 绿 0.33', () => {
    const r = computeUrgency({ planMinutes: 180, availableMinutes: 600, priority: 'medium', typeCoefficient: 1.1 });
    expect(r.c).toBeCloseTo(0.3, 5);
    expect(r.U).toBeCloseTo(0.33, 4);
    expect(r.level).toBe('green');
  });

  it('B 4h、高 1.3、考试 1.3、可用 8h → 橙 0.85（8h 整不触发红线）', () => {
    const r = computeUrgency({ planMinutes: 240, availableMinutes: 480, priority: 'high', typeCoefficient: 1.3 });
    expect(r.c).toBeCloseTo(0.5, 5);
    expect(r.U).toBeCloseTo(0.845, 4);
    expect(r.level).toBe('orange');
    expect(r.nearDeadline).toBe(false);
  });

  it('C 6h、可用 4h → c 封顶 1、U 1.10 → 红', () => {
    const r = computeUrgency({ planMinutes: 360, availableMinutes: 240, priority: 'medium', typeCoefficient: 1.1 });
    expect(r.c).toBeCloseTo(1.5, 5);
    expect(r.U).toBeCloseTo(1.1, 4);
    expect(r.level).toBe('red');
  });

  it('D 0.5h、低 0.7、生活 0.8、可用 5h → 绿（8h 仅提示，不改分级）', () => {
    const r = computeUrgency({ planMinutes: 30, availableMinutes: 300, priority: 'low', typeCoefficient: 0.8 });
    expect(r.U).toBeCloseTo(0.056, 4);
    expect(r.level).toBe('green');
    expect(r.nearDeadline).toBe(true);
  });

  it('E 空计划 → 中位数 2h 代入、标「估算」、可用 5h → 黄 0.44', () => {
    const all = [
      mkTask({ id: 'h1', typeId: 'tt-coursework', planMinutes: 60 }),
      mkTask({ id: 'h2', typeId: 'tt-coursework', planMinutes: 120 }),
      mkTask({ id: 'h3', typeId: 'tt-coursework', planMinutes: 240 }),
    ];
    expect(medianPlanMinutes(all, 'tt-coursework')).toBe(120);
    const r = computeUrgency({
      planMinutes: 120,
      estimated: true,
      availableMinutes: 300,
      priority: 'medium',
      typeCoefficient: 1.1,
    });
    expect(r.c).toBeCloseTo(0.4, 5);
    expect(r.U).toBeCloseTo(0.44, 4);
    expect(r.level).toBe('yellow');
    expect(r.estimated).toBe(true);
  });

  it('无计划且无历史中位数 → 待估，不进排期', () => {
    const r = computeUrgency({ availableMinutes: 300, priority: 'medium' });
    expect(r.level).toBe('pending');
    expect(r.U).toBeNull();
  });

  it('H 逾期 → c=1、U=1.10 → 红', () => {
    const r = computeUrgency({
      planMinutes: 120,
      availableMinutes: 0,
      priority: 'medium',
      typeCoefficient: 1.1,
      overdue: true,
    });
    expect(r.c).toBe(1);
    expect(r.U).toBeCloseTo(1.1, 4);
    expect(r.level).toBe('red');
  });

  it('公式版本固定为 U-v1', () => {
    expect(computeUrgency({ availableMinutes: 60, priority: 'medium' }).formulaVersion).toBe(
      URGENCY_FORMULA_VERSION,
    );
  });
});

describe('F19.2 同窗口按截止升序扣减（样例 F/G）', () => {
  it('先算 F，G 的可用工时 = 20h − 2h = 18h，不按占比均分', () => {
    const windowMinutes = 20 * 60;
    const result = computeUrgencyBatch(
      [
        { id: 'G', dueDate: '2026-10-22', priority: 'medium', planMinutes: 600, typeCoefficient: 1.1 },
        { id: 'F', dueDate: '2026-10-21', priority: 'medium', planMinutes: 120, typeCoefficient: 1.1 },
      ],
      {
        now: new Date(2026, 9, 20, 9, 0, 0),
        freeMinutesBetween: () => windowMinutes,
      },
    );
    const F = result.get('F');
    const G = result.get('G');
    expect(F?.U).toBeCloseTo(0.11, 4);
    expect(F?.level).toBe('green');
    expect(G?.availableMinutes).toBe(1080);
    expect(G?.c).toBeCloseTo(0.556, 3);
    expect(G?.U).toBeCloseTo(0.61, 2);
    expect(G?.level).toBe('yellow');
  });

  it('逾期任务 c=1 且不占用后续窗口', () => {
    const result = computeUrgencyBatch(
      [
        { id: 'late', dueDate: '2026-10-19', priority: 'medium', planMinutes: 120, typeCoefficient: 1.1 },
        { id: 'next', dueDate: '2026-10-21', priority: 'medium', planMinutes: 120, typeCoefficient: 1.1 },
      ],
      {
        now: new Date(2026, 9, 20, 9, 0, 0),
        freeMinutesBetween: () => 600,
      },
    );
    expect(result.get('late')?.level).toBe('red');
    expect(result.get('late')?.c).toBe(1);
    expect(result.get('next')?.availableMinutes).toBe(600);
  });
});

describe('分级边界', () => {
  it('分级只由 U 决定；8h 是独立标记（与 §12.2 样例一致）', () => {
    expect(gradeUrgency(1.1, 5).level).toBe('red');
    expect(gradeUrgency(0.85, 5).level).toBe('orange');
    expect(gradeUrgency(0.85, 5).nearDeadline).toBe(true);
    expect(gradeUrgency(0.85, 8).nearDeadline).toBe(false);
    expect(gradeUrgency(0.44, 5).level).toBe('yellow');
    expect(gradeUrgency(0.44, 9).level).toBe('yellow');
    expect(gradeUrgency(0.39, 5).level).toBe('green');
  });
});

describe('F19.2 空闲时段', () => {
  const semester = { startDate: '2026-09-07', endDate: '2027-01-10' };

  it('有课表：00:00–24:00 扣睡眠 7h 与课程 08:00–09:40 → 15h20m', () => {
    const day = freeSlotsOfDay('2026-09-07', {
      hasTimetable: true,
      semester,
      fixedBlocks: DEFAULT_FIXED_BLOCKS,
      occupiedOfDate: (date) =>
        date === '2026-09-07' ? [{ start: '08:00', end: '09:40' }] : [],
    });
    expect(day.degraded).toBe(false);
    expect(day.totalMinutes).toBe(920);
    expect(day.slots.map((s) => `${s.start}-${s.end}`)).toEqual(['07:00-08:00', '09:40-24:00']);
  });

  it('无课表降级：按 08:00–22:00 工作时段，标 degraded', () => {
    const day = freeSlotsOfDay('2026-09-07', {
      hasTimetable: false,
      semester,
      fixedBlocks: DEFAULT_FIXED_BLOCKS,
    });
    expect(day.degraded).toBe(true);
    expect(day.totalMinutes).toBe(840);
    expect(day.slots).toEqual([{ start: '08:00', end: '22:00', minutes: 840 }]);
  });

  it('时间块任务按计划时长从最早空闲段扣除', () => {
    const day = freeSlotsOfDay('2026-09-07', {
      hasTimetable: true,
      semester,
      fixedBlocks: DEFAULT_FIXED_BLOCKS,
      occupiedOfDate: () => [{ start: '08:00', end: '09:40' }],
      reservedMinutesOfDate: () => 30,
    });
    expect(day.totalMinutes).toBe(890);
    expect(day.slots[0]).toEqual({ start: '07:30', end: '08:00', minutes: 30 });
  });

  it('跨天窗口按分钟累计（22:00→次日 09:00，无课）', () => {
    const minutes = freeMinutesBetween(
      new Date(2026, 8, 7, 22, 0, 0),
      new Date(2026, 8, 8, 9, 0, 0),
      { hasTimetable: true, semester, fixedBlocks: DEFAULT_FIXED_BLOCKS },
    );
    expect(minutes).toBe(240);
  });

  it('学期外不计空闲', () => {
    const day = freeSlotsOfDay('2026-08-01', {
      hasTimetable: true,
      semester,
      fixedBlocks: DEFAULT_FIXED_BLOCKS,
    });
    expect(day.outsideSemester).toBe(true);
    expect(day.totalMinutes).toBe(0);
  });

  it('固定块：未存过用默认睡眠块；非法数据回退；可清空', () => {
    expect(parseFixedBlocks(null).map((b) => b.id)).toEqual(['sleep']);
    expect(parseFixedBlocks('not-json').map((b) => b.id)).toEqual(['sleep']);
    expect(parseFixedBlocks('[]')).toEqual([]);
    const blocks = parseFixedBlocks(
      JSON.stringify([{ id: 'work', title: '实习', start: '23:00', end: '07:00', weekdays: [1, 2, 3, 4, 5] }]),
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].weekdays).toEqual([1, 2, 3, 4, 5]);
  });

  it('工作时段：默认 08:00–22:00 可改，非法值回退默认；无课表降级按它估算', () => {
    expect(parseWorkWindow(null)).toEqual(DEFAULT_WORK_WINDOW);
    expect(parseWorkWindow('not-json')).toEqual(DEFAULT_WORK_WINDOW);
    expect(parseWorkWindow(JSON.stringify({ start: '10:00', end: '18:00' }))).toEqual({
      start: '10:00',
      end: '18:00',
    });
    // 结束早于开始 = 非法
    expect(parseWorkWindow(JSON.stringify({ start: '22:00', end: '08:00' }))).toEqual(DEFAULT_WORK_WINDOW);

    const day = freeSlotsOfDay('2025-10-20', {
      hasTimetable: false,
      workWindow: { start: '10:00', end: '18:00' },
      fixedBlocks: [],
    });
    expect(day.degraded).toBe(true);
    expect(day.totalMinutes).toBe(480);
    expect(day.slots[0]).toEqual({ start: '10:00', end: '18:00', minutes: 480 });
  });
});
