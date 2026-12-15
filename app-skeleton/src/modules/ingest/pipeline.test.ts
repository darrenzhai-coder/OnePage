import { describe, expect, it } from 'vitest';
import type { TaskInput } from '@contracts/types';
import { analyze, commit, PARSER_VERSION, statsText } from './pipeline';
import { IngestMockStore } from './mock-task-store';

const NOW = new Date(2026, 9, 20, 9, 0, 0);
const OPTS = { importDate: '2026-10-20', courses: ['通信原理', '大学物理'], now: NOW };

const NOTICE = [
  '【通信原理】10月8日之前提交实验报告',
  '1. 大学物理 复习第5章 下周三',
  '2. 通信原理 10月8日 交作业本',
].join('\n');

function freshRepo(): IngestMockStore {
  return new IngestMockStore({ persist: false });
}

function input(over: Partial<TaskInput>): TaskInput {
  return {
    title: '已有任务',
    form: 'deadline',
    typeId: 'type-other',
    priority: 'medium',
    weight: 1,
    skillTags: [],
    subtasks: [],
    tags: [],
    crossSemester: false,
    ...over,
  };
}

describe('analyze · 抽取与去重', () => {
  it('一条通知拆成多条候选，批内重复自动标出', async () => {
    // 第 1 条和第 3 条都是「通信原理 + 2026-10-08」，属于同课程同截止 → 批内重复
    const { candidates, stats } = await analyze(NOTICE, freshRepo(), OPTS);
    expect(candidates).toHaveLength(3);
    expect(stats.total).toBe(3);
    expect(stats.duplicates).toBe(1);
    expect(stats.selected).toBe(2);
    expect(candidates[2].duplicateOf).toBe('本批第 1 条');
    expect(candidates[2].selected).toBe(false);
  });

  it('与库内已有任务重复 → 标记且默认不勾选', async () => {
    const repo = freshRepo();
    await repo.createBatch([
      input({
        title: '通信原理实验报告',
        dueDate: '2026-10-08',
        tags: ['课程:通信原理'],
      }),
    ]);

    const { candidates, stats } = await analyze(NOTICE, repo, OPTS);
    const dup = candidates.find((c) => c.courseName === '通信原理' && c.dueDate === '2026-10-08');
    expect(dup?.duplicateOf).toBe('通信原理实验报告');
    expect(dup?.selected).toBe(false);
    expect(stats.duplicates).toBeGreaterThan(0);
  });

  it('关闭去重后不再标记', async () => {
    const repo = freshRepo();
    await repo.createBatch([
      input({ title: '已有', dueDate: '2026-10-08', tags: ['课程:通信原理'] }),
    ]);
    const { candidates, stats } = await analyze(NOTICE, repo, { ...OPTS, dedupeEnabled: false });
    expect(stats.duplicates).toBe(0);
    expect(candidates.every((c) => c.duplicateOf === undefined)).toBe(true);
  });

  it('低置信度条目被统计出来', async () => {
    const { stats } = await analyze('把这章看一下', freshRepo(), OPTS);
    expect(stats.lowConfidence).toBe(1);
  });
});

describe('commit · 入库', () => {
  it('只写入勾选的条目', async () => {
    const repo = freshRepo();
    // 三条互不重复（课程/截止各不相同），避免被判为批内重复干扰统计
    const text = [
      '【通信原理】10月8日提交报告',
      '【大学物理】10月9日交作业',
      '【通信原理】10月10日交作业本',
    ].join('\n');
    const { candidates } = await analyze(text, repo, OPTS);
    expect(candidates).toHaveLength(3);

    candidates[1].selected = false;
    const result = await commit(candidates, repo, { source: 'text' });
    expect(result.created).toHaveLength(2);
    expect(result.skipped).toBe(1);
    expect(await repo.count()).toBe(2);
  });

  it('写入来源标记与解析器版本', async () => {
    const repo = freshRepo();
    const { candidates } = await analyze(NOTICE, repo, OPTS);
    const { created } = await commit(candidates.slice(0, 1), repo, { source: 'image' });
    expect(created[0].ingestSource).toBe('image');
    expect(created[0].parserVersion).toBe(PARSER_VERSION);
  });

  it('全部取消 → 一条都不写（验收红线）', async () => {
    const repo = freshRepo();
    const { candidates } = await analyze(NOTICE, repo, OPTS);
    const all = candidates.map((c) => ({ ...c, selected: false }));

    const result = await commit(all, repo, { source: 'text' });
    expect(result.created).toHaveLength(0);
    expect(result.skipped).toBe(3);
    expect(await repo.count()).toBe(0);
  });

  it('标题为空的候选不会被写进去', async () => {
    const repo = freshRepo();
    const { candidates } = await analyze('10月8日', repo, OPTS);
    const result = await commit(candidates, repo, { source: 'text' });
    expect(result.created).toHaveLength(0);
    expect(await repo.count()).toBe(0);
  });
});

describe('statsText', () => {
  it('按有值才显示的顺序拼文案', () => {
    expect(statsText({ total: 3, selected: 3, duplicates: 0, lowConfidence: 0 })).toBe(
      '共 3 条 · 已勾选 3 条',
    );
    expect(statsText({ total: 3, selected: 1, duplicates: 1, lowConfidence: 2 })).toBe(
      '共 3 条 · 已勾选 1 条 · 疑似重复 1 条 · 低置信度 2 条',
    );
  });
});
