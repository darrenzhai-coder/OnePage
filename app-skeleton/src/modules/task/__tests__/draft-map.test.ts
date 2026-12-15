// A3 草稿映射自测：C3 AI 草稿 / B2 摄入草稿 -> 统一 TaskInput
// 这是与 zfk（C3）、jcy（B2）的契约边界，必须有可验证的转换规则。

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import { taskInputFromAiDraft, taskInputFromIngestDraft, dedupeDrafts, draftDedupeKey } from '../draft-map.ts';
import { validateTaskInput } from '../../../lib/db/validate.ts';
import type { AiTaskDraft, IngestDraft, TaskInput } from '../../../../../contracts/types.ts';

const BASE_INGEST: TaskInput = {
  title: '交实验报告',
  form: 'deadline',
  typeId: 'tt-lab',
  dueDate: '2025-10-25',
  weight: 1,
  skillTags: [],
  crossSemester: false,
  priority: 'medium',
  subtasks: [],
  tags: [],
};

test('AI 草稿：基本字段映射，缺失的截止日期用兜底值', () => {
  const draft: AiTaskDraft = { title: '  写毕业论文  ', typeName: '课程作业', confidence: 0.8 };
  const input = taskInputFromAiDraft(draft, 'tt-x', '2025-10-20');
  assert.equal(input.title, '写毕业论文', '标题应去除首尾空格');
  assert.equal(input.typeId, 'tt-x');
  assert.equal(input.form, 'deadline');
  assert.equal(input.dueDate, '2025-10-20', 'AI 未给截止日期时用兜底值');
  assert.equal(input.priority, 'medium');
  assert.deepEqual(validateTaskInput(input), [], '产出必须能直接通过数据层校验');
});

test('AI 草稿：显式给出的日期/时长/形态不被兜底值覆盖', () => {
  const draft: AiTaskDraft = {
    title: '期中考试',
    startDate: '2025-11-01',
    dueDate: '2025-11-10',
    form: 'time-block',
    planMinutes: 120,
    confidence: 0.9,
  };
  const input = taskInputFromAiDraft(draft, 'tt-exam', '2025-10-20');
  assert.equal(input.startDate, '2025-11-01');
  assert.equal(input.dueDate, '2025-11-10');
  assert.equal(input.form, 'time-block');
  assert.equal(input.planMinutes, 120);
  // 时间块型缺 endDate，校验应提示（说明映射没有伪造结束时间）
  const issues = validateTaskInput(input);
  assert.ok(issues.some((i) => i.field === 'endDate'));
});

test('AI 草稿：截止型无日期且无兜底时校验失败（不静默造数据）', () => {
  const input = taskInputFromAiDraft({ title: 'x', confidence: 0.1 }, 'tt-x');
  assert.equal(input.dueDate, undefined);
  assert.ok(validateTaskInput(input).some((i) => i.field === 'dueDate'));
});

test('摄入草稿：透传候选字段并记录来源与解析器版本', () => {
  const draft: IngestDraft = {
    id: 'd1',
    source: 'image',
    rawText: '10月25日前交实验报告',
    parserVersion: 'rule-v0.1',
    candidate: BASE_INGEST,
    confidence: 0.72,
    status: 'pending',
    createdAt: '2025-10-20T10:00:00',
  };
  const input = taskInputFromIngestDraft(draft);
  assert.equal(input.title, '交实验报告');
  assert.equal(input.typeId, 'tt-lab');
  assert.equal(input.ingestSource, 'image');
  assert.equal(input.parserVersion, 'rule-v0.1');
  assert.notEqual(input, BASE_INGEST, '不应直接返回同一个对象引用');
});

test('去重：标题+截止相同视为重复，保留先出现的', () => {
  assert.equal(draftDedupeKey({ title: 'a ', dueDate: '2025-10-25' }), 'a|2025-10-25');

  const drafts: TaskInput[] = [
    { ...BASE_INGEST, title: 'A', dueDate: '2025-10-25' },
    { ...BASE_INGEST, title: 'A', dueDate: '2025-10-25' }, // 重复
    { ...BASE_INGEST, title: 'A', dueDate: '2025-10-26' }, // 不同截止
  ];
  const out = dedupeDrafts(drafts, []);
  assert.equal(out.length, 2);
  assert.equal(out[0].dueDate, '2025-10-25');
  assert.equal(out[1].dueDate, '2025-10-26');
});

test('去重：与库内已有任务相同的草稿被剔除', () => {
  const drafts: TaskInput[] = [
    { ...BASE_INGEST, title: '已有任务', dueDate: '2025-10-25' },
    { ...BASE_INGEST, title: '新任务', dueDate: '2025-10-25' },
  ];
  const existing = [{ title: '已有任务', dueDate: '2025-10-25' }];
  const out = dedupeDrafts(drafts, existing);
  assert.deepEqual(out.map((d) => d.title), ['新任务']);
});

test('去重：输入内部重复也会被压成一条', () => {
  const drafts: TaskInput[] = [
    { ...BASE_INGEST, title: 'B', dueDate: '2025-10-25' },
    { ...BASE_INGEST, title: 'B', dueDate: '2025-10-25' },
  ];
  assert.equal(dedupeDrafts(drafts, []).length, 1);
});
