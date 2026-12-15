// 详情抽屉的键盘可达性（A3 / hhy，对应任务书 A3-5「详情抽屉可用键盘操作」）
//
// 原实现只有 Esc 关闭，Tab 顺序靠 DOM 自然顺序、且能 Tab 到抽屉外的元素（无焦点陷阱）。
// 这里把「索引怎么走」抽成纯函数（可单测），DOM 绑定只做三件事：
//   1) 打开时把焦点放到第一个可交互元素；
//   2) Tab / Shift+Tab 在抽屉内循环（焦点陷阱）；
//   3) ↑/↓ 在字段之间移动，Ctrl+Enter 提交并关闭。

/** 抽屉内可交互元素的选择器（与原生表单控件一致，不含 tabindex=-1） */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * 在 [0, count) 内按 delta 移动索引，首尾环绕。
 * count <= 0 时返回 -1（表示没有可聚焦元素）。
 */
export function nextFocusIndex(current: number, count: number, delta: 1 | -1): number {
  if (count <= 0) return -1;
  const from = current < 0 || current >= count ? (delta > 0 ? -1 : count) : current;
  const next = from + delta;
  return (next + count) % count;
}

/** Tab / Shift+Tab：是否走到首/尾（需要手动环绕） */
export function tabTarget(current: number, count: number, shift: boolean): { next: number; wraps: boolean } {
  if (count <= 0) return { next: -1, wraps: false };
  if (shift) {
    const wraps = current <= 0;
    return { next: wraps ? count - 1 : current - 1, wraps };
  }
  const wraps = current >= count - 1;
  return { next: wraps ? 0 : current + 1, wraps };
}

/** Ctrl/Cmd + Enter：详情抽屉的「提交并关闭」 */
export function isSaveShortcut(e: { key: string; ctrlKey?: boolean; metaKey?: boolean }): boolean {
  return e.key === 'Enter' && (e.ctrlKey === true || e.metaKey === true);
}

/** ↑/↓ 是否用于字段间移动（不拦截输入框内的文本编辑键） */
export function isFieldNavKey(e: { key: string; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }): 1 | -1 | 0 {
  if (e.altKey || e.ctrlKey || e.metaKey) return 0;
  if (e.key === 'ArrowDown') return 1;
  if (e.key === 'ArrowUp') return -1;
  return 0;
}

/** 收集容器内当前可聚焦的元素（按 DOM 顺序，滤掉不可见元素） */
export function collectFocusables(root: HTMLElement | null): HTMLElement[] {
  if (!root) return [];
  const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  // 用 getClientRects 判断可见性：offsetParent 在 position:fixed 的容器里会误判为不可见
  return nodes.filter((el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0);
}

/** 当前焦点在列表中的下标；不在容器内返回 -1 */
export function indexOfActive(focusables: readonly HTMLElement[], active: Element | null): number {
  if (!active) return -1;
  return focusables.findIndex((el) => el === active);
}

/**
 * 在容器内移动焦点；返回是否移动成功。
 * 用于 ↑/↓ 字段导航与打开时的初始聚焦（delta 任意，内部夹取到首/尾）。
 */
export function moveFocusWithin(root: HTMLElement | null, delta: 1 | -1): boolean {
  const focusables = collectFocusables(root);
  if (focusables.length === 0) return false;
  const current = indexOfActive(focusables, document.activeElement);
  const next = nextFocusIndex(current, focusables.length, delta);
  if (next < 0) return false;
  focusables[next].focus();
  return true;
}
