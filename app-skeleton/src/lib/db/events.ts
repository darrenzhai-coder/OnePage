// 应用内事件名与轻量事件总线（A1+A2+A3 / hhy）
//
// 为什么放在数据层目录：甘特（A2）需要「点击任务打开详情抽屉」，而详情抽屉属于任务模块（A3）；
// 任务模块写库后又要让甘特刷新。契约禁止模块互相 import 内部实现，指定的跨模块通道是
// 「共享类型、事件或外壳插槽」，src/shared 目前为空（冻结待建），故先用 window 事件打通。
// 待主控建好 src/shared 后，把本文件整体迁移过去即可，调用方无需改动。
//
// 为什么有两套实现：浏览器里走 window.dispatchEvent（外壳/插件也能监听）；
// Node 自测里没有 window，退化成进程内 Map，于是「点击任务 → 打开抽屉」这条链路
// 在没有 DOM 的环境里也能被真实断言（SELF_TEST A2-5 的 🔶 因此有自动化证据）。

export const APP_EVENTS = {
  /** 请求打开某任务的详情抽屉：detail = { taskId } */
  openTask: 'sw:open-task',
  /** 任务数据已变更（增删改）：detail = { taskId?: string } */
  taskChanged: 'sw:task-changed',
  /** 请求新建任务（外壳/快速录入入口）：detail = { prefill?: Partial<TaskInput> } */
  createTask: 'sw:create-task',
} as const;

export interface OpenTaskDetail {
  taskId: string;
}

export interface TaskChangedDetail {
  taskId?: string;
}

export interface CreateTaskDetail {
  prefill?: Record<string, unknown>;
}

type BusListener = (detail: unknown) => void;

/** 无 window 时的进程内总线（自测 / SSR） */
const localBus = new Map<string, Set<BusListener>>();

function hasWindow(): boolean {
  return typeof window !== 'undefined' && typeof window.dispatchEvent === 'function';
}

/** 当前是否走 window 事件（false = 进程内总线，供测试与诊断判断） */
export function isWindowEventBus(): boolean {
  return hasWindow();
}

function emit<T>(name: string, detail: T): void {
  if (hasWindow()) {
    window.dispatchEvent(new CustomEvent<T>(name, { detail }));
    return;
  }
  const set = localBus.get(name);
  if (!set) return;
  // 复制一份再遍历：监听器内部可能反注册
  for (const listener of [...set]) listener(detail);
}

function listen<T>(name: string, handler: (detail: T) => void): () => void {
  if (hasWindow()) {
    const listener = (e: Event): void => handler((e as CustomEvent<T>).detail);
    window.addEventListener(name, listener);
    return () => window.removeEventListener(name, listener);
  }
  const wrapped: BusListener = (detail) => handler(detail as T);
  let set = localBus.get(name);
  if (!set) {
    set = new Set<BusListener>();
    localBus.set(name, set);
  }
  const current = set;
  current.add(wrapped);
  return () => {
    current.delete(wrapped);
  };
}

export function requestOpenTask(taskId: string): void {
  if (!taskId) return;
  emit<OpenTaskDetail>(APP_EVENTS.openTask, { taskId });
}

export function onOpenTask(handler: (taskId: string) => void): () => void {
  return listen<OpenTaskDetail>(APP_EVENTS.openTask, (detail) => {
    if (detail && typeof detail.taskId === 'string') handler(detail.taskId);
  });
}

/* -------------------- 跨窗口桥（独立快速录入小窗 ↔ 主窗口） --------------------
 * window 事件出不了本窗口：独立小窗写库后，主窗口的甘特/任务列表收不到
 * sw:task-changed，表现为「别处建的任务甘特不显示」。Tauri 环境下补发一条
 * Tauri event 广播到所有窗口；同一窗口自己 emit 的会被自己的 listen 收回来，
 * 用 150ms 时间窗去重，避免一次变更触发两次刷新。
 */
let lastLocalTaskChanged: { taskId?: string; at: number } | null = null;

function tauriEmitTaskChanged(detail: TaskChangedDetail): void {
  void import('@tauri-apps/api/event')
    .then(({ emit: tauriEmit }) => tauriEmit(APP_EVENTS.taskChanged, detail))
    .catch(() => undefined); // 浏览器预览 / Node 单测无桥，忽略
}

export function notifyTaskChanged(taskId?: string): void {
  lastLocalTaskChanged = { taskId, at: Date.now() };
  emit<TaskChangedDetail>(APP_EVENTS.taskChanged, { taskId });
  tauriEmitTaskChanged({ taskId });
}

export function onTaskChanged(handler: (taskId?: string) => void): () => void {
  const offLocal = listen<TaskChangedDetail>(APP_EVENTS.taskChanged, (detail) => {
    handler(detail?.taskId);
  });
  let offRemote: (() => void) | undefined;
  let cancelled = false;
  void import('@tauri-apps/api/event')
    .then(({ listen: tauriListen }) =>
      tauriListen<TaskChangedDetail>(APP_EVENTS.taskChanged, (e) => {
        const last = lastLocalTaskChanged;
        // 本窗口 150ms 内刚广播过的同一条消息：本地 handler 已跑过，跳过回声
        if (last && Date.now() - last.at < 150 && last.taskId === e.payload?.taskId) return;
        handler(e.payload?.taskId);
      }),
    )
    .then((off) => {
      if (cancelled) off();
      else offRemote = off;
    })
    .catch(() => undefined); // 浏览器预览 / Node 单测无桥，仅本地事件
  return () => {
    cancelled = true;
    offLocal();
    offRemote?.();
  };
}

export function requestCreateTask(prefill?: Record<string, unknown>): void {
  emit<CreateTaskDetail>(APP_EVENTS.createTask, { prefill });
}

export function onCreateTask(handler: (prefill?: Record<string, unknown>) => void): () => void {
  return listen<CreateTaskDetail>(APP_EVENTS.createTask, (detail) => {
    handler(detail?.prefill);
  });
}
