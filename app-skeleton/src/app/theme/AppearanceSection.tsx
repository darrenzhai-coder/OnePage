import { useEffect, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { readTextFile } from '@tauri-apps/plugin-fs';
import { toast } from '../shell-api';
import {
  applyCustomCss,
  getSavedCustomCss,
  getSavedThemePreset,
  previewCustomCss,
  resetCustomCss,
  saveThemePreset,
} from './theme-service';
import { THEME_PRESETS } from './presets';
import styles from './AppearanceSection.module.css';

export default function AppearanceSection() {
  const [presetId, setPresetId] = useState('cupertino-light');
  const [css, setCss] = useState('');
  const [previewCss, setPreviewCss] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    getSavedThemePreset().then(setPresetId).catch(() => undefined);
    getSavedCustomCss().then(setCss).catch(() => undefined);
  }, []);

  const onPickPreset = async (id: string) => {
    setPresetId(id);
    try {
      await saveThemePreset(id);
    } catch (e) {
      toast(`主题保存失败：${String(e)}`, 'error');
    }
  };

  const onImportFile = async () => {
    try {
      const path = await openDialog({
        filters: [{ name: 'CSS', extensions: ['css'] }],
        multiple: false,
      });
      if (!path) return;
      const text = await readTextFile(path as string);
      setCss(text);
      setError('');
    } catch (e) {
      toast(`读取文件失败：${String(e)}`, 'error');
    }
  };

  const onPreview = () => {
    const r = previewCustomCss(css);
    if (!r.ok) {
      setError(r.reason ?? '校验失败');
      setPreviewCss('');
      return;
    }
    setError('');
    setPreviewCss(r.scopedCss ?? '');
  };

  const onApply = async () => {
    const r = await applyCustomCss(css);
    if (!r.ok) {
      setError(r.reason ?? '校验失败');
      return;
    }
    setError('');
    toast('自定义 CSS 已应用并保存', 'ok');
  };

  const onReset = async () => {
    await resetCustomCss();
    setCss('');
    setPreviewCss('');
    setError('');
    toast('已恢复默认主题', 'ok');
  };

  return (
    <section>
      <h3>预置主题</h3>
      <p className={styles.hint}>
        4 套配色与动效参考 Apple / OpenAI / Linear / Notion，点击卡片立即生效并保存到本机。
      </p>
      <div className={styles.presetGrid}>
        {THEME_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`${styles.presetCard} ${presetId === p.id ? styles.presetCardActive : ''}`}
            onClick={() => void onPickPreset(p.id)}
            aria-pressed={presetId === p.id}
            onMouseMove={(e) => {
              const el = e.currentTarget;
              const rect = el.getBoundingClientRect();
              el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
              el.style.setProperty('--my', `${e.clientY - rect.top}px`);
            }}
          >
            <span
              className={styles.swatch}
              style={{ background: p.vars['--app-bg'] ?? '#fff', borderColor: p.vars['--app-border'] }}
            >
              <span
                className={styles.swatchPanel}
                style={{
                  background: p.vars['--app-surface'] ?? '#fff',
                  borderColor: p.vars['--app-border'],
                }}
              >
                <span
                  className={styles.swatchBar}
                  style={{ background: p.vars['--app-primary'] }}
                />
                <span
                  className={styles.swatchLine}
                  style={{ background: p.vars['--app-text-muted'] }}
                />
                <span
                  className={styles.swatchLineShort}
                  style={{ background: p.vars['--app-text-muted'] }}
                />
              </span>
            </span>
            <span className={styles.presetHead}>
              <span className={styles.presetName}>{p.name}</span>
              <span className={styles.presetSource}>{p.source}</span>
            </span>
            <span className={styles.presetTagline}>{p.tagline}</span>
            <span className={styles.tagRow}>
              {p.tags.map((t) => (
                <span key={t} className={styles.tag}>
                  {t}
                </span>
              ))}
            </span>
          </button>
        ))}
      </div>

      <hr className={styles.divider} />

      <h3>自定义 CSS（CherryStudio 兼容）</h3>
      <p className={styles.hint}>
        仅允许覆盖主题变量与选择器；@import、外部 url()、expression、javascript: 等将被拒绝（≤200KB）。
        自定义 CSS 在预置主题之后生效，可再次「恢复默认」清空。
      </p>
      <textarea
        className={styles.editor}
        value={css}
        onChange={(e) => setCss(e.target.value)}
        placeholder={`:root {\n  --app-primary: #2563eb;\n}`}
        spellCheck={false}
      />
      {error && <div className={styles.error}>已拒绝：{error}</div>}
      <div className={styles.actions}>
        <button onClick={onImportFile}>从文件导入…</button>
        <button onClick={onPreview} disabled={!css.trim()}>预览</button>
        <button onClick={onApply} disabled={!css.trim()}>应用并保存</button>
        <button onClick={onReset}>恢复默认</button>
      </div>
      {previewCss && (
        <div className={styles.previewBox}>
          <div className={styles.previewTitle}>预览（仅本页生效）</div>
          <style>{previewCss}</style>
          <div className="css-preview-scope">
            <div className={styles.previewCard}>
              <div className={styles.previewCardTitle}>示例卡片标题</div>
              <div className={styles.previewMuted}>次要文字示例</div>
              <button className={styles.previewPrimary}>主按钮</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
