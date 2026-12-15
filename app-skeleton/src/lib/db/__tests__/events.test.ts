// 跨模块事件总线自测（SELF_TEST A2-5「点击任务 → 打开详情」链路的自动化证据）
//
// 没有 DOM 时事件总线退化为进程内 Map，于是这条链路第一次可以在 Node 里被断言：
// requestOpenTask(id) → onOpenTask 的处理器收到 id。
// 浏览器里仍走 window.dispatchEvent（同一份 API，外壳/插件可监听）。

import { test } from './harness.ts';
import assert from 'node:assert/strict';

import {
  APP_EVENTS,
  isWindowEventBus,
  notifyTaskChanged,
  onCreateTask,
  onOpenTask,
  onTaskChanged,
  requestCreateTask,
  requestOpenTask,
} from '../events.ts';

test('事件：Node 环境下走进程内总线（没有 window）', () => {
  assert.equal(typeof window, 'undefined');
  assert.equal(isWindowEventBus(), false);
});

test('事件：点击任务 → 详情抽屉收到 taskId', () => {
  const got: string[] = [];
  const off = onOpenTask((id) => got.push(id));
  requestOpenTask('task-1');
  requestOpenTask('task-2');
  off();
  requestOpenTask('task-3');
  assert.deepEqual(got, ['task-1', 'task-2'], '取消订阅后不再收到');
});

test('事件：多个监听器互不影响，取消一个不影响另一个', () => {
  const a: Array<string | undefined> = [];
  const b: Array<string | undefined> = [];
  const offA = onTaskChanged((id) => a.push(id));
  const offB = onTaskChanged((id) => b.push(id));

  notifyTaskChanged('x');
  offA();
  notifyTaskChanged();
  offB();
  notifyTaskChanged('y');

  assert.deepEqual(a, ['x']);
  assert.deepEqual(b, ['x', undefined]);
});

test('事件：新建请求带 prefill（甘特/外壳 → 任务表单）', () => {
  const seen: Array<Record<string, unknown> | undefined> = [];
  const off = onCreateTask((prefill) => seen.push(prefill));
  requestCreateTask({ startDate: '2025-10-21', dueDate: '2025-10-21', typeId: 'tt' });
  requestCreateTask();
  off();
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0], { startDate: '2025-10-21', dueDate: '2025-10-21', typeId: 'tt' });
  assert.equal(seen[1], undefined);
});

test('事件：空 taskId 不发事件（避免打开一个空抽屉）', () => {
  const got: string[] = [];
  const off = onOpenTask((id) => got.push(id));
  requestOpenTask('');
  off();
  assert.deepEqual(got, []);
});

test('事件：事件名与契约中的跨模块通道一致', () => {
  assert.equal(APP_EVENTS.openTask, 'sw:open-task');
  assert.equal(APP_EVENTS.taskChanged, 'sw:task-changed');
  assert.equal(APP_EVENTS.createTask, 'sw:create-task');
});
