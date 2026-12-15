// 横向滚动容器里的「纵向滚轮」转交给页面，避免鼠标停在时间轴/课表网格上时整页滚不动。
//
// 背景：全局 `* { overscroll-behavior: contain }` 会切断滚动链，横向容器里的纵向滚轮
// 既不能滚动自己（纵向没有溢出），也无法传给外层 `.content`，表现就是「滚轮没反应」。
// 这里用原生监听（passive: false）显式把纵向滚轮交给最近的可滚动祖先。

function findScrollableAncestor(from: HTMLElement): HTMLElement | null {
  let el = from.parentElement;
  while (el) {
    const style = window.getComputedStyle(el);
    const scrollable =
      /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
    if (scrollable) return el;
    el = el.parentElement;
  }
  const doc = document.scrollingElement as HTMLElement | null;
  return doc && doc.scrollHeight > doc.clientHeight + 1 ? doc : null;
}

/**
 * 在横向滚动容器上挂载「纵向滚轮 → 页面滚动」的转交逻辑。
 * 返回清理函数，供 useEffect 使用。
 *
 * 保留的交互：
 * - Ctrl / ⌘ + 滚轮：不处理（工作台用它切换日/周/月视图，浏览器用它缩放）
 * - Shift + 滚轮：不处理（横向滚动）
 * - 纯横向滚轮（|deltaX| ≥ |deltaY|）：不处理
 */
export function forwardVerticalWheel(el: HTMLElement | null): () => void {
  if (!el) return () => {};
  const onWheel = (e: WheelEvent): void => {
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const page = findScrollableAncestor(el);
    if (!page) return;
    // deltaMode: 0=像素 1=行 2=页
    const dy =
      e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * page.clientHeight : e.deltaY;
    if (dy === 0) return;
    e.preventDefault();
    page.scrollTop += dy;
  };
  el.addEventListener('wheel', onWheel, { passive: false });
  return () => el.removeEventListener('wheel', onWheel);
}