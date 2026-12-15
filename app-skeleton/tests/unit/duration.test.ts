import { describe, expect, it } from 'vitest';
import {
  computeTypeDuration,
  hasPlanMinutes,
  median,
  medianByType,
  normalizeWeight,
} from '../../src/modules/stats/lib/duration';
import type { StatsTask, TaskTypeInfo } from '../../src/modules/stats/lib/metrics';
import { makeTask } from '../fixtures/tasks';

const TYPES: TaskTypeInfo[] = [
  { id: 'a', name: '课程作业', color: '#111111' },
  { id: 'b', name: '考试复习', color: '#222222' },
];

/** 3 个真实时长 + 2 个待估算 + 1 个未知类型。 */
const TASKS: StatsTask[] = [
  makeTask({ id: 'a1', typeId: 'a', planMinutes: 60, weight: 1 }),
  makeTask({ id: 'a2', typeId: 'a', planMinutes: 120, weight: 1 }),
  makeTask({ id: 'b1', typeId: 'b', planMinutes: 90, weight: 1.5 }),
  makeTask({ id: 'a3', typeId: 'a', weight: 1 }), // 估算 → a 中位数 90
  makeTask({ id: 'b2', typeId: 'b', weight: 1 }), // 估算 → b 中位数 90
  makeTask({ id: 'x1', typeId: 'x', planMinutes: 30, weight: 1 }), // 未知类型
];

describe('中位数', () => {
  it('奇数个取值', () => {
    expect(median([3, 1, 2])).toBe(2);
  });

  it('偶数个取值取中间两数平均', () => {
    expect(median([60, 120])).toBe(90);
    expect(median([10, 20, 30, 40])).toBe(25);
  });

  it('忽略非法与 0 值；无有效值返回 null', () => {
    expect(median([0, -5, Number.NaN, 30])).toBe(30);
    expect(median([])).toBeNull();
    expect(median([0, -1])).toBeNull();
  });
});

describe('权重与时长判定', () => {
  it('normalizeWeight 对非法值回退为 1', () => {
    expect(normalizeWeight(1.5)).toBe(1.5);
    expect(normalizeWeight(0)).toBe(1);
    expect(normalizeWeight(-2)).toBe(1);
    expect(normalizeWeight(Number.NaN)).toBe(1);
    expect(normalizeWeight('2')).toBe(1);
    expect(normalizeWeight(undefined)).toBe(1);
  });

  it('hasPlanMinutes 只认正数有限值', () => {
    expect(hasPlanMinutes(makeTask({ id: '1', planMinutes: 30 }))).toBe(true);
    expect(hasPlanMinutes(makeTask({ id: '2', planMinutes: 0 }))).toBe(false);
    expect(hasPlanMinutes(makeTask({ id: '3' }))).toBe(false);
  });
});

describe('同类型中位数估算', () => {
  it('按类型分组并给出全局回退值', () => {
    const { byType, overall } = medianByType(TASKS);
    expect(byType.get('a')).toBe(90);
    expect(byType.get('b')).toBe(90);
    expect(byType.get('x')).toBe(30);
    // 全局中位数 = [30, 60, 90, 120] 的中间两数平均
    expect(overall).toBe(75);
  });
});

describe('计划时长类型分布', () => {
  it('Σ(计划时长 × 权重)，估算不计入占比', () => {
    const result = computeTypeDuration(TASKS, TYPES);
    // 真实：60 + 120 + 90×1.5 + 30 = 345
    expect(result.measuredMinutes).toBeCloseTo(345, 10);
    expect(result.measuredTaskCount).toBe(4);
    // 估算：a 中位数 90 + b 中位数 90 = 180
    expect(result.estimatedMinutes).toBeCloseTo(180, 10);
    expect(result.estimatedTaskCount).toBe(2);
    expect(result.missingTaskCount).toBe(0);
    expect(result.hasEnoughData).toBe(true);

    const a = result.slices.find((slice) => slice.typeId === 'a');
    expect(a?.minutes).toBeCloseTo(180, 10);
    expect(a?.estimatedMinutes).toBeCloseTo(90, 10);
    expect(a?.ratio).toBeCloseTo(180 / 345, 10);

    const ratioSum = result.slices.reduce((sum, slice) => sum + slice.ratio, 0);
    expect(ratioSum).toBeCloseTo(1, 10);
  });

  it('未知类型保留独立分组并显示为「未知类型」', () => {
    const result = computeTypeDuration(TASKS, TYPES);
    const unknown = result.slices.find((slice) => slice.typeId === 'x');
    expect(unknown?.typeName).toBe('未知类型');
    expect(unknown?.minutes).toBe(30);
  });

  it('关闭估算后，未填时长的任务计入 missingTaskCount', () => {
    const result = computeTypeDuration(TASKS, TYPES, { estimate: false });
    expect(result.estimatedMinutes).toBe(0);
    expect(result.estimatedTaskCount).toBe(0);
    expect(result.missingTaskCount).toBe(2);
    expect(result.measuredMinutes).toBeCloseTo(345, 10);
  });

  it('真实时长任务不足门槛时不出图', () => {
    const tasks = [
      makeTask({ id: 'a1', typeId: 'a', planMinutes: 60 }),
      makeTask({ id: 'a2', typeId: 'a' }),
    ];
    const result = computeTypeDuration(tasks, TYPES);
    expect(result.measuredTaskCount).toBe(1);
    expect(result.hasEnoughData).toBe(false);
  });

  it('完全没有时长数据时占比为空且不炸', () => {
    const tasks = [makeTask({ id: 'n1' }), makeTask({ id: 'n2' })];
    const result = computeTypeDuration(tasks, TYPES);
    expect(result.measuredMinutes).toBe(0);
    expect(result.slices.every((slice) => slice.ratio === 0)).toBe(true);
    expect(result.missingTaskCount).toBe(2);
    expect(result.estimatedMinutes).toBe(0);
  });

  it('已删除任务不参与时长统计', () => {
    const tasks = [
      makeTask({ id: 'a1', typeId: 'a', planMinutes: 60 }),
      makeTask({ id: 'a2', typeId: 'a', planMinutes: 999, deletedAt: '2025-03-01T00:00:00' }),
    ];
    expect(computeTypeDuration(tasks, TYPES).measuredMinutes).toBe(60);
  });

  it('排序按真实时长降序', () => {
    const result = computeTypeDuration(TASKS, TYPES);
    const minutes = result.slices.map((slice) => slice.minutes);
    expect([...minutes].sort((left, right) => right - left)).toEqual(minutes);
  });
});
