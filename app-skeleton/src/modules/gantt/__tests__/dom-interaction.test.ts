// 甘特 DOM 级交互自测（jsdom）——补齐「指针事件 → 状态机 → 写库 → 抽屉」这一层
//
// 为什么需要：SELF_TEST 的 A2-2（拖拽/撤销）、A2-5（点击开详情）、A3-5（抽屉键盘）
// 之前只有纯函数证据，指针与 DOM 接线没有证据。本文件用 jsdom 真实挂载 GanttPage，
// 派发 pointerdown/move/up、click、keydown，断言仓库调用与抽屉出现。
//
// 边界（如实说明）：这不是真机。jsdom 没有 Canvas 2D 上下文（绘制被跳过）、也没有布局，
// 所以它证明的是「事件接线 + 状态机 + 仓库调用 + 浮层挂载」，不证明像素观感与 FPS；
// 那两项仍按 SELF_TEST A2-3 / A2-4 在真实窗口里验收。
//
// 依赖：jsdom 是**可选**的测试依赖（`pnpm add -D jsdom` 或 `npm i jsdom`）。
// 未安装时本文件只登记一条 skip 用例，`pnpm test` 仍然全绿。

import { test } from '../../../lib/db/__tests__/harness.ts';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import type { Task, TaskType } from '../../../../../contracts/types.ts';
import type { Repos } from '../../../lib/db/index.ts';
import { addDays, nowISODateTime, todayISO } from '../../../lib/db/dates.ts';
import { buildLanes, layoutBars, todayLineX } from '../layout.ts';
import { createScale } from '../scale.ts';

const nodeRequire = createRequire(import.meta.url);

interface JsdomCtor {
  new (html: string, options?: Record<string, unknown>): { window: Record<string, any> };
}

let JSDOM: JsdomCtor | null = null;
try {
  JSDOM = (nodeRequire('jsdom') as { JSDOM: JsdomCtor }).JSDOM;
} catch {
  JSDOM = null;
}

if (!JSDOM) {
  test('DOM 交互：跳过（未安装可选依赖 jsdom）', () => {
    console.log('[dom] 未安装 jsdom：DOM 级交互用例未执行（pnpm add -D jsdom 后可跑）');
  });
} else {
  defineDomTests(JSDOM);
}

/* eslint-disable @typescript-eslint/no-explicit-any */

function mkTask(p: Partial<Task> & Pick<Task, 'id' | 'title' | 'typeId'>): Task {
  return {
    form: 'deadline',
    weight: 1,
    skillTags: [],
    settled: false,
    crossSemester: false,
    carryover: 'normal',
    status: 'not-started',
    priority: 'medium',
    progress: 0,
    subtasks: [],
    tags: [],
    createdAt: '2025-10-01T00:00:00',
    updatedAt: '2025-10-01T00:00:00',
    ...p,
  };
}

interface FakeCall {
  method: string;
  args: any[];
}

interface FakeRepos {
  calls: FakeCall[];
  tasks: Task[];
  types: TaskType[];
  repo: Repos;
}

/** 只实现 UI 真的会调到的那些方法；其余故意抛错，防止测试悄悄依赖未实现行为 */
function createFakeRepos(): FakeRepos {
  const today = todayISO();
  const types: TaskType[] = [
    { id: 'tt1', name: '作业', color: '#4b7bec', typeCoefficient: 1 },
    { id: 'tt2', name: '考试', color: '#e74c3c', typeCoefficient: 1 },
    { id: 'tt3', name: '上课', color: '#8e44ad', typeCoefficient: 1 },
    { id: 'tt4', name: '杂务', color: '#16a34a', typeCoefficient: 1 },
  ];
  const tasks: Task[] = [
    mkTask({
      id: 't1',
      title: '作业 A',
      typeId: 'tt1',
      startDate: addDays(today, -1),
      dueDate: addDays(today, 1),
      priority: 'high',
    }),
    mkTask({ id: 't2', title: '作业 B', typeId: 'tt2', startDate: addDays(today, -4), dueDate: addDays(today, -2) }),
    mkTask({ id: 't3', title: '上课', typeId: 'tt3', form: 'time-block', startDate: today, endDate: today }),
    mkTask({
      id: 't4',
      title: '已完成',
      typeId: 'tt4',
      startDate: addDays(today, -1),
      dueDate: today,
      status: 'done',
      progress: 100,
    }),
  ];
  const calls: FakeCall[] = [];
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const record = (method: string, args: any[]): void => {
    calls.push({ method, args });
  };

  const tasksRepo = {
    listByRange: async () => {
      record('tasks.listByRange', []);
      return clone(tasks);
    },
    list: async () => {
      record('tasks.list', []);
      return clone(tasks);
    },
    count: async () => tasks.length,
    get: async (id: string) => {
      const t = tasks.find((x) => x.id === id);
      return t ? clone(t) : null;
    },
    create: async (input: any) => {
      record('tasks.create', [input]);
      const created = {
        ...input,
        id: `new-${tasks.length + 1}`,
        status: 'not-started',
        progress: 0,
        settled: false,
        carryover: 'normal',
        createdAt: nowISODateTime(),
        updatedAt: nowISODateTime(),
      } as Task;
      tasks.push(created);
      return clone(created);
    },
    update: async (id: string, patch: any) => {
      record('tasks.update', [id, patch]);
      const idx = tasks.findIndex((x) => x.id === id);
      if (idx < 0) throw new Error(`NOT_FOUND: ${id}`);
      tasks[idx] = { ...tasks[idx], ...patch, updatedAt: nowISODateTime() };
      return clone(tasks[idx]);
    },
    setSubtasks: async (id: string, subtasks: any[]) => {
      record('tasks.setSubtasks', [id, subtasks]);
      const idx = tasks.findIndex((x) => x.id === id);
      tasks[idx] = { ...tasks[idx], subtasks };
      return clone(tasks[idx]);
    },
    allDependencyEdges: async () => [],
    dependencies: async () => [],
    dependents: async () => [],
    addDependency: async () => undefined,
    removeDependency: async () => undefined,
    softDelete: async (id: string) => {
      record('tasks.softDelete', [id]);
    },
    duplicate: async (id: string) => {
      record('tasks.duplicate', [id]);
      return null;
    },
    isBlocked: async () => false,
  };

  const repo = {
    tasks: tasksRepo,
    taskTypes: {
      list: async () => clone(types),
      create: async (input: any) => {
        const created = { ...input, id: `tt-${types.length + 1}`, typeCoefficient: 1 } as TaskType;
        types.push(created);
        return clone(created);
      },
      get: async (id: string) => clone(types.find((t) => t.id === id) ?? null),
      update: async () => {
        throw new Error('未实现：taskTypes.update');
      },
      remove: async () => {
        throw new Error('未实现：taskTypes.remove');
      },
      medianPlanMinutes: async () => null,
    },
    semesters: { getActive: async () => null },
    settings: {
      get: async () => null,
      set: async () => undefined,
      remove: async () => undefined,
      all: async () => ({}),
    },
  };

  return { calls, tasks, types, repo: repo as unknown as Repos };
}

interface Mounted {
  window: any;
  document: any;
  overlay: any;
  fake: FakeRepos;
  scale: ReturnType<typeof createScale>;
  dispatch: (el: any, type: string, x?: number, y?: number) => Promise<void>;
  press: (key: string, init?: Record<string, unknown>) => Promise<void>;
  flush: () => Promise<void>;
  canvasOps: () => DrawOp[];
  unmount: () => Promise<void>;
}

interface DrawOp {
  op: string;
  args: any[];
  fill: string;
  stroke: string;
  lineWidth: number;
  alpha: number;
}

/**
 * 记录型 Canvas 2D 上下文：jsdom 没有真的画布（也没有 MSVC，装不了 node-canvas），
 * 但它仍然能证明「该画什么」——把 fillRect/arc/moveTo 之类的调用记下来，
 * 再断言 F1.2 / F1.1 要求的图元确实被画了（今日线、逾期红边、锁形标记、完成对勾）。
 */
function createRecordingContext(): { ctx: any; ops: DrawOp[] } {
  const ops: DrawOp[] = [];
  const state = { fill: '', stroke: '', lineWidth: 1, alpha: 1 };
  const stack: Array<typeof state> = [];
  const ctx: any = { ops };
  const record = (op: string, args: any[]): void => {
    ops.push({ op, args, fill: state.fill, stroke: state.stroke, lineWidth: state.lineWidth, alpha: state.alpha });
  };
  const defineStyle = (name: 'fill' | 'stroke', prop: string): void => {
    Object.defineProperty(ctx, prop, {
      get: () => state[name],
      set: (v: string) => {
        state[name] = v;
      },
      configurable: true,
    });
  };
  defineStyle('fill', 'fillStyle');
  defineStyle('stroke', 'strokeStyle');
  Object.defineProperty(ctx, 'lineWidth', {
    get: () => state.lineWidth,
    set: (v: number) => {
      state.lineWidth = v;
    },
    configurable: true,
  });
  Object.defineProperty(ctx, 'globalAlpha', {
    get: () => state.alpha,
    set: (v: number) => {
      state.alpha = v;
    },
    configurable: true,
  });

  for (const name of [
    'beginPath',
    'moveTo',
    'lineTo',
    'arc',
    'arcTo',
    'closePath',
    'fill',
    'stroke',
    'fillRect',
    'strokeRect',
    'clip',
    'rect',
    'setLineDash',
    'fillText',
    'bezierCurveTo',
    'setTransform',
    'clearRect',
  ]) {
    ctx[name] = (...args: any[]): void => record(name, args);
  }
  ctx.save = (): void => {
    stack.push({ ...state });
  };
  ctx.restore = (): void => {
    const prev = stack.pop();
    if (prev) Object.assign(state, prev);
  };
  return { ctx, ops };
}

function defineDomTests(JSDOMCtor: JsdomCtor): void {
  async function mount(): Promise<Mounted> {
    const dom = new JSDOMCtor('<!doctype html><html><body><div id="root"></div></body></html>', {
      pretendToBeVisual: true,
      url: 'http://localhost/',
    });
    const w = dom.window as any;
    const g = globalThis as any;
    const define = (name: string, value: unknown): void => {
      Object.defineProperty(g, name, { value, writable: true, configurable: true, enumerable: true });
    };
    define('window', w);
    define('document', w.document);
    // Node 24 自带只读的 navigator getter，直接赋值会抛 TypeError
    define('navigator', w.navigator);
    define('HTMLElement', w.HTMLElement);
    define('HTMLCanvasElement', w.HTMLCanvasElement);
    define('Element', w.Element);
    define('Node', w.Node);
    define('Event', w.Event);
    define('CustomEvent', w.CustomEvent);
    define('MouseEvent', w.MouseEvent);
    define('KeyboardEvent', w.KeyboardEvent);
    define('getComputedStyle', w.getComputedStyle.bind(w));
    g.requestAnimationFrame = (cb: (t: number) => void): number => w.setTimeout(() => cb(Date.now()), 0);
    g.cancelAnimationFrame = (id: number): void => w.clearTimeout(id);
    g.IS_REACT_ACT_ENVIRONMENT = true;
    // jsdom 没有布局：让 getClientRects 返回非空，抽屉的焦点收集才能工作
    w.Element.prototype.getClientRects = function () {
      return [{ width: 10, height: 10, top: 0, left: 0, right: 10, bottom: 10 }];
    };
    // 没有 canvas 包时 jsdom 会抛 "Not implemented"：换成记录型上下文，顺便验证「画了什么」
    w.HTMLCanvasElement.prototype.getContext = function (this: any) {
      if (!this.__rec) this.__rec = createRecordingContext();
      return this.__rec.ctx;
    };

    const fake = createFakeRepos();
    const db = await import('../../../lib/db/index.ts');
    db.setReposFactoryForTest(() => fake.repo);

    const React = (await import('react')) as any;
    const { createRoot } = (await import('react-dom/client')) as any;
    const act: (fn: () => Promise<void> | void) => Promise<void> = React.act;
    assert.equal(typeof act, 'function', 'React 18.3 应导出 act');

    const GanttPage = (await import('../GanttPage.tsx')).default;
    const container = w.document.getElementById('root');
    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(GanttPage));
    });

    const flush = async (): Promise<void> => {
      await act(async () => {
        await new Promise<void>((resolve) => w.setTimeout(resolve, 0));
      });
    };
    await flush();

    const canvases = Array.from(w.document.querySelectorAll('canvas')) as any[];
    const overlay = canvases.find((c) => c.style.cursor === 'crosshair');
    assert.ok(overlay, '应渲染出交互层 canvas');
    overlay.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      right: 2000,
      bottom: 600,
      width: 2000,
      height: 600,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    const dispatch = async (el: any, type: string, x = 0, y = 0): Promise<void> => {
      await act(async () => {
        el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y }));
      });
    };

    const press = async (key: string, init: Record<string, unknown> = {}): Promise<void> => {
      await act(async () => {
        w.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, ...init }));
      });
    };

    return {
      window: w,
      document: w.document,
      overlay,
      fake,
      scale: createScale('week', todayISO()),
      dispatch,
      press,
      flush,
      canvasOps: () =>
        (Array.from(w.document.querySelectorAll('canvas')) as any[]).flatMap((c) => (c.__rec?.ops ?? []) as DrawOp[]),
      unmount: async () => {
        await act(async () => {
          root.unmount();
        });
        db.setReposFactoryForTest(null);
        db.resetDbHandle();
        w.close();
      },
    };
  }

  /** 当前页面上任务条的几何（用与页面一致的布局函数算） */
  function barRect(m: Mounted, taskId: string): { x: number; y: number; w: number; h: number } {
    const lanes = buildLanes(m.fake.types, m.fake.tasks);
    const bars = layoutBars(m.fake.tasks, lanes, m.scale, { today: todayISO() });
    const bar = bars.find((b) => b.taskId === taskId);
    assert.ok(bar, `应能算出任务 ${taskId} 的任务条`);
    return { x: bar.x, y: bar.y, w: bar.w, h: bar.h };
  }

  function barCenter(m: Mounted, taskId: string): { x: number; y: number } {
    const r = barRect(m, taskId);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }

  async function clickBar(m: Mounted, taskId: string): Promise<void> {
    const p = barCenter(m, taskId);
    await m.dispatch(m.overlay, 'pointerdown', p.x, p.y);
    await m.dispatch(m.overlay, 'pointerup', p.x, p.y);
    await m.dispatch(m.overlay, 'click', p.x, p.y);
    await m.flush();
    await m.flush(); // 抽屉挂载后还要异步 load 一次（tasks.get / dependencies …）
  }

  test('DOM：点击任务条 → 右侧详情抽屉出现（A2-5）', async () => {
    const m = await mount();
    try {
      await clickBar(m, 't1');
      const drawer = m.document.querySelector('[aria-label="任务详情"]') as any;
      assert.ok(drawer, '点击任务条应打开详情抽屉');
      // 标题是 <input value>，textContent 里读不到，直接断言控件的值
      const titleInput = drawer.querySelector('input') as any;
      assert.equal(titleInput?.value, '作业 A', '抽屉应载入并显示任务标题');
    } finally {
      await m.unmount();
    }
  });

  test('DOM：拖拽平移到 +2 天 → 仓库收到平移后的起止日（A2-2）', async () => {
    const m = await mount();
    try {
      const before = m.fake.tasks.find((t) => t.id === 't1')!;
      const p = barCenter(m, 't1');
      const dx = 2 * m.scale.pxPerDay;

      await m.dispatch(m.overlay, 'pointerdown', p.x, p.y);
      await m.dispatch(m.overlay, 'pointermove', p.x + dx, p.y);
      await m.dispatch(m.overlay, 'pointerup', p.x + dx, p.y);
      await m.flush();

      const update = m.fake.calls.filter((c) => c.method === 'tasks.update').pop();
      assert.ok(update, '拖拽后应调用 tasks.update');
      assert.equal(update!.args[0], 't1');
      assert.equal(update!.args[1].startDate, addDays(before.startDate!, 2));
      assert.equal(update!.args[1].dueDate, addDays(before.dueDate!, 2));
    } finally {
      await m.unmount();
    }
  });

  test('DOM：拖完后 Ctrl+Z → 仓库收到还原补丁（A2-2 撤销）', async () => {
    const m = await mount();
    try {
      const before = { startDate: m.fake.tasks[0].startDate, dueDate: m.fake.tasks[0].dueDate };
      const p = barCenter(m, 't1');
      const dx = 2 * m.scale.pxPerDay;

      await m.dispatch(m.overlay, 'pointerdown', p.x, p.y);
      await m.dispatch(m.overlay, 'pointermove', p.x + dx, p.y);
      await m.dispatch(m.overlay, 'pointerup', p.x + dx, p.y);
      await m.flush();
      assert.ok(m.fake.calls.some((c) => c.method === 'tasks.update'), '拖拽应写库一次');

      await m.press('z', { ctrlKey: true });
      await m.flush();

      const undoUpdate = m.fake.calls.filter((c) => c.method === 'tasks.update').pop();
      assert.ok(undoUpdate, '撤销应调用 tasks.update');
      assert.deepEqual(
        { startDate: undoUpdate!.args[1].startDate, dueDate: undoUpdate!.args[1].dueDate },
        before,
        '撤销应写回拖拽前的起止日',
      );
    } finally {
      await m.unmount();
    }
  });

  test('DOM：拖右端拉长 1 天 → 只改截止日（A2-2 拉端改期）', async () => {
    const m = await mount();
    try {
      const before = m.fake.tasks.find((t) => t.id === 't1')!;
      const r = barRect(m, 't1');
      const barRight = r.x + r.w - 4; // 右端内侧（EDGE_HIT_PX=7 以内）
      const y = r.y + r.h / 2;

      await m.dispatch(m.overlay, 'pointerdown', barRight, y);
      await m.dispatch(m.overlay, 'pointermove', barRight + m.scale.pxPerDay, y);
      await m.dispatch(m.overlay, 'pointerup', barRight + m.scale.pxPerDay, y);
      await m.flush();

      const update = m.fake.calls.filter((c) => c.method === 'tasks.update').pop();
      assert.ok(update, '拉端应调用 tasks.update');
      assert.equal(update!.args[1].dueDate, addDays(before.dueDate!, 1), '右端应只改截止日');
      assert.equal(update!.args[1].startDate, undefined, '拉右端不应改开始日');
    } finally {
      await m.unmount();
    }
  });

  test('DOM：空白处横向拖出一段 → 新建任务并打开抽屉（A3-1 甘特入口）', async () => {
    const m = await mount();
    try {
      const x0 = m.scale.pxPerDay * 30;
      const y = 40; // 泳道 0 内、任务条下方

      await m.dispatch(m.overlay, 'pointerdown', x0, y);
      await m.dispatch(m.overlay, 'pointermove', x0 + 2 * m.scale.pxPerDay, y);
      await m.dispatch(m.overlay, 'pointerup', x0 + 2 * m.scale.pxPerDay, y);
      await m.flush();
      await m.flush();

      const create = m.fake.calls.find((c) => c.method === 'tasks.create');
      assert.ok(create, '空白拖拽应调用 tasks.create');
      assert.equal(create!.args[0].title, '新任务');
      assert.equal(create!.args[0].form, 'deadline');
      assert.equal(create!.args[0].typeId, 'tt1', '应落在被拖拽的泳道类型上');
      assert.equal(create!.args[0].startDate <= create!.args[0].dueDate, true);

      const drawer = m.document.querySelector('[aria-label="任务详情"]');
      assert.ok(drawer, '新建后应自动打开详情抽屉（A2-2 第 5 步）');
    } finally {
      await m.unmount();
    }
  });

  test('DOM：今日线 / 逾期红边 / 时间块锁形 / 完成对勾都被画出来（A2-3）', async () => {
    const m = await mount();
    try {
      // 默认视图里时间块只作底色带，锁形标记要在「负载视图」下才画 —— 这里切过去再断言
      const loadBtn = (Array.from(m.document.querySelectorAll('button')) as any[]).find((b) =>
        String(b.textContent).includes('负载视图'),
      );
      assert.ok(loadBtn, '工具栏应有「负载视图」按钮');
      await m.dispatch(loadBtn, 'click');
      await m.flush();

      const ops = m.canvasOps();
      assert.ok(ops.length > 50, `应产生大量绘制调用，实际 ${ops.length}`);

      // 今日线：danger 色、1.5 宽，x 与 todayLineX 对齐（+0.5 像素对齐）
      const todayX = todayLineX(createScale('week', todayISO()), todayISO());
      assert.ok(todayX !== null);
      const todayLine = ops.find(
        (o) =>
          o.op === 'moveTo' &&
          o.stroke === '#dc2626' &&
          o.lineWidth === 1.5 &&
          Math.abs(o.args[0] - (Math.round(todayX as number) + 0.5)) < 1,
      );
      assert.ok(todayLine, '应画出贯穿全高的今日线');

      // 逾期：红色描边（1.8 宽）
      assert.ok(
        ops.some((o) => o.op === 'stroke' && o.stroke === '#dc2626' && o.lineWidth === 1.8),
        '逾期任务应有红色描边',
      );

      // 时间块：锁形标记（白色锁体 5×4 + 锁梁圆弧）
      assert.ok(
        ops.some((o) => o.op === 'fillRect' && o.fill === 'rgba(255,255,255,0.9)' && o.args[2] === 5 && o.args[3] === 4),
        '时间块应画锁形标记',
      );

      // 已完成：白色对勾（1.6 宽）+ 整体降透明度（0.45）
      assert.ok(
        ops.some((o) => o.op === 'stroke' && o.stroke === '#ffffff' && o.lineWidth === 1.6),
        '已完成任务应有对勾标记',
      );
      assert.ok(
        ops.some((o) => o.op === 'fill' && Math.abs(o.alpha - 0.45) < 1e-6),
        '已完成任务应以 0.45 透明度绘制',
      );
    } finally {
      await m.unmount();
    }
  });

  test('DOM：抽屉内 Tab 首尾环绕，Ctrl+Enter 保存并关闭（A3-5）', async () => {
    const m = await mount();
    try {
      await clickBar(m, 't1');

      const drawer = m.document.querySelector('[aria-label="任务详情"]') as any;
      assert.ok(drawer, '抽屉应已打开');

      const focusables = Array.from(
        drawer.querySelectorAll(
          'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ),
      ) as any[];
      assert.ok(focusables.length >= 2, `抽屉内应有多个可聚焦元素，实际 ${focusables.length}`);

      const last = focusables[focusables.length - 1];
      last.focus();
      assert.equal(m.document.activeElement, last);

      await m.press('Tab');
      await m.flush();
      assert.equal(m.document.activeElement, focusables[0], '最后一格 Tab 应回到第一格');

      await m.press('Enter', { ctrlKey: true });
      await m.flush();

      assert.equal(m.document.querySelector('[aria-label="任务详情"]'), null, 'Ctrl+Enter 应保存并关闭抽屉');
      const update = m.fake.calls.filter((c) => c.method === 'tasks.update').pop();
      assert.ok(update, 'Ctrl+Enter 应把标题/备注提交一次');
      assert.equal(update!.args[0], 't1');
    } finally {
      await m.unmount();
    }
  });
}
