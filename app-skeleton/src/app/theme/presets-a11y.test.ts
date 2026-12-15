// 规格书 §7.2 行 947：色板相邻色 ΔE ≥ 20；正文与背景对比度 ≥ 4.5:1
//
// 对 4 套预置主题做机器校验：
//   - --app-text 与 --app-bg / --app-surface 的 WCAG 对比度 ≥ 4.5（正文可读性）
//   - 紧迫度色板（红→橙→黄→绿）相邻两色 CIE76 ΔE ≥ 20（色阶可区分）

import { describe, expect, it } from 'vitest';
import { THEME_PRESETS } from './presets';

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`非法颜色：${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function srgbToLinear(c: number): number {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

/** WCAG 相对亮度 */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(srgbToLinear) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 对比度（1–21） */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToXyz([r, g, b]: [number, number, number]): [number, number, number] {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);
  return [
    rl * 0.4124 + gl * 0.3576 + bl * 0.1805,
    rl * 0.2126 + gl * 0.7152 + bl * 0.0722,
    rl * 0.0193 + gl * 0.1192 + bl * 0.9505,
  ];
}

// D65 白点
const WHITE: [number, number, number] = [0.95047, 1.0, 1.08883];

function xyzToLab([x, y, z]: [number, number, number]): [number, number, number] {
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x / WHITE[0]);
  const fy = f(y / WHITE[1]);
  const fz = f(z / WHITE[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 ΔE（规格口径，够用即可） */
export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = xyzToLab(rgbToXyz(hexToRgb(a)));
  const [l2, a2, b2] = xyzToLab(rgbToXyz(hexToRgb(b)));
  return Math.sqrt((l1 - l2) ** 2 + (a1 - a2) ** 2 + (b1 - b2) ** 2);
}

const URGENCY_SEQ = [
  '--app-urgency-red',
  '--app-urgency-orange',
  '--app-urgency-yellow',
  '--app-urgency-green',
] as const;

describe('主题色板可访问性（规格书行 947）', () => {
  it('对比度公式自检：白底黑字 = 21:1', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 0);
  });

  for (const preset of THEME_PRESETS) {
    it(`${preset.name}（${preset.id}）：正文对比度 ≥ 4.5`, () => {
      const text = preset.vars['--app-text'];
      const bg = preset.vars['--app-bg'];
      const surface = preset.vars['--app-surface'];
      expect(contrastRatio(text, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(text, surface)).toBeGreaterThanOrEqual(4.5);
    });

    it(`${preset.name}（${preset.id}）：紧迫度色板相邻色 ΔE ≥ 20`, () => {
      for (let i = 0; i + 1 < URGENCY_SEQ.length; i += 1) {
        const a = preset.vars[URGENCY_SEQ[i]];
        const b = preset.vars[URGENCY_SEQ[i + 1]];
        const d = deltaE(a, b);
        expect(
          d,
          `${URGENCY_SEQ[i]}(${a}) vs ${URGENCY_SEQ[i + 1]}(${b}) ΔE=${d.toFixed(1)}`,
        ).toBeGreaterThanOrEqual(20);
      }
    });
  }
});
