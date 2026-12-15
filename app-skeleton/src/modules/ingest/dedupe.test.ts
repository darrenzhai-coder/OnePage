import { describe, expect, it } from 'vitest';
import { dedupeKeyOf, markDuplicates, summarize } from './dedupe';
import type { ExistingTaskLite } from './dedupe';
import type { IngestCandidate } from './rules';

function makeCandidate(over: Partial<IngestCandidate> = {}): IngestCandidate {
  return {
    id: `c-${Math.random().toString(36).slice(2, 8)}`,
    rawText: '原文',
    title: '交实验报告',
    startDate: '2026-10-20',
    dueDate: '2026-10-25',
    form: 'deadline',
    typeId: 'type-other',
    courseName: '通信原理',
    confidence: 0.8,
    signals: [],
    selected: true,
    ...over,
  };
}

describe('dedupeKeyOf', () => {
  it('同课程 + 同截止才产生 key', () => {
    expect(dedupeKeyOf({ courseName: '通信原理', dueDate: '2026-10-25' })).toBe('通信原理@2026-10-25');
  });

  it('缺课程或缺截止 → 不做去重（保守，避免误杀）', () => {
    expect(dedupeKeyOf({ dueDate: '2026-10-25' })).toBeNull();
    expect(dedupeKeyOf({ courseName: '通信原理' })).toBeNull();
    expect(dedupeKeyOf({ courseName: '  ', dueDate: '2026-10-25' })).toBeNull();
  });
});

describe('markDuplicates · 与库内任务比对', () => {
  const existing: ExistingTaskLite[] = [
    { id: 't1', title: '通信原理实验报告', courseName: '通信原理', dueDate: '2026-10-25' },
  ];

  it('命中库内已有任务 → 标记并默认不勾选', () => {
    const { candidates, duplicateCount } = markDuplicates([makeCandidate()], existing);
    expect(duplicateCount).toBe(1);
    expect(candidates[0].duplicateOf).toBe('通信原理实验报告');
    expect(candidates[0].selected).toBe(false);
  });

  it('截止不同 → 不算重复', () => {
    const { candidates, duplicateCount } = markDuplicates(
      [makeCandidate({ dueDate: '2026-10-26' })],
      existing,
    );
    expect(duplicateCount).toBe(0);
    expect(candidates[0].duplicateOf).toBeUndefined();
    expect(candidates[0].selected).toBe(true);
  });

  it('课程不同 → 不算重复', () => {
    const { duplicateCount } = markDuplicates([makeCandidate({ courseName: '大学物理' })], existing);
    expect(duplicateCount).toBe(0);
  });

  it('没有课程名 → 不算重复', () => {
    const { duplicateCount } = markDuplicates([makeCandidate({ courseName: undefined })], existing);
    expect(duplicateCount).toBe(0);
  });
});

describe('markDuplicates · 批内重复', () => {
  it('同一批里第二条重复 → 指向第一条', () => {
    const { candidates, duplicateCount } = markDuplicates(
      [makeCandidate(), makeCandidate()],
      [],
    );
    expect(duplicateCount).toBe(1);
    expect(candidates[0].duplicateOf).toBeUndefined();
    expect(candidates[1].duplicateOf).toBe('本批第 1 条');
    expect(candidates[1].selected).toBe(false);
  });

  it('三条同键 → 后两条都被标记', () => {
    const { candidates, duplicateCount } = markDuplicates(
      [makeCandidate(), makeCandidate(), makeCandidate()],
      [],
    );
    expect(duplicateCount).toBe(2);
    expect(candidates[2].duplicateOf).toBe('本批第 1 条');
  });
});

describe('去重开关', () => {
  it('关闭后不标任何重复，且全部保持勾选', () => {
    const existing: ExistingTaskLite[] = [
      { id: 't1', title: '通信原理实验报告', courseName: '通信原理', dueDate: '2026-10-25' },
    ];
    const { candidates, duplicateCount } = markDuplicates([makeCandidate()], existing, false);
    expect(duplicateCount).toBe(0);
    expect(candidates[0].duplicateOf).toBeUndefined();
    expect(candidates[0].selected).toBe(true);
  });
});

describe('summarize', () => {
  it('统计总数/勾选数/重复数/低置信度数', () => {
    const list: IngestCandidate[] = [
      makeCandidate({ selected: true, confidence: 0.9 }),
      makeCandidate({ selected: false, duplicateOf: '已有', confidence: 0.8 }),
      makeCandidate({ selected: true, confidence: 0.4 }),
    ];
    expect(summarize(list, 0.6)).toEqual({ total: 3, selected: 2, duplicates: 1, lowConfidence: 1 });
  });

  it('空列表不炸', () => {
    expect(summarize([], 0.6)).toEqual({ total: 0, selected: 0, duplicates: 0, lowConfidence: 0 });
  });
});
