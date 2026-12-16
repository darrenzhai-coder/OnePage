// 预置主题（C1）：4 套参考自 Apple / OpenAI / Linear / Notion 的配色 + 动效 token
//
// 设计约束：
// 1) 只通过 CSS 变量覆盖，模块代码零改动；
// 2) 动效统一走 --app-motion-* 与 --app-ease-*，默认 90–360ms，避免拖慢操作；
// 3) 深色主题同时设置 color-scheme，保证滚动条 / 原生控件跟随。

export type ThemeMode = 'light' | 'dark';

export interface ThemePreset {
  id: string;
  name: string;
  /** 参考来源（对外展示用） */
  source: string;
  /** 一句话定位 */
  tagline: string;
  /** 优缺点摘要（外观页展示，完整表格见开发日志） */
  description: string;
  tags: string[];
  mode: ThemeMode;
  vars: Record<string, string>;
}

const MOTION_CALM = {
  '--app-motion-fast': '120ms',
  '--app-motion-base': '180ms',
  '--app-motion-slow': '240ms',
  '--app-ease-standard': 'cubic-bezier(0.4, 0, 0.2, 1)',
  '--app-ease-out': 'cubic-bezier(0.16, 1, 0.3, 1)',
};

const MOTION_APPLE = {
  '--app-motion-fast': '140ms',
  '--app-motion-base': '240ms',
  '--app-motion-slow': '360ms',
  '--app-ease-standard': 'cubic-bezier(0.25, 0.1, 0.25, 1)',
  '--app-ease-out': 'cubic-bezier(0.25, 1, 0.35, 1)',
};

const MOTION_OPENAI = {
  '--app-motion-fast': '90ms',
  '--app-motion-base': '140ms',
  '--app-motion-slow': '200ms',
  '--app-ease-standard': 'cubic-bezier(0.4, 0, 0.2, 1)',
  '--app-ease-out': 'cubic-bezier(0.3, 0, 0.1, 1)',
};

const MOTION_LINEAR = {
  '--app-motion-fast': '100ms',
  '--app-motion-base': '160ms',
  '--app-motion-slow': '220ms',
  '--app-ease-standard': 'cubic-bezier(0.2, 0, 0, 1)',
  '--app-ease-out': 'cubic-bezier(0.16, 1, 0.3, 1)',
};

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'cupertino-light',
    name: '柔光',
    source: 'Apple · Cupertino',
    tagline: '大面积留白、柔和投影、克制的蓝色强调',
    description:
      '优点：最耐看，长时间阅读不疲劳；圆角与阴影层次自然，适合默认。缺点：对比度偏低，密集表格里分隔感弱。',
    tags: ['浅色', '柔和投影', '大圆角'],
    mode: 'light',
    vars: {
      '--app-bg': '#f5f5f7',
      '--app-surface': '#ffffff',
      '--app-surface-2': '#ececee',
      '--app-text': '#1d1d1f',
      '--app-text-muted': '#6e6e73',
      '--app-border': '#d2d2d7',
      '--app-primary': '#0071e3',
      '--app-primary-hover': '#0077ed',
      '--app-primary-soft': 'rgba(0, 113, 227, 0.1)',
      // P1 可访问性：主色上的文字色（白字对 #0071e3 ≥4.5:1）与状态提示软底
      '--app-on-primary': '#ffffff',
      '--app-danger-soft': '#fdecea',
      '--app-warning-soft': '#fdf3e1',
      '--app-success-soft': '#e9f6ee',
      '--app-danger': '#e5342b',
      '--app-warning': '#b25000',
      '--app-success': '#1d7a37',
      '--app-urgency-red': '#e5342b',
      '--app-urgency-orange': '#bf5206',
      '--app-urgency-yellow': '#a16207',
      '--app-urgency-green': '#1d7a37',
      '--app-radius-sm': '6px',
      '--app-radius-md': '10px',
      '--app-radius-lg': '16px',
      '--app-shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.04)',
      '--app-shadow-md': '0 8px 28px rgba(0, 0, 0, 0.08)',
      '--app-font': '-apple-system, "SF Pro Text", "Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
      ...MOTION_APPLE,
    },
  },
  {
    id: 'openai-mono',
    name: '纸白',
    source: 'OpenAI · Mono',
    tagline: '纯黑白、细描边、没有多余装饰',
    description:
      '优点：信息密度最高，几乎零视觉噪音，加载与渲染最轻；缺点：缺少层级提示，长期使用偏冷。',
    tags: ['极简', '高对比', '零阴影'],
    mode: 'light',
    vars: {
      '--app-bg': '#ffffff',
      '--app-surface': '#ffffff',
      '--app-surface-2': '#f7f7f8',
      '--app-text': '#0d0d0d',
      '--app-text-muted': '#6b6b6b',
      '--app-border': '#e5e5e5',
      '--app-primary': '#0d0d0d',
      '--app-primary-hover': '#333333',
      '--app-primary-soft': '#f0f0f0',
      '--app-on-primary': '#ffffff',
      '--app-danger-soft': '#fbeae8',
      '--app-warning-soft': '#f8efdd',
      '--app-success-soft': '#e6f4ef',
      '--app-danger': '#c22b1f',
      '--app-warning': '#8a5a00',
      '--app-success': '#0f7a5c',
      '--app-urgency-red': '#c22b1f',
      '--app-urgency-orange': '#9a4a00',
      '--app-urgency-yellow': '#7a6200',
      '--app-urgency-green': '#0f7a5c',
      '--app-radius-sm': '4px',
      '--app-radius-md': '8px',
      '--app-radius-lg': '12px',
      '--app-shadow-sm': '0 0 0 rgba(0, 0, 0, 0)',
      '--app-shadow-md': '0 8px 24px rgba(0, 0, 0, 0.06)',
      '--app-font': 'Inter, "Söhne", "Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
      ...MOTION_OPENAI,
    },
  },
  {
    id: 'linear-night',
    name: '深空',
    source: 'Linear · Dark',
    tagline: '深灰底 + 靛紫强调，夜间工作不刺眼',
    description:
      '优点：长时夜间使用最舒适，强调色辨识度高；缺点：深色下细字重易发虚，截图/打印不友好。',
    tags: ['深色', '靛紫', '夜间'],
    mode: 'dark',
    vars: {
      '--app-bg': '#0d0d12',
      '--app-surface': '#16161d',
      '--app-surface-2': '#1f1f27',
      '--app-text': '#f7f8f8',
      '--app-text-muted': '#8a8f98',
      '--app-border': '#2a2a33',
      '--app-primary': '#5e6ad2',
      '--app-primary-hover': '#6e79e0',
      '--app-primary-soft': 'rgba(94, 106, 210, 0.18)',
      '--app-on-primary': '#ffffff',
      // P1：深空下主色作小字文字（3.83:1 不达标）时改用更亮的文字主色（≥4.5:1）
      '--app-primary-text': '#8f97ec',
      // P1：深色主题的状态提示必须用暗色软底，淡色底配亮状态字仅 2.43:1
      '--app-danger-soft': 'rgba(248, 81, 73, 0.16)',
      '--app-warning-soft': 'rgba(210, 153, 34, 0.16)',
      '--app-success-soft': 'rgba(63, 185, 80, 0.16)',
      '--app-danger': '#f85149',
      '--app-warning': '#d29922',
      '--app-success': '#3fb950',
      '--app-urgency-red': '#f85149',
      '--app-urgency-orange': '#db6d28',
      '--app-urgency-yellow': '#d29922',
      '--app-urgency-green': '#3fb950',
      '--app-radius-sm': '6px',
      '--app-radius-md': '10px',
      '--app-radius-lg': '14px',
      '--app-shadow-sm': '0 1px 2px rgba(0, 0, 0, 0.4)',
      '--app-shadow-md': '0 12px 32px rgba(0, 0, 0, 0.5)',
      '--app-font': 'Inter, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
      ...MOTION_LINEAR,
    },
  },
  {
    id: 'notion-paper',
    name: '暖纸',
    source: 'Notion · Paper',
    tagline: '暖白底 + 墨黑字，像纸质笔记本',
    description:
      '优点：暖色底降低屏幕冷感，适合阅读型页面（统计/回顾）；缺点：彩色强调少，图表配色需另配。',
    tags: ['浅色', '暖白', '纸感'],
    mode: 'light',
    vars: {
      '--app-bg': '#fbfbfa',
      '--app-surface': '#ffffff',
      '--app-surface-2': '#f1f1ef',
      '--app-text': '#37352f',
      '--app-text-muted': '#787774',
      '--app-border': '#e9e9e7',
      // P1：原主色 #2383e2 白字仅 3.88:1，加深到 #1b6fc4（白字 ≥4.5:1）
      '--app-primary': '#1b6fc4',
      '--app-primary-hover': '#155a9f',
      '--app-primary-soft': 'rgba(27, 111, 196, 0.1)',
      '--app-on-primary': '#ffffff',
      '--app-danger-soft': '#faeceb',
      '--app-warning-soft': '#f7efdf',
      '--app-success-soft': '#eaf2ed',
      '--app-danger': '#d44c47',
      // P1：#b07d1a 混合正文色后对软底仅 4.38:1，加深到 #96650f（实测 ≥4.5）
      '--app-warning': '#96650f',
      '--app-success': '#448361',
      '--app-urgency-red': '#d44c47',
      '--app-urgency-orange': '#bc5a12',
      '--app-urgency-yellow': '#9a6a00',
      '--app-urgency-green': '#448361',
      '--app-radius-sm': '4px',
      '--app-radius-md': '6px',
      '--app-radius-lg': '10px',
      '--app-shadow-sm': '0 1px 2px rgba(15, 15, 15, 0.03)',
      '--app-shadow-md': '0 4px 14px rgba(15, 15, 15, 0.07)',
      '--app-font': 'ui-sans-serif, -apple-system, "Segoe UI", "Microsoft YaHei", system-ui, sans-serif',
      ...MOTION_CALM,
    },
  },
];

export const DEFAULT_PRESET_ID = 'cupertino-light';

export function getPreset(id: string | null | undefined): ThemePreset {
  return THEME_PRESETS.find((p) => p.id === id) ?? THEME_PRESETS[0];
}
