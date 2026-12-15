// A3（规格书 §7.2 行 947 的「文字与任务条对比度 ≥ 4.5:1」子句）
//
// 旧实现按**状态**选文字色：
//   visual.ts:75   titleColor: notStarted ? 'type' : 'white'
//   render.ts:392  fillStyle = titleColor === 'type' ? bar.color : '#ffffff'
// 于是「已开始/已完成」的任务一律白字。实测默认类型 #9ca3af 上的白字只有 2.54:1，
// 远低于 4.5:1 —— 这不是缺测量，是读不出来。
//
// 现在的做法：按 WCAG 相对亮度，在「白」与「黑」之间挑对比度更高的那个。
//
// 为什么深色端用 #000000 而不是 #111111：
//   设条色亮度 L，白字对比度 = 1.05/(L+0.05)，深字对比度 = (L+0.05)/(Ld+0.05)，
//   两者的交点就是「最坏情况」。代入 Ld=0.0056(#111111) 交点处只有 4.345:1（不达标），
//   代入 Ld=0(#000000) 交点处 4.583:1（达标）。
//   全色域粗扫实测：rgb(195,15,255) 用 #111111 最坏 4.35:1；rgb(225,45,15) 用 #000000 最坏 4.58:1。
//   所以固定用 #000000，才能对**任意**条色都保证 ≥4.5:1。

/** 任务条上可选的文字色：纯白或纯黑（不用 #111，见文件头说明） */
export type BarTextColor = '#ffffff' | '#000000';

const WHITE = '#ffffff';
const BLACK = '#000000';

function channelToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** 解析 #rgb / #rrggbb；非法输入返回 null（调用方据此回退到白字） */
function parseHex(hex: string): [number, number, number] | null {
  const h = hex.trim().replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (full.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/** WCAG 相对亮度（0 = 黑，1 = 白） */
export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb;
  return (
    0.2126 * channelToLinear(r) + 0.7152 * channelToLinear(g) + 0.0722 * channelToLinear(b)
  );
}

/** 两个颜色之间的 WCAG 对比度（1..21） */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * 给定任务条底色，返回对比度更高的文字色。
 *
 * 失败路径：非法色值（空串、拼错的 hex）按「黑条」处理并返回白字——
 * 宁可白字压坏看，也不要返回 undefined 让 canvas 保持上一次的 fillStyle，
 * 那会画出读者完全无法解释的颜色。
 */
export function pickBarTextColor(barColor: string): BarTextColor {
  if (!parseHex(barColor)) return WHITE;
  return contrastRatio(barColor, BLACK) >= contrastRatio(barColor, WHITE) ? BLACK : WHITE;
}

function toHex(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
}

/**
 * 把 fg 以 alpha 叠在 bg 上，返回合成后的不透明色（#rrggbb）。
 *
 * 为什么需要它：甘特里「未开始」的任务条不是用类型色实心填充，而是
 * `withAlpha(bar.color, 0.12)` 的淡色叠在主题背景上（render.ts drawBar）。
 * 文字实际坐在这个**合成色**上，所以对比度必须按合成色算；
 * 直接拿 bar.color 算，会在深色类型上选出白字、压在接近白色的淡底上（读不出来）。
 */
export function blendOnBackground(fg: string, bg: string, alpha: number): string {
  const f = parseHex(fg);
  const b = parseHex(bg);
  if (!f || !b) return bg;
  const a = Math.max(0, Math.min(1, alpha));
  const mix = (i: number): number => f[i] * a + b[i] * (1 - a);
  return `#${toHex(mix(0))}${toHex(mix(1))}${toHex(mix(2))}`;
}
