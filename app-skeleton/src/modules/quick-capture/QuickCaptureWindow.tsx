// B1 · 独立小窗挂载点
//
// 给 zfk 用：open_quick_capture 打开的新窗口，只需要把这一组件挂到根节点上。
// 约定（建议写进 ipc-commands.md）：
//   window label = quick-capture
//   URL          = index.html?window=quick-capture
//   尺寸          ≈ 520 × 132，alwaysOnTop
// 前端识别 ?window=quick-capture 后渲染本组件即可，其余逻辑与主窗完全一致。

import { useEffect } from 'react';
import QuickCapturePanel from './QuickCapturePanel';
import { isTauriRuntime } from './hotkey';
import styles from './quick-capture.module.css';

export function isQuickCaptureWindow(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('window') === 'quick-capture';
  } catch {
    return false;
  }
}

async function closeSelf(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  } catch {
    /* 关不掉也不该阻塞录入 */
  }
}

export default function QuickCaptureWindow() {
  // 无边框小窗没有系统标题栏：Esc 必须在窗口级兜底（输入框失焦时也要能关）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        void closeSelf();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className={styles.winWrap}>
      <div className={styles.winTitlebar} data-tauri-drag-region>
        <span className={styles.winTitle} data-tauri-drag-region>
          快速录入
        </span>
        <button
          type="button"
          className={styles.winClose}
          title="关闭（Esc）"
          aria-label="关闭"
          onClick={() => void closeSelf()}
        >
          ×
        </button>
      </div>
      <QuickCapturePanel
        compact
        autoFocus
        onCreated={() => {
          // 落库成功先让「已添加」反馈可见（900ms），再自动关窗；
          // 原来建成即关，用户看不到任何反馈，误以为「回车没反应」
          window.setTimeout(() => void closeSelf(), 900);
        }}
        onEscape={() => void closeSelf()}
      />
    </div>
  );
}
