// 内置性能面板（A2 / hhy，对应规格 F1.5 末条）
//
// 仅调试模式可见：`VITE_PERF_PANEL=1` 或 vite dev（MODE=development）。
// 用途：A2-4 的验收（平均 ≥50 FPS、1% 低帧 ≥40 FPS）不再需要开 DevTools Performance，
// 滚动 30 秒后直接读这里的两行数字，并把「数据构型」一起抄进 SELF_TEST。

import { useEffect, useRef, useState } from 'react';

import { FpsSampler, describeDataset } from './perf.ts';
import type { PerfStats } from './perf.ts';

export interface PerfPanelProps {
  tasks: ReadonlyArray<{ form: string; status?: string }>;
  laneCount: number;
  barCount: number;
  /** 采样窗口（毫秒），默认 30 秒（与验收口径一致） */
  windowMs?: number;
}

const EMPTY: PerfStats = { frames: 0, elapsedMs: 0, avgFps: 0, low1Fps: 0, windowMs: 30000 };

export default function PerfPanel(props: PerfPanelProps): JSX.Element {
  const { tasks, laneCount, barCount, windowMs = 30_000 } = props;
  const samplerRef = useRef<FpsSampler>(new FpsSampler(windowMs));
  const [stats, setStats] = useState<PerfStats>(EMPTY);

  useEffect(() => {
    let raf = 0;
    let alive = true;
    const tick = (t: number): void => {
      samplerRef.current.frame(t);
      // 窗口不可见时不采样，避免后台空转占用 GPU
      raf = alive && !document.hidden ? requestAnimationFrame(tick) : 0;
    };
    raf = requestAnimationFrame(tick);
    const onVisibility = (): void => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        raf = 0;
      } else if (alive && !raf) {
        raf = requestAnimationFrame(tick);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    // 采样器内部滚动窗口，这里只负责定期把结果搬到 UI
    const timer = window.setInterval(() => setStats(samplerRef.current.stats()), 500);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  const okAvg = stats.avgFps >= 50;
  const okLow = stats.low1Fps >= 40;
  const sampling = stats.elapsedMs > 0 ? Math.min(1, stats.elapsedMs / stats.windowMs) : 0;

  return (
    <div
      style={{
        position: 'fixed',
        right: 12,
        bottom: 12,
        zIndex: 50,
        minWidth: 208,
        padding: '8px 10px',
        borderRadius: 6,
        border: '1px solid var(--app-border)',
        background: 'rgba(17,24,39,0.86)',
        color: '#e5e7eb',
        fontSize: 11,
        lineHeight: 1.6,
        fontFamily: 'Consolas, "Cascadia Mono", monospace',
        pointerEvents: 'auto',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
        <strong>性能面板（{Math.round(stats.windowMs / 1000)}s 窗口）</strong>
        <button
          onClick={() => {
            samplerRef.current.clear();
            setStats(EMPTY);
          }}
          style={{
            border: '1px solid #4b5563',
            background: 'transparent',
            color: '#e5e7eb',
            borderRadius: 4,
            fontSize: 10,
            cursor: 'pointer',
            padding: '0 4px',
          }}
        >
          重置
        </button>
      </div>
      <div style={{ color: okAvg ? '#86efac' : '#fca5a5' }}>平均 {stats.avgFps.toFixed(1)} FPS</div>
      <div style={{ color: okLow ? '#86efac' : '#fca5a5' }}>1% 低帧 {stats.low1Fps.toFixed(1)} FPS</div>
      <div style={{ opacity: 0.75 }}>
        帧 {stats.frames} · 采样 {(stats.elapsedMs / 1000).toFixed(1)}s（{Math.round(sampling * 100)}%）
      </div>
      <div style={{ opacity: 0.75 }}>数据 {describeDataset(tasks, laneCount)}</div>
      <div style={{ opacity: 0.75 }}>当前渲染任务条 {barCount}</div>
      <div style={{ opacity: 0.55, marginTop: 2 }}>验收线：平均 ≥50 / 1% 低帧 ≥40</div>
    </div>
  );
}
