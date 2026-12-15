// D2-1（规格书行 898「点击通知能定位任务」）：
// Rust 侧点击回调拿到任务 id 后广播 `notification:open-task`，payload 形如 `{ taskId: "<uuid>" }`。
// 这里把「从 payload 里取任务 id」抽成纯函数，好让「取不到就退化为打开任务页」这条失败路径可单测。
//
// 失败路径约束：任何非字符串 / 空串 / 缺字段的 payload 都必须返回 null（而不是抛错或返回空串），
// 否则前端会用 undefined 去打开详情抽屉，表现为「点了没反应」且没有日志。

export function taskIdFromNotificationPayload(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  if (!('taskId' in payload)) return null;
  const value = (payload as { taskId?: unknown }).taskId;
  return typeof value === 'string' && value.length > 0 ? value : null;
}
