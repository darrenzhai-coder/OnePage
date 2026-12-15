// A3-5 详情抽屉键盘可达性自测：焦点陷阱 / 字段导航 / 保存快捷键
// DOM 绑定本身需要窗口，这里覆盖的是「索引怎么走」的纯逻辑（组件只负责调用）。

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import { isFieldNavKey, isSaveShortcut, nextFocusIndex, tabTarget } from '../focus.ts';

test('焦点：Tab 在末尾回到开头，Shift+Tab 在开头回到末尾', () => {
  assert.deepEqual(tabTarget(0, 5, false), { next: 1, wraps: false });
  assert.deepEqual(tabTarget(4, 5, false), { next: 0, wraps: true });
  assert.deepEqual(tabTarget(0, 5, true), { next: 4, wraps: true });
  assert.deepEqual(tabTarget(3, 5, true), { next: 2, wraps: false });
});

test('焦点：没有可聚焦元素时不接管 Tab', () => {
  assert.deepEqual(tabTarget(0, 0, false), { next: -1, wraps: false });
  assert.equal(nextFocusIndex(0, 0, 1), -1);
});

test('焦点：↑/↓ 首尾环绕，焦点在抽屉外时从边界进入', () => {
  assert.equal(nextFocusIndex(0, 3, -1), 2);
  assert.equal(nextFocusIndex(2, 3, 1), 0);
  assert.equal(nextFocusIndex(1, 3, 1), 2);
  assert.equal(nextFocusIndex(-1, 3, 1), 0, '焦点不在抽屉内 → 从第一个开始');
  assert.equal(nextFocusIndex(-1, 3, -1), 2, '反向则从最后一个开始');
});

test('快捷键：Ctrl/Cmd+Enter 保存并关闭，单独 Enter 不触发', () => {
  assert.equal(isSaveShortcut({ key: 'Enter', ctrlKey: true }), true);
  assert.equal(isSaveShortcut({ key: 'Enter', metaKey: true }), true);
  assert.equal(isSaveShortcut({ key: 'Enter' }), false);
  assert.equal(isSaveShortcut({ key: 'a', ctrlKey: true }), false);
});

test('快捷键：↑/↓ 只在没有修饰键时用于字段导航', () => {
  assert.equal(isFieldNavKey({ key: 'ArrowDown' }), 1);
  assert.equal(isFieldNavKey({ key: 'ArrowUp' }), -1);
  assert.equal(isFieldNavKey({ key: 'ArrowUp', ctrlKey: true }), 0);
  assert.equal(isFieldNavKey({ key: 'ArrowDown', altKey: true }), 0);
  assert.equal(isFieldNavKey({ key: 'a' }), 0);
});
