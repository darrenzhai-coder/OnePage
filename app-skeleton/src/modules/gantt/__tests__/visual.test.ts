// A2-3 视觉规则自测（F1.2 状态表 + F1.6 时间块）
// 之前「今日线/逾期红标/锁定块」只能目视确认，这里把可判定的部分变成断言。

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import { BAND_FILL_ALPHA, barVisual, hasMark } from '../visual.ts';
import type { BarVisualInput } from '../visual.ts';

const BASE: BarVisualInput = {
  status: 'in-progress',
  progress: 0,
  overdue: false,
  highPriority: false,
  locked: false,
};

test('视觉：进行中为实心条，进度过半才有半透明进度覆盖', () => {
  const plain = barVisual(BASE);
  assert.equal(plain.body, 'solid');
  assert.equal(plain.alpha, 1);
  assert.equal(plain.outline, 'none');
  assert.equal(plain.progressOverlay, false);

  assert.equal(barVisual({ ...BASE, progress: 40 }).progressOverlay, true);
  assert.equal(barVisual({ ...BASE, progress: 100 }).progressOverlay, false, '满了就不再叠一层');
});

test('视觉：未开始为描边 + 低饱和（文字色不再由状态决定，见 A3 / bar-text-color）', () => {
  const v = barVisual({ ...BASE, status: 'not-started' });
  assert.equal(v.body, 'outline');
  assert.equal(v.alpha, 0.85);
  assert.equal(v.outline, 'type');
});

test('视觉：已完成降透明度并带勾选标记（F1.2）', () => {
  const v = barVisual({ ...BASE, status: 'done', progress: 100 });
  assert.equal(v.alpha, 0.45);
  assert.equal(hasMark(v, 'done'), true);
});

test('视觉：逾期为红色描边 + 感叹标记', () => {
  const v = barVisual({ ...BASE, overdue: true });
  assert.equal(v.outline, 'danger');
  assert.equal(hasMark(v, 'overdue'), true);
});

test('视觉：高优先级左侧色标、时间块锁形标记、冲突警告点', () => {
  const v = barVisual({ ...BASE, highPriority: true, locked: true, conflict: true });
  assert.equal(hasMark(v, 'priority'), true);
  assert.equal(hasMark(v, 'lock'), true);
  assert.equal(hasMark(v, 'conflict'), true);
});

test('视觉：底色带用低透明度填充，不会盖住任务条', () => {
  assert.ok(BAND_FILL_ALPHA > 0 && BAND_FILL_ALPHA < 0.3, `实际 ${BAND_FILL_ALPHA}`);
});
