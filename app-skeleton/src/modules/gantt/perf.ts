// 内置性能面板的采样内核（A2 / hhy，对应规格 F1.5 末条「内置性能面板」）
//
// 为什么需要它：A2-4 的验收要「平均 ≥50 FPS、1% 低帧 ≥40 FPS」，原来只能在
// DevTools 的 Performance 面板里手读（SELF_TEST A2-4 记的是 ⛔）。面板接上真实
// rAF 后，验收步骤变成「打开面板 → 滚动 30 秒 → 抄下两行数字」，机器也能跑。
//
// 这里把统计口径写成纯函数/纯类，单测用假时间戳即可复现，不依赖窗口。

/** 面板统计结果 */
export interface PerfStats {
  /** 采样窗口内的帧数 */
  frames: number;
  /** 采样窗口覆盖的毫秒数（首帧到末帧） */
  elapsedMs: number;
  /** 平均帧率 = 1000 / 帧间隔均值 */
  avgFps: number;
  /** 1% 低帧 = 1000 / 最慢 1% 帧间隔的均值 */
  low1Fps: number;
  /** 窗口长度（毫秒），用于显示「30 秒采样」 */
  windowMs: number;
}

export const DEFAULT_PERF_WINDOW_MS = 30_000;

/** 由帧间隔（毫秒）求平均帧率；空数组返回 0 */
export function fpsFromIntervals(intervals: readonly number[]): number {
  if (intervals.length === 0) return 0;
  const sum = intervals.reduce((acc, v) => acc + v, 0);
  if (sum <= 0) return 0;
  return (intervals.length * 1000) / sum;
}

/**
 * 1% 低帧：取最慢的 1% 帧间隔（至少 1 个），求其均值再换算成帧率。
 * 口径与常见工具一致（CapFrameX / PresentMon 的 1% low）。
 */
export function onePercentLowFps(intervals: readonly number[]): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => b - a); // 从慢到快
  const take = Math.max(1, Math.ceil(sorted.length * 0.01));
  return fpsFromIntervals(sorted.slice(0, take));
}

/** 按时间窗口滚动的帧率采样器 */
export class FpsSampler {
  private timestamps: number[] = [];
  private readonly windowMs: number;

  constructor(windowMs: number = DEFAULT_PERF_WINDOW_MS) {
    this.windowMs = Math.max(1000, windowMs);
  }

  /** 记录一帧；同一时刻的重复调用被忽略，时间回退也被忽略 */
  frame(nowMs: number): void {
    const last = this.timestamps[this.timestamps.length - 1];
    if (last !== undefined && nowMs <= last) return;
    this.timestamps.push(nowMs);
    const cutoff = nowMs - this.windowMs;
    if (this.timestamps[0] < cutoff) {
      // 只保留窗口内的帧；二分查找没有必要（一次最多丢 1~2 帧）
      let drop = 0;
      while (drop < this.timestamps.length - 2 && this.timestamps[drop] < cutoff) drop += 1;
      if (drop > 0) this.timestamps = this.timestamps.slice(drop);
    }
  }

  get frameCount(): number {
    return this.timestamps.length;
  }

  clear(): void {
    this.timestamps = [];
  }

  stats(): PerfStats {
    const ts = this.timestamps;
    const frames = ts.length;
    if (frames < 2) {
      return { frames, elapsedMs: 0, avgFps: 0, low1Fps: 0, windowMs: this.windowMs };
    }
    const intervals: number[] = [];
    for (let i = 1; i < ts.length; i += 1) intervals.push(ts[i] - ts[i - 1]);
    return {
      frames,
      elapsedMs: ts[ts.length - 1] - ts[0],
      avgFps: Math.round(fpsFromIntervals(intervals) * 10) / 10,
      low1Fps: Math.round(onePercentLowFps(intervals) * 10) / 10,
      windowMs: this.windowMs,
    };
  }
}

/** 数据构型描述（A2-4 要求连同机器与数据构型一起记录） */
export function describeDataset(
  tasks: ReadonlyArray<{ form: string; status?: string }>,
  laneCount: number,
): string {
  const blocks = tasks.filter((t) => t.form === 'time-block').length;
  const deadline = tasks.filter((t) => t.form === 'deadline').length;
  const longTerm = tasks.filter((t) => t.form === 'long-term').length;
  const parts = [`${tasks.length} 条`, `截止 ${deadline}`, `时间块 ${blocks}`];
  if (longTerm > 0) parts.push(`长期 ${longTerm}`);
  parts.push(`泳道 ${laneCount}`);
  return parts.join(' / ');
}

/** 面板是否应显示：显式开关 或 开发构建（F1.5：仅调试模式可见） */
export function perfPanelEnabled(env?: Record<string, string | undefined>): boolean {
  const e = env ?? readEnv();
  return e?.VITE_PERF_PANEL === '1' || e?.DEV === 'true' || e?.MODE === 'development';
}

function readEnv(): Record<string, string | undefined> | undefined {
  return (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
}
