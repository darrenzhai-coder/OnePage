// B1 快速录入 · 模块页面
//
// 这个页面有两个身份：
//   1. 主窗里的「快速录入」入口（导航可见，便于演示与自测）；
//   2. 独立小窗（open_quick_capture）里由 zfk 加载的同一套组件，用 compact 模式。
// 保持组件与页面分离，小窗接入时不需要改这里。

import { useCallback, useEffect, useState } from 'react';
import QuickCapturePanel from './QuickCapturePanel';
import {
  ACCELERATOR_CANDIDATES,
  DEFAULT_ACCELERATOR,
  humanizeAccelerator,
  isTauriRuntime,
  loadAccelerator,
  registerShortcut,
  saveAccelerator,
  unregisterShortcut,
} from './hotkey';
import type { ShortcutResult } from './hotkey';
import styles from './quick-capture.module.css';

export default function QuickCapturePage() {
  const [accelerator, setAccelerator] = useState(loadAccelerator);
  const [shortcut, setShortcut] = useState<ShortcutResult | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback(
    async (next: string) => {
      setBusy(true);
      try {
        const result = await registerShortcut(next);
        setShortcut(result);
        if (result.ok) {
          saveAccelerator(result.accelerator);
          setAccelerator(result.accelerator);
        }
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  // 进页面自动注册一次：热键是 B1 的主入口，不该让用户手动点一下才能用
  useEffect(() => {
    void apply(loadAccelerator());
  }, [apply]);

  const release = useCallback(async () => {
    setBusy(true);
    try {
      setShortcut(await unregisterShortcut(accelerator));
    } finally {
      setBusy(false);
    }
  }, [accelerator]);

  const fallbackSuggestion = accelerator !== DEFAULT_ACCELERATOR ? DEFAULT_ACCELERATOR : ACCELERATOR_CANDIDATES[1];

  return (
    <div className={styles.page}>
      <header className="ui-page-head">
        <h1 className="ui-page-title">快速录入</h1>
        <p className="ui-page-sub">一行字 → 回车 → 落库。</p>
      </header>

      <section className={styles.statusCard}>
        <h3>全局热键</h3>
        <div className={styles.hotkeyRow}>
          <span className={styles.hotkeyKey}>{humanizeAccelerator(accelerator)}</span>
          <span
            className={
              shortcut === null ? styles.qcpHint : shortcut.ok ? styles.hotkeyOk : styles.hotkeyBad
            }
          >
            {shortcut === null ? '正在注册…' : shortcut.message}
          </span>
        </div>

        <div className={styles.hotkeyRow}>
          <label className={styles.qcpHint}>
            改键：
            <select
              className={styles.hotkeySelect}
              value={accelerator}
              onChange={(e) => void apply(e.target.value)}
              disabled={busy}
            >
              {[...new Set([accelerator, ...ACCELERATOR_CANDIDATES])].map((option) => (
                <option key={option} value={option}>
                  {humanizeAccelerator(option)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={styles.qcpChip}
            onClick={() => void apply(fallbackSuggestion)}
            disabled={busy}
          >
            换一个组合
          </button>
          <button type="button" className={styles.qcpChip} onClick={() => void release()} disabled={busy}>
            取消注册
          </button>
        </div>

        {shortcut !== null && !shortcut.ok && (
          <p className={styles.qcpHint}>热键不可用时，页面内的录入框仍然能用。</p>
        )}
      </section>

      <QuickCapturePanel />

      {import.meta.env.DEV && (
        <section className={styles.statusCard}>
          <h3>原生能力接入状态</h3>
          <ul>
            <li>
              全局热键 <code>register_shortcut</code> ——{' '}
              <b>{shortcut?.ok ? '已接通' : isTauriRuntime() ? '待 zfk 交付' : '浏览器环境不可用'}</b>
            </li>
            <li>
              独立小窗 <code>open_quick_capture</code> —— <b>待 zfk 交付</b>；小窗内容已备好
              （<code>QuickCaptureWindow</code>）
            </li>
            <li>
              剪贴板 <code>clipboard-manager</code> —— <b>需要 allow-read-text</b>
              （插件默认不授权任何命令，见申请单 A4）
            </li>
            <li>
              数据层 <code>TaskRepo</code> —— <b>当前用 mock 顶替</b>（等 hhy 的 A1）
            </li>
          </ul>
        </section>
      )}
    </div>
  );
}
