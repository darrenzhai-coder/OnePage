// 主题服务：自定义 CSS 的应用 / 预览 / 恢复 / 持久化（契约 css-tokens.md）
// 存储 key：theme.customCss（经设置端口，hhy repository 就位后自动落到 settings 表）

import { filterCustomCss, scopeCssForPreview } from './css-filter';
import { getSettingValue, setSettingValue } from '../settings-port';
import { DEFAULT_PRESET_ID, getPreset, type ThemePreset } from './presets';

export const CUSTOM_CSS_KEY = 'theme.customCss';
export const THEME_PRESET_KEY = 'theme.preset';
const STYLE_TAG_ID = 'custom-theme-css';

export interface ApplyResult {
  ok: boolean;
  reason?: string;
}

/* ------------------------------ 预置主题 ------------------------------ */

let switchTimer: ReturnType<typeof setTimeout> | null = null;

/** 立即把预置主题写到 :root（不落盘）；320ms 内开启全站颜色过渡 */
export function applyPreset(preset: ThemePreset): void {
  const root = document.documentElement;
  // 「Smooth Theme Switch」：只在切换窗口内接管过渡，平时不给全站加 transition
  root.dataset.themeSwitching = '1';
  for (const [key, value] of Object.entries(preset.vars)) {
    root.style.setProperty(key, value);
  }
  root.dataset.theme = preset.id;
  root.style.colorScheme = preset.mode;
  // 画布（甘特）等非 CSS 渲染层需要知道主题已变，重新读取颜色
  window.dispatchEvent(new Event('onepage:theme-change'));

  if (switchTimer) clearTimeout(switchTimer);
  switchTimer = setTimeout(() => {
    delete root.dataset.themeSwitching;
    switchTimer = null;
  }, 340);
}

/** P4：用户未显式选择主题时，跟随系统明暗（深色 → 深空预设） */
function systemDefaultPresetId(): string {
  const dark =
    typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  return dark ? 'linear-night' : DEFAULT_PRESET_ID;
}

/** 启动时调用：读取持久化的预置主题；无记录时跟随系统 */
export async function applySavedTheme(): Promise<void> {
  const saved = await getSettingValue(THEME_PRESET_KEY);
  applyPreset(getPreset(saved ?? systemDefaultPresetId()));
}

/** 应用并持久化预置主题 */
export async function saveThemePreset(id: string): Promise<void> {
  const preset = getPreset(id);
  applyPreset(preset);
  await setSettingValue(THEME_PRESET_KEY, preset.id);
}

export async function getSavedThemePreset(): Promise<string> {
  return (await getSettingValue(THEME_PRESET_KEY)) ?? systemDefaultPresetId();
}

/** 启动时调用：读取持久化的自定义 CSS 并注入 */
export async function applySavedCustomCss(): Promise<void> {
  const saved = await getSettingValue(CUSTOM_CSS_KEY);
  if (saved && filterCustomCss(saved).ok) {
    injectStyle(saved);
  }
}

/** 校验并保存 + 全量应用（不刷新页面） */
export async function applyCustomCss(css: string): Promise<ApplyResult> {
  const check = filterCustomCss(css);
  if (!check.ok) return { ok: false, reason: check.reason };
  injectStyle(css);
  await setSettingValue(CUSTOM_CSS_KEY, css);
  return { ok: true };
}

/** 预览：返回作用域化后的 CSS（由设置页挂到 .css-preview-scope 容器），不落盘 */
export function previewCustomCss(css: string): ApplyResult & { scopedCss?: string } {
  const check = filterCustomCss(css);
  if (!check.ok) return { ok: false, reason: check.reason };
  return { ok: true, scopedCss: scopeCssForPreview(css) };
}

/** 恢复默认：清除设置并移除注入 */
export async function resetCustomCss(): Promise<void> {
  document.getElementById(STYLE_TAG_ID)?.remove();
  await setSettingValue(CUSTOM_CSS_KEY, '');
}

/** 当前已保存的自定义 CSS（供设置页回显） */
export async function getSavedCustomCss(): Promise<string> {
  return (await getSettingValue(CUSTOM_CSS_KEY)) ?? '';
}

function injectStyle(css: string): void {
  let tag = document.getElementById(STYLE_TAG_ID) as HTMLStyleElement | null;
  if (!tag) {
    tag = document.createElement('style');
    tag.id = STYLE_TAG_ID;
    document.head.appendChild(tag);
  }
  tag.textContent = css;
}
