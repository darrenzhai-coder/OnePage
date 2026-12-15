import { describe, expect, it } from 'vitest';
import { taskIdFromNotificationPayload } from './notification-target';

// D2-1（规格书行 898）：点击通知 → 定位到具体任务。
// 这里测的是「从事件 payload 取任务 id」这一步；真正的系统通知点击无法在单测里触发，
// 因此本文件只覆盖取值与退化两条路径，运行期观测另见 EVIDENCE E28。
describe('notification 点击 payload → 任务 id', () => {
  it('正常 payload 取出任务 id', () => {
    expect(taskIdFromNotificationPayload({ taskId: 'a519bf5d-0796-44ee-9f4c-9d382dbd5ac6' })).toBe(
      'a519bf5d-0796-44ee-9f4c-9d382dbd5ac6',
    );
  });

  it('缺字段 → null（前端退化为打开任务页，不会去开 undefined 任务）', () => {
    expect(taskIdFromNotificationPayload({})).toBeNull();
    expect(taskIdFromNotificationPayload(undefined)).toBeNull();
    expect(taskIdFromNotificationPayload(null)).toBeNull();
  });

  it('空串 / 非字符串 → null', () => {
    expect(taskIdFromNotificationPayload({ taskId: '' })).toBeNull();
    expect(taskIdFromNotificationPayload({ taskId: 42 })).toBeNull();
    expect(taskIdFromNotificationPayload({ taskId: { nested: 'x' } })).toBeNull();
  });

  it('非对象 payload → null', () => {
    expect(taskIdFromNotificationPayload('a519bf5d')).toBeNull();
    expect(taskIdFromNotificationPayload(123)).toBeNull();
  });
});
