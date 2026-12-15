// 浏览器预览/压测入口（A2 / hhy，仅开发用）
//
// 打开方式（本机，无 Rust 工具链时唯一能看到真实渲染的办法）：
//   $env:VITE_PERF_PANEL='1'; pnpm dev      # 然后访问
//   http://127.0.0.1:1420/src/modules/gantt/dev/preview.html
//
// 页面内容：真实的 GanttPage（真实 Canvas 渲染 + 真实事件），数据层换成 1000 条内存任务。
// 2 秒后开始 30 秒 rAF 采样，同时来回横向滚动；结束时在 console 打印
//   PERF_RESULT {"avgFps":…,"low1Fps":…,…}
// 并把同样的 JSON 写进 <pre id="perf-result">，便于无头浏览器/截图取证。

import { createRoot } from 'react-dom/client';

import { setReposFactoryForTest } from '../../../lib/db/index.ts';
import { todayISO } from '../../../lib/db/dates.ts';
import GanttPage from '../GanttPage.tsx';
import { buildLanes, layoutBars } from '../layout.ts';
import { createScale } from '../scale.ts';
import { FpsSampler } from '../perf.ts';
import { createDemoRepos } from './demo-repos.ts';

const TASK_COUNT = 1000;

const demo = createDemoRepos(TASK_COUNT);
setReposFactoryForTest(() => demo.repos);

const root = document.getElementById('root');
if (!root) throw new Error('缺少 #root');
createRoot(root).render(<GanttPage />);

/* ---------------- 录屏/自动化用的演示 API（仅本预览页暴露） ---------------- */
// 用真实布局函数算任务条坐标，再派发真实 MouseEvent —— 走的是和用户点击完全相同的路径。
interface DemoApi {
  taskIds: string[];
  click(taskId: string): boolean;
  drag(taskId: string, days?: number): boolean;
  scroll(fraction: number): boolean;
  clickButton(text: string): boolean;
  caption(text: string): void;
}

function installDemoApi(): void {
  const scale = createScale('week', todayISO());
  const lanes = buildLanes(demo.types, demo.tasks);
  const bars = layoutBars(demo.tasks, lanes, scale, { today: todayISO() });
  const overlay = (): HTMLCanvasElement | undefined =>
    [...document.querySelectorAll('canvas')].find((c) => c.style.cursor === 'crosshair') as HTMLCanvasElement;
  const centerOf = (taskId: string): { x: number; y: number } | null => {
    const b = bars.find((x) => x.taskId === taskId);
    return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : null;
  };
  const fire = (type: string, x: number, y: number): void => {
    const c = overlay();
    if (!c) return;
    const r = c.getBoundingClientRect();
    c.dispatchEvent(
      new MouseEvent(type, { bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + y }),
    );
  };
  const api: DemoApi = {
    taskIds: demo.tasks.slice(0, 40).map((t) => t.id),
    click(taskId) {
      const p = centerOf(taskId);
      if (!p) return false;
      fire('pointerdown', p.x, p.y);
      fire('pointerup', p.x, p.y);
      fire('click', p.x, p.y);
      return true;
    },
    drag(taskId, days = 2) {
      const p = centerOf(taskId);
      if (!p) return false;
      const dx = days * scale.pxPerDay;
      fire('pointerdown', p.x, p.y);
      fire('pointermove', p.x + dx / 2, p.y);
      fire('pointermove', p.x + dx, p.y);
      fire('pointerup', p.x + dx, p.y);
      return true;
    },
    scroll(fraction) {
      const s = [...document.querySelectorAll('div')].find(
        (d) => (d as HTMLDivElement).style.overflowX === 'auto',
      ) as HTMLDivElement | undefined;
      if (!s) return false;
      const max = Math.max(0, s.scrollWidth - s.clientWidth);
      s.scrollLeft = fraction * max;
      return true;
    },
    clickButton(text) {
      const b = [...document.querySelectorAll('button')].find((x) => String(x.textContent ?? '').trim() === text);
      if (!b) return false;
      b.click();
      return true;
    },
    caption(text) {
      let el = document.getElementById('demo-caption');
      if (!el) {
        el = document.createElement('div');
        el.id = 'demo-caption';
        el.style.cssText =
          'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:120;background:rgba(17,24,39,.86);color:#f9fafb;font:13px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;padding:6px 14px;border-radius:999px';
        document.body.appendChild(el);
      }
      el.textContent = text;
    },
  };
  (window as unknown as { __demo?: DemoApi }).__demo = api;
}

/** 等首屏渲染完再装到 window 上（CDP 脚本会轮询 __demo） */
setTimeout(installDemoApi, 800);

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

void (async () => {
  await wait(2000); // 等首屏数据装载与首次绘制

  // ?view=month|week 切周历/月历；?load=1 切负载视图（让截图能覆盖 F1.4 / F1.6）
  const params = new URLSearchParams(location.search);
  const clickByText = (text: string, exact = false): boolean => {
    const btn = [...document.querySelectorAll('button')].find((b) => {
      const t = String(b.textContent ?? '').trim();
      return exact ? t === text : t.includes(text);
    });
    if (!btn) return false;
    btn.click();
    return true;
  };
  const view = params.get('view');
  if (view === 'month') clickByText('月历', true);
  if (view === 'week') clickByText('周历', true);
  // 时间轴的缩放档：日 / 周 / 月 / 学期（与「周历/月历」是两套控件）
  const zoom = params.get('zoom');
  if (zoom === 'day') clickByText('日', true);
  if (zoom === 'week') clickByText('周', true);
  if (zoom === 'month') clickByText('月', true);
  if (zoom === 'semester') clickByText('学期', true);
  if (params.get('load') === '1') clickByText('负载视图');
  // 截图模式默认关掉性能面板，避免把「虚拟时间」下的假帧率拍进证据图
  if (params.get('panel') !== '1') clickByText('性能');
  await wait(600);

  // ?task=<id> 打开详情抽屉（A2-5 的视觉证据）
  const taskId = params.get('task');
  if (taskId) {
    window.dispatchEvent(new CustomEvent('sw:open-task', { detail: { taskId } }));
    await wait(500);
  }

  if (params.get('bench') === '0') return; // 截图模式不跑 30s 采样

  const scroller = [...document.querySelectorAll('div')].find(
    (d) => (d as HTMLDivElement).style.overflowX === 'auto',
  ) as HTMLDivElement | undefined;

  const sampler = new FpsSampler(30_000);
  const started = performance.now();
  let frameCount = 0;

  const tick = (now: number): void => {
    frameCount += 1;
    sampler.frame(now);
    if (scroller) {
      const amp = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      scroller.scrollLeft = (Math.sin((now - started) / 2000) * 0.5 + 0.5) * amp;
    }
    if (now - started < 30_000) {
      requestAnimationFrame(tick);
      return;
    }
    const stats = sampler.stats();
    const payload = JSON.stringify({
      ...stats,
      tasks: demo.tasks.length,
      types: demo.types.length,
      scrolled: Boolean(scroller),
      rafFrames: frameCount,
      mode: params.get('zoom') ?? (params.get('view') ?? 'week'),
      viewport: `${window.innerWidth}x${window.innerHeight}`,
    });
    // eslint-disable-next-line no-console
    console.log('PERF_RESULT ' + payload);
    const pre = document.createElement('pre');
    pre.id = 'perf-result';
    pre.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;background:#111;color:#6f6;padding:6px;font-size:11px';
    pre.textContent = payload;
    document.body.appendChild(pre);
  };
  requestAnimationFrame(tick);
})();
