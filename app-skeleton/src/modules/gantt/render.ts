// 甘特渲染（A2 / hhy）——Canvas 2D 分层绘制
//
// 分层（对应任务书 A2「Canvas 2D 分层渲染」）：
//   grid 层：泳道底色 + 竖向网格 + 时间轴刻度（缩放/滚动/尺寸变化时重绘）
//   bar  层：任务条 + 进度填充 + 依赖箭头（数据/筛选变化时重绘）
//   overlay 层：今日线 + 拖拽预览 + 悬停高亮（交互时高频重绘，最轻）
// 只绘制可视范围内的 bar：调用方已用 layoutBars 裁剪，这里再做一次像素裁剪。

import type { GanttScale, Tick } from './scale.ts';
import { buildTicks, clampToViewport } from './scale.ts';
import type { Band, Bar, Lane } from './layout.ts';
import { LANE_HEIGHT, arrowPath } from './layout.ts';
import { BAND_BORDER_ALPHA, BAND_FILL_ALPHA, barVisual, hasMark } from './visual.ts';
import { pickBarTextColor, blendOnBackground } from './bar-text-color.ts';

export const AXIS_HEIGHT = 28;

export interface ThemeColors {
  bg: string;
  surface: string;
  surface2: string;
  text: string;
  textMuted: string;
  border: string;
  danger: string;
  warning: string;
  success: string;
  primary: string;
}

/** 从 CSS 变量读取主题色，读不到时退回契约 css-tokens.md 的默认值 */
export function readTheme(): ThemeColors {
  const fallback: ThemeColors = {
    bg: '#f7f7f8',
    surface: '#ffffff',
    surface2: '#f2f2f3',
    text: '#1f2328',
    textMuted: '#6b7280',
    border: '#e5e7eb',
    danger: '#dc2626',
    warning: '#d97706',
    success: '#16a34a',
    primary: '#4b5563',
  };
  if (typeof window === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
  const cs = getComputedStyle(document.documentElement);
  const pick = (name: string, fb: string): string => {
    const v = cs.getPropertyValue(name).trim();
    return v.length > 0 ? v : fb;
  };
  return {
    bg: pick('--app-bg', fallback.bg),
    surface: pick('--app-surface', fallback.surface),
    surface2: pick('--app-surface-2', fallback.surface2),
    text: pick('--app-text', fallback.text),
    textMuted: pick('--app-text-muted', fallback.textMuted),
    border: pick('--app-border', fallback.border),
    danger: pick('--app-danger', fallback.danger),
    warning: pick('--app-warning', fallback.warning),
    success: pick('--app-success', fallback.success),
    primary: pick('--app-primary', fallback.primary),
  };
}

/** #rrggbb -> rgba(...)；用于进度半透明覆盖 */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return `rgba(75,85,99,${alpha})`;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

/** 按 devicePixelRatio 准备画布，返回 2D 上下文（已按 dpr 缩放） */
export function prepareCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): CanvasRenderingContext2D | null {
  const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  const w = Math.max(1, Math.round(cssWidth));
  const h = Math.max(1, Math.round(cssHeight));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}

export interface GridParams {
  scale: GanttScale;
  lanes: readonly Lane[];
  theme: ThemeColors;
  /** 今日列左缘 x（todayLineX 结果）；有值时给今日列铺一层很淡的底色 */
  todayX?: number | null;
  /** 校历节假日/考试周底色区间（F3 校历标记，v1.0a 预留） */
  shadedRanges?: Array<{ start: string; end: string; color: string }>;
}

/** 时间轴刻度条（独立画布，横向与主体同步滚动） */
export function drawAxis(
  canvas: HTMLCanvasElement,
  params: { scale: GanttScale; theme: ThemeColors },
): void {
  const { scale, theme } = params;
  const ctx = prepareCanvas(canvas, scale.width, AXIS_HEIGHT);
  if (!ctx) return;

  ctx.fillStyle = theme.surface2;
  ctx.fillRect(0, 0, scale.width, AXIS_HEIGHT);
  ctx.strokeStyle = theme.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, AXIS_HEIGHT - 0.5);
  ctx.lineTo(scale.width, AXIS_HEIGHT - 0.5);
  ctx.stroke();

  const ticks = buildTicks(scale);
  ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = theme.textMuted;

  for (const t of ticks) {
    if (t.major) {
      ctx.strokeStyle = theme.border;
      ctx.beginPath();
      ctx.moveTo(Math.round(t.x) + 0.5, 6);
      ctx.lineTo(Math.round(t.x) + 0.5, AXIS_HEIGHT);
      ctx.stroke();
      if (t.label && t.width >= 34) {
        ctx.fillStyle = theme.text;
        ctx.fillText(t.label, t.x + 4, AXIS_HEIGHT / 2);
      }
    }
  }
}

/** 网格层：泳道底色 + 竖线 */
export function drawGrid(
  canvas: HTMLCanvasElement,
  params: GridParams & { height: number },
): void {
  const { scale, lanes, theme, height } = params;
  const ctx = prepareCanvas(canvas, scale.width, height);
  if (!ctx) return;

  ctx.fillStyle = theme.surface;
  ctx.fillRect(0, 0, scale.width, height);

  // 校历阴影（可选）
  if (params.shadedRanges) {
    for (const r of params.shadedRanges) {
      const x0 = Math.max(0, dayX(scale, r.start));
      const x1 = Math.min(scale.width, dayX(scale, r.end) + scale.pxPerDay);
      if (x1 <= x0) continue;
      ctx.fillStyle = r.color;
      ctx.fillRect(x0, 0, x1 - x0, height);
    }
  }

  // 泳道斑马纹
  for (const lane of lanes) {
    ctx.fillStyle = lane.index % 2 === 0 ? theme.surface : theme.surface2;
    ctx.fillRect(0, lane.y, scale.width, lane.height);
    ctx.strokeStyle = theme.border;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(lane.y + lane.height) + 0.5);
    ctx.lineTo(scale.width, Math.round(lane.y + lane.height) + 0.5);
    ctx.stroke();
  }

  // 今日列：很淡的底色带（与选中任务的主色描边拉开层级，避免双组高亮混淆）
  if (params.todayX !== null && params.todayX !== undefined && params.todayX >= 0 && params.todayX <= scale.width) {
    ctx.fillStyle = withAlpha(theme.danger, 0.05);
    ctx.fillRect(params.todayX, 0, scale.pxPerDay, height);
  }

  // 竖向网格线
  const ticks = buildTicks(scale);
  for (const t of ticks) {
    if (!t.major) continue;
    ctx.strokeStyle = theme.border;
    ctx.beginPath();
    ctx.moveTo(Math.round(t.x) + 0.5, 0);
    ctx.lineTo(Math.round(t.x) + 0.5, height);
    ctx.stroke();
  }
}

function dayX(scale: GanttScale, iso: string): number {
  const d = new Date(`${iso}T00:00:00`).getTime() - new Date(`${scale.start}T00:00:00`).getTime();
  return (d / 86_400_000) * scale.pxPerDay;
}

export interface BarParams {
  scale: GanttScale;
  bars: readonly Bar[];
  theme: ThemeColors;
  height: number;
  selectedId?: string;
  /** 有冲突的时间块任务 id（F3 冲突提示） */
  conflictIds?: ReadonlySet<string>;
  /** 依赖箭头（前置 -> 后置） */
  arrows?: ReadonlyArray<{ fromTaskId: string; toTaskId: string }>;
  hoveredId?: string;
  /** 时间块底色带（F1.6：默认视图里时间块以独立图层呈现） */
  bands?: readonly Band[];
}

/** 任务条层：底色带 + 条形 + 进度 + 逾期/优先级/完成标记 + 依赖箭头 */
export function drawBars(canvas: HTMLCanvasElement, params: BarParams): void {
  const { scale, bars, theme, height } = params;
  const ctx = prepareCanvas(canvas, scale.width, height);
  if (!ctx) return;

  // F1.6：时间块先以底色带铺在任务条之下，避免与截止型条互相遮挡
  for (const band of params.bands ?? []) {
    const view = clampToViewport(band.x, band.w, scale.width);
    if (view.w <= 0) continue;
    drawBand(ctx, band, view, theme);
  }

  const byId = new Map(bars.map((b) => [b.taskId, b]));

  // 依赖箭头先画，避免压住条形
  if (params.arrows) {
    ctx.strokeStyle = withAlpha(theme.primary, 0.55);
    ctx.lineWidth = 1.2;
    for (const a of params.arrows) {
      const from = byId.get(a.fromTaskId);
      const to = byId.get(a.toTaskId);
      if (!from || !to) continue; // 有一端被筛掉/在范围外就不画
      const p = arrowPath(from, to);
      drawArrow(ctx, p.x1, p.y1, p.x2, p.y2, withAlpha(theme.primary, 0.55));
    }
  }

  for (const bar of bars) {
    const view = clampToViewport(bar.x, bar.w, scale.width);
    if (view.w <= 0) continue;
    drawBar(ctx, bar, view, theme, params.selectedId === bar.taskId, params.conflictIds?.has(bar.taskId) ?? false);
  }
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, h / 2, w / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** 时间块底色带（F1.6：默认视图里时间块的「独立图层」） */
function drawBand(
  ctx: CanvasRenderingContext2D,
  band: Band,
  view: { x: number; w: number },
  theme: ThemeColors,
): void {
  ctx.save();
  ctx.fillStyle = withAlpha(band.color, BAND_FILL_ALPHA);
  ctx.fillRect(view.x, band.y, view.w, band.h);
  ctx.strokeStyle = withAlpha(band.color, BAND_BORDER_ALPHA);
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  ctx.strokeRect(view.x + 0.5, band.y + 2.5, Math.max(0, view.w - 1), band.h - 5);
  ctx.setLineDash([]);
  // 冲突：带右上角警告点（F3：提示但不禁止保存）
  if (band.conflict && view.w > 8) {
    ctx.fillStyle = theme.warning;
    ctx.beginPath();
    ctx.arc(view.x + view.w - 6, band.y + 7, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBar(
  ctx: CanvasRenderingContext2D,
  bar: Bar,
  view: { x: number; w: number },
  theme: ThemeColors,
  selected: boolean,
  conflict: boolean,
): void {
  const { y, h } = bar;
  // 视觉规则集中在 visual.ts（可单测），这里只做映射
  const v = barVisual({
    status: bar.status,
    progress: bar.progress,
    overdue: bar.overdue,
    highPriority: bar.highPriority,
    locked: bar.locked,
    conflict,
  });

  ctx.save();
  // 已完成：整体降透明度（F1.2）
  ctx.globalAlpha = v.alpha;

  // 条形主体
  roundRect(ctx, view.x, y, view.w, h, 5);
  if (v.body === 'outline') {
    // 未开始：描边 + 低饱和平铺
    ctx.fillStyle = withAlpha(bar.color, 0.12);
    ctx.fill();
    ctx.strokeStyle = bar.color;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  } else {
    ctx.fillStyle = bar.color;
    ctx.fill();
  }

  // 进度填充（半透明覆盖，从左侧起）
  if (v.progressOverlay) {
    const pw = Math.max(0, (view.w * bar.progress) / 100);
    ctx.save();
    roundRect(ctx, view.x, y, view.w, h, 5);
    ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillRect(view.x, y, pw, h);
    ctx.restore();
  }

  // 逾期：红色描边（F1.2）
  if (v.outline === 'danger') {
    ctx.strokeStyle = theme.danger;
    ctx.lineWidth = 1.8;
    roundRect(ctx, view.x, y, view.w, h, 5);
    ctx.stroke();
  }

  // 选中：主色描边 + 外层淡光晕（比今日列的淡底更明确，一眼可区分）
  if (selected) {
    ctx.strokeStyle = withAlpha(theme.primary, 0.35);
    ctx.lineWidth = 5;
    roundRect(ctx, view.x - 2, y - 2, view.w + 4, h + 4, 7);
    ctx.stroke();
    ctx.strokeStyle = theme.primary;
    ctx.lineWidth = 2;
    roundRect(ctx, view.x - 1, y - 1, view.w + 2, h + 2, 6);
    ctx.stroke();
  }

  // 高优先级：左侧色标
  if (hasMark(v, 'priority')) {
    ctx.fillStyle = theme.danger;
    ctx.fillRect(view.x, y, Math.min(3, view.w), h);
  }

  // 时间块：锁形标记（简化绘制的挂锁）
  if (hasMark(v, 'lock')) {
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    const lx = view.x + 5;
    const ly = y + h / 2;
    ctx.fillRect(lx - 2, ly - 1, 5, 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(lx + 0.5, ly - 2, 2, Math.PI, 0);
    ctx.stroke();
  }

  // 冲突提示：右上角警告点
  if (hasMark(v, 'conflict')) {
    ctx.fillStyle = theme.warning;
    ctx.beginPath();
    ctx.arc(view.x + view.w - 5, y + 5, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // 标题（宽度足够才画）
  if (view.w > 46) {
    // A3：文字色不再按状态选，而是按**文字实际所在的底色**算对比度，保证 ≥4.5:1。
    // 注意「未开始」的条是 bar.color 12% 叠在主题背景上（见上面 body==='outline' 分支），
    // 不是 bar.color 实心，所以这里要先合成再选色。
    const textBg =
      v.body === 'outline' ? blendOnBackground(bar.color, theme.bg, 0.12) : bar.color;
    ctx.fillStyle = pickBarTextColor(textBg);
    ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    const textX = view.x + (hasMark(v, 'lock') ? 14 : 6);
    const maxW = view.w - (hasMark(v, 'lock') ? 20 : 10);
    ctx.save();
    ctx.beginPath();
    ctx.rect(textX, y, maxW, h);
    ctx.clip();
    ctx.fillText(bar.title, textX, y + h / 2);
    ctx.restore();
  }

  // 已完成：勾选标记（F1.2「降低透明度 + 勾选标记」）
  if (hasMark(v, 'done') && view.w > 16) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    const cx = view.x + view.w - 9;
    const cy = y + h / 2;
    ctx.beginPath();
    ctx.moveTo(cx - 3.5, cy);
    ctx.lineTo(cx - 1, cy + 2.5);
    ctx.lineTo(cx + 3.5, cy - 2.5);
    ctx.stroke();
  }

  // 逾期感叹标记
  if (hasMark(v, 'overdue') && view.w > 20) {
    ctx.fillStyle = theme.danger;
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', view.x + view.w - 1, y - 2);
  }

  ctx.restore();
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
): void {
  const midX = (x1 + x2) / 2;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.bezierCurveTo(midX, y1, midX, y2, x2, y2);
  ctx.strokeStyle = color;
  ctx.stroke();
  // 箭头
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const size = 5;
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - size * Math.cos(angle - Math.PI / 6), y2 - size * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - size * Math.cos(angle + Math.PI / 6), y2 - size * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export interface OverlayParams {
  scale: GanttScale;
  theme: ThemeColors;
  height: number;
  todayX?: number | null;
  /** 拖拽预览（虚线框） */
  ghost?: { x: number; y: number; w: number; h: number; label?: string } | null;
  /** 空白拖拽新建的选区 */
  marquee?: { x: number; y: number; w: number; h: number } | null;
  hovered?: Bar | null;
}

/** 覆盖层：今日线 + 拖拽预览 + 悬停高亮（交互高频重绘） */
export function drawOverlay(canvas: HTMLCanvasElement, params: OverlayParams): void {
  const { scale, theme, height } = params;
  const ctx = prepareCanvas(canvas, scale.width, height);
  if (!ctx) return;

  // 今日线（F1.1：贯穿全高醒目竖线）
  if (params.todayX !== null && params.todayX !== undefined && params.todayX >= 0 && params.todayX <= scale.width) {
    ctx.strokeStyle = theme.danger;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.round(params.todayX) + 0.5, 0);
    ctx.lineTo(Math.round(params.todayX) + 0.5, height);
    ctx.stroke();
    ctx.fillStyle = theme.danger;
    ctx.beginPath();
    ctx.arc(params.todayX, 6, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 悬停高亮
  if (params.hovered) {
    const b = params.hovered;
    ctx.strokeStyle = withAlpha(theme.primary, 0.5);
    ctx.lineWidth = 1;
    roundRect(ctx, b.x - 1.5, b.y - 1.5, b.w + 3, b.h + 3, 6);
    ctx.stroke();
  }

  // 空白拖拽选区
  if (params.marquee && params.marquee.w > 0) {
    ctx.fillStyle = withAlpha(theme.primary, 0.12);
    ctx.fillRect(params.marquee.x, params.marquee.y, params.marquee.w, params.marquee.h);
    ctx.strokeStyle = withAlpha(theme.primary, 0.6);
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(params.marquee.x, params.marquee.y, params.marquee.w, params.marquee.h);
    ctx.setLineDash([]);
  }

  // 拖拽预览
  if (params.ghost) {
    const g = params.ghost;
    ctx.fillStyle = withAlpha(theme.primary, 0.18);
    ctx.fillRect(g.x, g.y, g.w, g.h);
    ctx.strokeStyle = theme.primary;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(g.x + 0.5, g.y + 0.5, g.w, g.h);
    ctx.setLineDash([]);
    if (g.label) {
      ctx.fillStyle = theme.primary;
      ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textBaseline = 'bottom';
      ctx.fillText(g.label, g.x + 2, g.y - 2);
    }
  }
}

/** 泳道标题（左侧固定列，与主体同高） */
export function drawLaneLabels(
  canvas: HTMLCanvasElement,
  params: { lanes: readonly Lane[]; width: number; height: number; theme: ThemeColors },
): void {
  const { lanes, width, height, theme } = params;
  const ctx = prepareCanvas(canvas, width, height);
  if (!ctx) return;
  ctx.fillStyle = theme.surface;
  ctx.fillRect(0, 0, width, height);

  for (const lane of lanes) {
    // 类型色标
    ctx.fillStyle = lane.color;
    ctx.fillRect(0, lane.y + 8, 3, LANE_HEIGHT - 16);

    ctx.fillStyle = theme.text;
    ctx.font = '12px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(lane.name, 10, lane.y + lane.height / 2);

    ctx.strokeStyle = theme.border;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(lane.y + lane.height) + 0.5);
    ctx.lineTo(width, Math.round(lane.y + lane.height) + 0.5);
    ctx.stroke();
  }

  ctx.strokeStyle = theme.border;
  ctx.beginPath();
  ctx.moveTo(width - 0.5, 0);
  ctx.lineTo(width - 0.5, height);
  ctx.stroke();
}

export type { Tick };
