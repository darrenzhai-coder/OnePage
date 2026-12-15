// F1.5 内置性能面板口径自测：平均帧率 / 1% 低帧 / 滚动窗口

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';

import { describeDataset, FpsSampler, fpsFromIntervals, onePercentLowFps, perfPanelEnabled } from '../perf.ts';

test('性能：等间隔 60 FPS 时平均与 1% 低帧都接近 60', () => {
  const sampler = new FpsSampler(30_000);
  for (let i = 0; i < 61; i += 1) sampler.frame(i * (1000 / 60));
  const stats = sampler.stats();
  assert.equal(stats.frames, 61);
  assert.ok(Math.abs(stats.avgFps - 60) < 0.5, `平均 ${stats.avgFps}`);
  assert.ok(Math.abs(stats.low1Fps - 60) < 0.5, `1% 低帧 ${stats.low1Fps}`);
});

test('性能：出现一次 100ms 卡顿时 1% 低帧被拉低，平均值只轻微下降', () => {
  const sampler = new FpsSampler(30_000);
  const step = 1000 / 60;
  // 100 个正常帧 + 1 个 100ms 的卡顿帧
  for (let i = 0; i < 100; i += 1) sampler.frame(i * step);
  sampler.frame(99 * step + 100);

  const stats = sampler.stats();
  assert.equal(stats.frames, 101);
  assert.ok(stats.avgFps > 50, `平均 ${stats.avgFps} 不应被单次卡顿拖垮`);
  assert.ok(Math.abs(stats.low1Fps - 10) < 0.5, `1% 低帧应为 1000/100ms ≈ 10，实际 ${stats.low1Fps}`);
});

test('性能：1% 低帧的取样个数与口径', () => {
  const intervals = new Array(100).fill(10); // 100ms
  intervals[0] = 50; // 一次 50ms
  // 100 个间隔的 1% = ceil(1) = 1 个最慢间隔 → 1000/50 = 20
  assert.equal(onePercentLowFps(intervals), 20);
  assert.equal(onePercentLowFps([]), 0);
  assert.equal(fpsFromIntervals([]), 0);
});

test('性能：采样窗口滚动，只保留最近 windowMs 内的帧', () => {
  const sampler = new FpsSampler(1000);
  sampler.frame(0);
  sampler.frame(500);
  sampler.frame(1200); // cutoff = 200，丢掉 t=0
  assert.equal(sampler.frameCount, 2);
  const stats = sampler.stats();
  assert.equal(stats.frames, 2);
  assert.equal(stats.elapsedMs, 700);
});

test('性能：重复 / 回退的时间戳被忽略（防止 rAF 异常把统计带偏）', () => {
  const sampler = new FpsSampler(1000);
  sampler.frame(100);
  sampler.frame(100);
  sampler.frame(50);
  assert.equal(sampler.frameCount, 1);

  sampler.clear();
  assert.equal(sampler.stats().frames, 0);
  assert.equal(sampler.stats().avgFps, 0);
});

test('性能：数据构型描述包含总量与各形态数量', () => {
  const text = describeDataset(
    [{ form: 'deadline' }, { form: 'deadline' }, { form: 'time-block' }, { form: 'long-term' }],
    7,
  );
  assert.match(text, /4 条/);
  assert.match(text, /截止 2/);
  assert.match(text, /时间块 1/);
  assert.match(text, /长期 1/);
  assert.match(text, /泳道 7/);
});

test('性能：面板只在调试模式或显式开关下可见', () => {
  assert.equal(perfPanelEnabled({ VITE_PERF_PANEL: '1' }), true);
  assert.equal(perfPanelEnabled({ MODE: 'development' }), true);
  assert.equal(perfPanelEnabled({ DEV: 'true' }), true);
  assert.equal(perfPanelEnabled({ MODE: 'production' }), false);
  assert.equal(perfPanelEnabled({}), false);
});
