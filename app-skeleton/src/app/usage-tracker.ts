// F16.5 本地使用计数：纯本地、不外发。
// 关键功能调用点统一走 trackUsage；浏览器预览 / mock 环境没有计数表，静默跳过。

import { getRepos, newId, todayISO } from '@/lib/db';

let sessionId: string | null = null;

/** 每次应用启动生成一个会话 ID（F16.5 口径：日期 + 会话 + 功能 + 事件） */
function currentSessionId(): string {
  if (!sessionId) sessionId = newId();
  return sessionId;
}

/** 关键功能埋点：计数失败（含非 Tauri 环境）不影响业务流程 */
export function trackUsage(featureId: string, eventType = 'use'): void {
  void getRepos()
    .then((repos) => repos.counters.incr(featureId, eventType, currentSessionId(), todayISO()))
    .catch(() => undefined);
}
