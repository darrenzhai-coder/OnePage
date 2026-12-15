// A2 F1.4「泳道顺序可自定义」自测：解析 / 序列化 / 移动 / 补齐

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import type { TaskType } from '../../../../../contracts/types.ts';
import {
  completeLaneOrder,
  laneDown,
  laneUp,
  LANE_ORDER_KEY,
  moveLaneId,
  parseLaneOrder,
  serializeLaneOrder,
} from '../lane-order.ts';

const TYPES: TaskType[] = [
  { id: 'a', name: '作业', color: '#111111', typeCoefficient: 1 },
  { id: 'b', name: '考试', color: '#222222', typeCoefficient: 1 },
  { id: 'c', name: '社团', color: '#333333', typeCoefficient: 1 },
];

test('泳道顺序：设置键名稳定（升级后不丢用户顺序）', () => {
  assert.equal(LANE_ORDER_KEY, 'gantt.laneOrder');
});

test('泳道顺序：解析非法值退回空数组，去重并过滤非字符串', () => {
  assert.deepEqual(parseLaneOrder(null), []);
  assert.deepEqual(parseLaneOrder(''), []);
  assert.deepEqual(parseLaneOrder('not json'), []);
  assert.deepEqual(parseLaneOrder('{"a":1}'), [], '对象不是顺序表');
  assert.deepEqual(parseLaneOrder('["b","a","b","",3]'), ['b', 'a']);
});

test('泳道顺序：序列化后可解析回同一顺序', () => {
  const raw = serializeLaneOrder(['c', 'a', 'b']);
  assert.deepEqual(parseLaneOrder(raw), ['c', 'a', 'b']);
});

test('泳道顺序：移动越界自动夹取，首尾移动是空操作', () => {
  assert.deepEqual(moveLaneId(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveLaneId(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(moveLaneId(['a', 'b', 'c'], -5, 99), ['b', 'c', 'a'], '越界夹到首尾');
  assert.deepEqual(moveLaneId(['a', 'b', 'c'], 1, 1), ['a', 'b', 'c']);
  assert.deepEqual(moveLaneId([], 0, 1), []);
});

test('泳道顺序：上移 / 下移一位', () => {
  assert.deepEqual(laneUp(['a', 'b', 'c'], 1), ['b', 'a', 'c']);
  assert.deepEqual(laneDown(['a', 'b', 'c'], 1), ['a', 'c', 'b']);
  assert.deepEqual(laneUp(['a', 'b', 'c'], 0), ['a', 'b', 'c'], '已在首位');
  assert.deepEqual(laneDown(['a', 'b', 'c'], 2), ['a', 'b', 'c'], '已在末位');
});

test('泳道顺序：补齐新类型、丢弃已删除类型', () => {
  const order = completeLaneOrder(TYPES, ['c', 'gone', 'a']);
  assert.deepEqual(order, ['c', 'a', 'b'], '未知 id 丢弃，未列出的 b 追加在末尾');
  assert.deepEqual(completeLaneOrder(TYPES, []), ['a', 'b', 'c'], '没有保存顺序时用类型默认顺序');
});
