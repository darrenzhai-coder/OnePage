// A3-1「快速录入」入口的解析与组包自测（纯函数，不碰数据库）

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import { canSubmitQuickCapture, parseQuickCapture, quickCaptureInput } from '../quick.ts';

const TODAY = '2025-10-20';

test('快速录入：完整日期前缀被拆成截止日，其余部分作标题', () => {
  assert.deepEqual(parseQuickCapture('2025-10-25 写开题报告', TODAY), {
    title: '写开题报告',
    dueDate: '2025-10-25',
  });
});

test('快速录入：省略年份的 M-D 前缀用今年补齐', () => {
  assert.deepEqual(parseQuickCapture('10-25 写实验报告', TODAY), {
    title: '写实验报告',
    dueDate: '2025-10-25',
  });
  assert.deepEqual(parseQuickCapture('1-5 交作业', TODAY), {
    title: '交作业',
    dueDate: '2025-01-05',
  });
});

test('快速录入：非法日期不识别，整行当标题（不造错日期）', () => {
  assert.deepEqual(parseQuickCapture('13-45 不存在的日期', TODAY), {
    title: '13-45 不存在的日期',
  });
  assert.deepEqual(parseQuickCapture('2025-02-30 不存在的日期', TODAY), {
    title: '2025-02-30 不存在的日期',
  });
});

test('快速录入：今天 / 明天 / 后天 前缀换算成日期', () => {
  assert.deepEqual(parseQuickCapture('明天 交数据结构作业', TODAY), {
    title: '交数据结构作业',
    dueDate: '2025-10-21',
  });
  assert.deepEqual(parseQuickCapture('后天 组会', TODAY), { title: '组会', dueDate: '2025-10-22' });
  assert.deepEqual(parseQuickCapture('今天 复盘', TODAY), { title: '复盘', dueDate: '2025-10-20' });
  assert.deepEqual(parseQuickCapture('明天', TODAY), { title: '明天' }, '只有关键字时当普通标题，不猜日期');
});

test('快速录入：无日期前缀时只取标题；空输入返回空标题', () => {
  assert.deepEqual(parseQuickCapture('  写周报  ', TODAY), { title: '写周报' });
  assert.deepEqual(parseQuickCapture('   ', TODAY), { title: '' });
});

test('快速录入：组包成截止型 TaskInput，显式日期优先于文字前缀', () => {
  const input = quickCaptureInput({ title: '明天 交作业', typeId: 'tt' }, TODAY);
  assert.equal(input.title, '交作业');
  assert.equal(input.dueDate, '2025-10-21');
  assert.equal(input.form, 'deadline');
  assert.equal(input.typeId, 'tt');
  assert.equal(input.priority, 'medium');
  assert.deepEqual(input.tags, []);

  const overridden = quickCaptureInput({ title: '明天 交作业', typeId: 'tt', dueDate: '2025-11-01' }, TODAY);
  assert.equal(overridden.dueDate, '2025-11-01', '手选的日期覆盖文字里的「明天」');

  const noDate = quickCaptureInput({ title: '随手记一条', typeId: 'tt' }, TODAY);
  assert.equal(noDate.dueDate, TODAY, '没有日期就落今天，保证截止型能过校验');
});

test('快速录入：空标题不允许提交', () => {
  assert.equal(canSubmitQuickCapture({ title: '   ', typeId: 'tt' }), false);
  assert.equal(canSubmitQuickCapture({ title: '写报告', typeId: '' }), true);
});
