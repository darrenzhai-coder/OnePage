import { describe, expect, it } from 'vitest';
import {
  blendOnBackground,
  contrastRatio,
  pickBarTextColor,
  relativeLuminance,
} from './bar-text-color';

// A3（规格书 §7.2 行 947）：任务条文字与条色对比度必须 ≥ 4.5:1。
// 旧实现按状态选色，默认类型 #9ca3af 上的白字仅 2.54:1（见 EVIDENCE E28/E35）。
describe('pickBarTextColor · 按对比度选文字色', () => {
  it('纯黑条 → 白字', () => {
    expect(pickBarTextColor('#000000')).toBe('#ffffff');
  });

  it('纯白条 → 黑字', () => {
    expect(pickBarTextColor('#ffffff')).toBe('#000000');
  });

  it('默认类型 #4b5563（深板岩）→ 白字，且对比度 ≥4.5', () => {
    const c = pickBarTextColor('#4b5563');
    expect(c).toBe('#ffffff');
    expect(contrastRatio('#4b5563', c)).toBeGreaterThanOrEqual(4.5);
  });

  it('中灰 #9ca3af（旧实现的白字只有 2.54:1）→ 改判黑字，对比度 ≥4.5', () => {
    expect(contrastRatio('#9ca3af', '#ffffff')).toBeLessThan(4.5); // 复现旧缺陷
    const c = pickBarTextColor('#9ca3af');
    expect(c).toBe('#000000');
    expect(contrastRatio('#9ca3af', c)).toBeGreaterThanOrEqual(4.5);
  });

  it('最坏情况 rgb(225,45,15)：黑/白两选项的下界仍 ≥4.5', () => {
    // 这一点是全色域扫描里「黑白择优选」对比度最低的位置（4.583:1）
    const c = pickBarTextColor('#e12d0f');
    expect(contrastRatio('#e12d0f', c)).toBeGreaterThanOrEqual(4.5);
  });

  it('若深色端改用 #111111，同一点会掉到 4.35:1 —— 这就是不用 #111 的理由', () => {
    expect(contrastRatio('#c30fff', '#111111')).toBeLessThan(4.5);
    expect(Math.max(contrastRatio('#c30fff', '#111111'), contrastRatio('#c30fff', '#ffffff'))).toBeLessThan(4.5);
  });

  it('3 位简写与大小写都能解析', () => {
    expect(pickBarTextColor('#fff')).toBe('#000000');
    expect(pickBarTextColor('#FFF')).toBe('#000000');
    expect(pickBarTextColor('9CA3AF')).toBe('#000000');
  });

  it('非法色值 → 回退白字（不返回 undefined）', () => {
    expect(pickBarTextColor('')).toBe('#ffffff');
    expect(pickBarTextColor('not-a-color')).toBe('#ffffff');
    expect(pickBarTextColor('#12345')).toBe('#ffffff');
  });

  it('relativeLuminance 边界：黑 0 / 白 1', () => {
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 6);
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6);
  });

  it('全色域抽样：任一颜色的较优选项都 ≥4.5:1', () => {
    for (let r = 0; r <= 255; r += 51) {
      for (let g = 0; g <= 255; g += 51) {
        for (let b = 0; b <= 255; b += 51) {
          const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
          expect(contrastRatio(hex, pickBarTextColor(hex))).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });
});

// 回归：首轮 A3 直接用 bar.color 算文字色，忘了「未开始」的条是
// bar.color 12% 叠在主题背景上。深色类型色会因此选出白字，压在近白淡底上。
describe('blendOnBackground · 未开始条的淡色合成底', () => {
  it('深色类型 #4b5563 叠在浅色背景 #f5f5f7 上 12% → 仍是浅底，应选黑字', () => {
    const bg = blendOnBackground('#4b5563', '#f5f5f7', 0.12);
    expect(pickBarTextColor('#4b5563')).toBe('#ffffff'); // 按实心色算 -> 白字（错）
    expect(pickBarTextColor(bg)).toBe('#000000'); // 按合成色算 -> 黑字（对）
    expect(contrastRatio(bg, pickBarTextColor(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('浅色类型 #9ca3af 叠在深色背景 #16181d 上 12% → 仍是深底，应选白字', () => {
    const bg = blendOnBackground('#9ca3af', '#16181d', 0.12);
    expect(pickBarTextColor(bg)).toBe('#ffffff');
    expect(contrastRatio(bg, pickBarTextColor(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it('alpha=0 时等于底色，alpha=1 时等于前景色', () => {
    expect(blendOnBackground('#112233', '#ffffff', 0)).toBe('#ffffff');
    expect(blendOnBackground('#112233', '#ffffff', 1)).toBe('#112233');
  });

  it('非法色值回退到底色', () => {
    expect(blendOnBackground('nope', '#ffffff', 0.5)).toBe('#ffffff');
  });
});
