// 插件宿主页（我的模块）：manifest 校验 + iframe 沙箱 + postMessage 桥 + mock 示例。
// 契约 plugin-protocol-v0.md：v1.0a 不开放外部插件加载，开关默认关闭。

import { useEffect, useRef, useState } from 'react';
import type { PluginManifest } from '@contracts/types';
import { validateManifest } from './manifest';
import { attachPluginBridge } from './bridge';
import { toast } from '../shell-api';
import rawManifest from './mock-hello/manifest.json';
import pluginHtml from './mock-hello/index.html?raw';
import styles from './PluginHostPage.module.css';

export default function PluginHostPage() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [manifest, setManifest] = useState<PluginManifest | null>(null);
  const [error, setError] = useState('');
  const [externalEnabled, setExternalEnabled] = useState(false);

  useEffect(() => {
    const r = validateManifest(rawManifest);
    if (!r.ok) {
      setError(r.reason);
      return;
    }
    setManifest(r.manifest);
  }, []);

  useEffect(() => {
    if (!manifest || !iframeRef.current?.contentWindow) return;
    const detach = attachPluginBridge({
      manifest,
      iframeWindow: iframeRef.current.contentWindow,
      onNotify: (level, message) =>
        toast(`插件：${message}`, level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'info'),
    });
    return detach;
  }, [manifest]);

  return (
    <div>
      <header className="ui-page-head">
        <h1 className="ui-page-title">我的模块</h1>
        <p className="ui-page-sub">
          插件宿主 v0：v1.0a 仅演示宿主壳与数据桥；第三方插件加载开关默认关闭（契约 plugin-protocol-v0）。
        </p>
      </header>

      <label className={styles.switchRow}>
        <input
          type="checkbox"
          checked={externalEnabled}
          onChange={(e) => setExternalEnabled(e.target.checked)}
          disabled
        />
        <span className={styles.muted}>允许加载外部插件（v1.0a 未开放）</span>
      </label>

      {error && <div className={styles.error}>{error}</div>}

      {manifest && (
        <div className={styles.pluginCard}>
          <div className={styles.pluginMeta}>
            <strong>{manifest.name}</strong>
            <span className={styles.muted}>
              {manifest.id} v{manifest.version} · 权限：{manifest.permissions.join('、') || '无'}
            </span>
          </div>
          <iframe
            ref={iframeRef}
            title={manifest.name}
            className={styles.pluginFrame}
            sandbox="allow-scripts"
            srcDoc={pluginHtml}
            style={{
              width: manifest.defaultSize?.w ?? 320,
              height: manifest.defaultSize?.h ?? 200,
            }}
          />
        </div>
      )}
    </div>
  );
}
