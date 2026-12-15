// 横向滚动容器里的「纵向滚轮」转交给页面。
//
// 统计模块有静态边界检查（tests/hygiene/stats-boundaries.test.ts）：只能 import 自己目录 /
// src/shared / src/lib/db，不能直接复用 src/lib/ui/wheel。因此这里保留一份等价实现，
// 只服务统计页的横向表格，避免鼠标停在表格上时整页滚不动。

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