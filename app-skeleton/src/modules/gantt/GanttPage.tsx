// 甘特主页（A2 / hhy）
//
// 交互清单（对应任务书 A2 第 3 条与规格 F1.3）：
//   ✓ 四档缩放（日/周/月/学期）  ✓ 拖拽整体平移  ✓ 拉端改期（0.5 天吸附）
//   ✓ 空白处拖拽新建            ✓ 点击打开详情  ✓ 双击重命名
//   ✓ Ctrl+滚轮缩放             ✓ 回到今天      ✓ Ctrl+Z 撤销
//   ✓ 今日线 / 逾期红标 / 时间块锁定块 / 依赖箭头 / 冲突提示
//   ✓ 筛选（类型/状态/逾期/标签/关键词）   ✓ 只渲染可视范围
// v0.3 新增：
//   ✓ F1.4 视图样式：时间轴 / 周历 / 月历（同一份数据）
//   ✓ F1.4 泳道顺序自定义（settings 持久化）
//   ✓ F1.6 负载视图：默认只显示截止型条、时间块作底色带；可切换同时显示
//   ✓ F1.5 内置性能面板（调试模式）
//
// 拖拽、写库、撤销、日历布局、性能采样都在各自的纯函数模块里（有单测），
// 本文件只做「读指针 → 调纯函数 → 写库 → 重绘」。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  CalendarRange,

  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Filter,
  Gauge,
  Layers,
  ListTodo,
  Plus,
  RotateCcw,
  Undo2,
} from 'lucide-react';

import type { Bar as BarType } from './layout.ts';
import type { Task, TaskPatch } from '@contracts/types';
import { hitTestBand, hitTestBar, hitTestLane, hitTestZone, rectToDateRange, todayLineX } from './layout.ts';
import { createScale, VIEW_LABEL, VIEW_MODES, dateToX } from './scale.ts';
import type { ViewMode } from './scale.ts';
import {
  AXIS_HEIGHT,
  drawAxis,
  drawBars,
  drawGrid,
  drawLaneLabels,
  drawOverlay,
  readTheme,
} from './render.ts';
import { useGanttData } from './useGanttData.ts';
import {
  beforePatchOf,
  beginBarDrag,
  beginCreateDrag,
  commitBarDrag,
  ghostFor,
  isCreateDrag,
  makeUndoEntry,
  marqueeFor,
  popUndo,
  pushUndo,
  updateDrag,
} from './interaction.ts';
import type { BarDrag, DragCommit, DragState, UndoEntry } from './interaction.ts';
import { createTaskInRange } from './actions.ts';
import { forwardVerticalWheel } from '@/lib/ui/wheel';
import { laneDown, laneUp } from './lane-order.ts';
import { perfPanelEnabled } from './perf.ts';
import CalendarView from './CalendarView.tsx';
import PerfPanel from './PerfPanel.tsx';
import TaskOverlayBridge from './TaskOverlayBridge.tsx';
import TaskNameBubble from '../task/TaskNameBubble.tsx';
import EmptyState from '../../app/components/EmptyState.tsx';
import { getSetting, setSetting } from '../../app/shell-api';
import { getRepos } from '../../lib/db/index.ts';
import { todayISO, addDays } from '../../lib/db/dates.ts';
import { trackUsage } from '../../app/usage-tracker.ts';
import { requestOpenTask, requestCreateTask, onTaskChanged, notifyTaskChanged } from '../../lib/db/events.ts';

const LABEL_WIDTH = 96;

/** F1.4 视图样式（与时间轴缩放档相互独立） */
type ViewStyle = 'timeline' | 'week' | 'month';

/** 就地命名气泡的状态：create=拖出/点击新建（确认才落库）；rename=双击任务条改名 */
interface NamingState {
  mode: 'create' | 'rename';
  /** create：目标泳道类型与日期区间 */
  typeId?: string;
  start?: string;
  end?: string;
  /** rename：目标任务与当前标题 */
  taskId?: string;
  title?: string;
  /** 视口坐标（气泡锚点） */
  anchor: { x: number; y: number };
}

const VIEW_STYLE_LABEL: Record<ViewStyle, string> = {
  timeline: '时间轴',
  week: '周历',
  month: '月历',
};

export default function GanttPage(): JSX.Element {
  const [mode, setMode] = useState<ViewMode>('week');
  const [viewStyle, setViewStyle] = useState<ViewStyle>('timeline');
  const [loadView, setLoadView] = useState(false);
  const [anchor, setAnchor] = useState<string>(() => todayISO());
  const [viewportWidth, setViewportWidth] = useState(1200);
  const [drag, setDrag] = useState<DragState>(null);
  const [hovered, setHovered] = useState<BarType | null>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);

  // T-12：画布上的「拖拽 / 双击」语义提示；点「知道了」后不再显示（存 settings）
  const [showHint, setShowHint] = useState(true);
  useEffect(() => {
    void getSetting(GANTT_HINT_KEY)
      .then((value) => {
        if (value === '1') setShowHint(false);
      })
      .catch(() => undefined);
  }, []);
  const [busy, setBusy] = useState(false);
  // toast 支持可选动作按钮（T-10：新建成功后给「撤销」，点击即把新任务移入回收站）
  const [toast, setToast] = useState<{
    text: string;
    action?: { label: string; kind: 'undo-create'; taskId: string };
  } | null>(null);
  const [lanePanel, setLanePanel] = useState(false);
  // 就地命名气泡：非 null 时显示（新建先命名再落库，取消不产生记录）
  const [naming, setNaming] = useState<NamingState | null>(null);
  // F1.6 时间块整体平移的应用内二次确认（替代 window.confirm）：拖拽/键盘平移时段型任务时挂起，确认后才写库
  const [shiftConfirm, setShiftConfirm] = useState<
    | { kind: 'drag'; state: BarDrag; commit: DragCommit }
    | { kind: 'nudge'; task: Task; delta: 1 | -1 }
    | null
  >(null);
  // 性能面板默认关闭（调试面板不常驻主界面），需要时由工具栏「性能」按钮开启
  const [showPerf, setShowPerf] = useState(false);

  const perfAvailable = useMemo(() => perfPanelEnabled(), []);

  const axisRef = useRef<HTMLCanvasElement | null>(null);
  const gridRef = useRef<HTMLCanvasElement | null>(null);
  const barsRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLCanvasElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // 首屏只定位一次：可视范围左端是「本周一前推 2 周」，不滚动的話任务条全在屏外
  const didInitScroll = useRef(false);
  const suppressClick = useRef(false);

  // 鼠标停在时间轴上时，纵向滚轮转交整页（时间轴容器 overflowY: hidden，自己滚不动）
  useEffect(() => forwardVerticalWheel(scrollRef.current), []);

  // 主题会在启动后才写入 :root（设置异步读取），切换主题也要重绘画布，
  // 因此不能只在挂载时读一次，否则深色主题下画布会保留浅色底。
  const [theme, setTheme] = useState(() => readTheme());
  useEffect(() => {
    const sync = (): void => setTheme(readTheme());
    const raf = requestAnimationFrame(sync);
    window.addEventListener('onepage:theme-change', sync);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('onepage:theme-change', sync);
    };
  }, []);
  const data = useGanttData({ mode, anchor, viewportWidth, loadView });
  const { scale, lanes, bars, bands, height, filters, setFilters, refresh } = data;

  /* -------------------- 尺寸自适应 -------------------- */
  useEffect(() => {
    if (viewStyle !== 'timeline') return;
    const el = scrollRef.current;
    if (!el) return;
    const update = (): void => setViewportWidth(Math.max(320, el.clientWidth - LABEL_WIDTH));
    update();
    // 老 WebView / 无 DOM 的测试环境没有 ResizeObserver：退化为一次测量即可
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewStyle]);

  /* -------------------- 外部改了任务后刷新 -------------------- */
  useEffect(() => onTaskChanged(() => void refresh()), [refresh]);

  /* -------------------- 首屏把今天滚到视口中央（只一次，不打断用户后续滚动） -------------------- */
  useEffect(() => {
    if (didInitScroll.current || viewStyle !== 'timeline' || data.loading) return;
    const el = scrollRef.current;
    if (!el || el.clientWidth === 0) return;
    didInitScroll.current = true;
    const x = dateToX(scale, todayISO());
    el.scrollLeft = Math.max(0, x - el.clientWidth / 2);
  }, [viewStyle, data.loading, scale]);

  /* -------------------- 网格 / 轴 / 泳道标题（数据或尺寸变化才重绘） -------------------- */
  useEffect(() => {
    if (axisRef.current) drawAxis(axisRef.current, { scale, theme });
    if (gridRef.current) drawGrid(gridRef.current, { scale, lanes, theme, height, todayX: todayLineX(scale, todayISO()) });
    if (labelsRef.current) drawLaneLabels(labelsRef.current, { lanes, width: LABEL_WIDTH, height, theme });
  }, [scale, lanes, height, theme]);

  /* -------------------- 任务条层（含时间块底色带与依赖箭头） -------------------- */
  useEffect(() => {
    if (!barsRef.current) return;
    const visible = new Set(bars.map((b) => b.taskId));
    // 语义：{taskId, dependsOnId} 表示 taskId 依赖 dependsOnId，箭头由前置指向后置
    const arrows = data.edges
      .filter((e) => visible.has(e.taskId) && visible.has(e.dependsOnId))
      .map((e) => ({ fromTaskId: e.dependsOnId, toTaskId: e.taskId }));

    drawBars(barsRef.current, {
      scale,
      bars,
      bands,
      theme,
      height,
      selectedId,
      hoveredId: hovered?.taskId,
      conflictIds: data.conflictIds,
      arrows,
    });
  }, [scale, bars, bands, height, theme, selectedId, hovered, data.edges, data.conflictIds]);

  /* -------------------- 覆盖层（交互高频） -------------------- */
  useEffect(() => {
    if (!overlayRef.current) return;
    drawOverlay(overlayRef.current, {
      scale,
      theme,
      height,
      todayX: todayLineX(scale, todayISO()),
      ghost: ghostFor(drag, scale),
      marquee: marqueeFor(drag),
      hovered,
    });
  }, [scale, height, theme, drag, hovered]);

  /* -------------------- 撤销 -------------------- */
  const undo = useCallback(async () => {
    const [entry, rest] = popUndo(undoStack);
    if (!entry) return;
    try {
      const repos = await getRepos();
      await repos.tasks.update(entry.taskId, entry.before);
      setUndoStack(rest);
      setToast({ text: `已撤销：${entry.label}` });
      await refresh();
    } catch (err) {
      setToast({ text: err instanceof Error ? err.message : String(err) });
    }
  }, [undoStack, refresh]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        // P1：文本编辑控件内的 Ctrl+Z 是原生文本撤销，不能劫持为任务撤销
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
        ) {
          return;
        }
        if (undoStack.length === 0) return;
        e.preventDefault();
        void undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo, undoStack]);

  /* -------------------- 指针交互 -------------------- */
  const localPoint = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const el = overlayRef.current;
    if (!el) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const { x, y } = localPoint(e);
    const bar = hitTestBar(bars, x, y);
    if (bar) {
      const task = data.tasks.find((t) => t.id === bar.taskId);
      if (!task) return;
      const zone = hitTestZone(bar, x);
      setSelectedId(bar.taskId);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag(
        beginBarDrag(zone === 'start' ? 'resize-start' : zone === 'end' ? 'resize-end' : 'move', task, bar, x),
      );
      return;
    }
    // 时间块底色带（F1.6）：只支持点击打开详情，不参与拖拽
    const band = hitTestBand(bands, x, y);
    if (band) {
      setSelectedId(band.taskId);
      return;
    }
    const lane = hitTestLane(lanes, y);
    if (lane) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag(beginCreateDrag(lane.typeId, lane.y, lane.height, x));
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const { x, y } = localPoint(e);
    if (!drag) {
      const b = hitTestBar(bars, x, y);
      if (b?.taskId !== hovered?.taskId) setHovered(b);
      return;
    }
    setDrag(updateDrag(drag, x, scale));
  };

  /* -------------------- 就地命名：提交才真正落库，取消不产生记录 -------------------- */
  const commitCreate = async (title: string): Promise<void> => {
    if (!naming || naming.mode !== 'create' || !naming.start || !naming.end) return;
    const { typeId = '', start, end } = naming;
    setNaming(null);
    setBusy(true);
    try {
      const repos = await getRepos();
      const { task } = await createTaskInRange(repos, { typeId, start, end, title });
      notifyTaskChanged(task.id);
      setToast({
        text: `已创建「${task.title}」（${start} ~ ${end}）`,
        action: { label: '撤销', kind: 'undo-create', taskId: task.id },
      });
      await refresh();
      requestOpenTask(task.id);
    } catch (err) {
      setToast({ text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const commitRename = async (title: string): Promise<void> => {
    if (!naming || naming.mode !== 'rename' || !naming.taskId) return;
    const { taskId, title: oldTitle } = naming;
    setNaming(null);
    if (title === oldTitle) return;
    setBusy(true);
    try {
      const repos = await getRepos();
      await repos.tasks.update(taskId, { title });
      // P0：写库后必须广播，其他页面（任务列表/今日待办/紧迫度）才能同步刷新
      notifyTaskChanged(taskId);
      setToast({ text: '已重命名' });
      await refresh();
    } catch (err) {
      setToast({ text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const applyDragCommit = useCallback(
    async (state: BarDrag, commit: DragCommit): Promise<void> => {
      setBusy(true);
      try {
        const repos = await getRepos();
        await repos.tasks.update(state.task.id, commit.patch);
        // P0：拖拽改期同样广播任务变更
        notifyTaskChanged(state.task.id);
        trackUsage('gantt.drag');
        setUndoStack((prev) => pushUndo(prev, makeUndoEntry(state.task, commit)));
        setToast({ text: commit.label });
        await refresh();
      } catch (err) {
        setToast({ text: err instanceof Error ? err.message : String(err) });
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const applyNudge = useCallback(
    async (task: Task, delta: 1 | -1): Promise<void> => {
      setBusy(true);
      try {
        const patch: TaskPatch = {};
        if (task.startDate) patch.startDate = addDays(task.startDate, delta);
        if (task.dueDate) patch.dueDate = addDays(task.dueDate, delta);
        if (task.endDate) patch.endDate = addDays(task.endDate, delta);
        const repos = await getRepos();
        const updated = await repos.tasks.update(task.id, patch);
        if (!updated) throw new Error('任务不存在');
        notifyTaskChanged(task.id);
        setUndoStack((prev) =>
          pushUndo(prev, {
            taskId: task.id,
            before: beforePatchOf(task),
            after: patch,
            label: `键盘平移「${task.title}」${delta > 0 ? '+' : ''}${delta} 天`,
          }),
        );
        await refresh();
        setToast({ text: `已平移「${task.title}」${delta > 0 ? '+' : ''}${delta} 天` });
      } catch (e) {
        setToast({ text: `平移失败：${String(e)}` });
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  // 确认条「确认平移」：执行挂起的拖拽/键盘平移；「取消」直接丢弃，不落库
  const confirmShift = useCallback(async (): Promise<void> => {
    const pending = shiftConfirm;
    setShiftConfirm(null);
    if (!pending) return;
    if (pending.kind === 'drag') await applyDragCommit(pending.state, pending.commit);
    else await applyNudge(pending.task, pending.delta);
  }, [shiftConfirm, applyDragCommit, applyNudge]);

  // toast 动作按钮：撤销新建 = 把刚建的任务软删除进回收站（可恢复，不是硬删）
  const runToastAction = useCallback(
    async (action: { kind: 'undo-create'; taskId: string }): Promise<void> => {
      setToast(null);
      if (action.kind !== 'undo-create') return;
      setBusy(true);
      try {
        const repos = await getRepos();
        await repos.tasks.softDelete(action.taskId);
        notifyTaskChanged(action.taskId);
        setToast({ text: '已撤销新建（任务在回收站，可恢复）' });
        await refresh();
      } catch (err) {
        setToast({ text: err instanceof Error ? err.message : String(err) });
      } finally {
        setBusy(false);
      }
    },
    [refresh],
  );

  const commitDrag = useCallback(
    async (state: DragState): Promise<void> => {
      // 新建拖拽已在 onPointerUp 转为命名气泡，这里只处理已有任务条的拖拽
      if (!state || isCreateDrag(state)) return;

      const commit = commitBarDrag(state);
      if (!commit) return;
      // F1.6：时间块整体平移 = 改时间，应用内二次确认（替代 window.confirm）
      if (commit.requiresConfirm) {
        setShiftConfirm({ kind: 'drag', state, commit });
        return;
      }
      await applyDragCommit(state, commit);
    },
    [applyDragCommit],
  );

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const { x } = localPoint(e);
    const snapshot = drag;
    if (snapshot && isCreateDrag(snapshot)) {
      const moved = Math.abs(x - snapshot.startX) >= 4;
      // 拖拽结束后浏览器还会补一个 click：只有「真的拖动过」才抑制，单击仍要打开详情
      suppressClick.current = moved;
      setDrag(null);
      if (!moved) return;
      // P0：拖出区间后先就地命名，确认才落库（取消不产生「新任务」垃圾数据）
      const range = rectToDateRange(scale, snapshot.startX, x);
      setNaming({
        mode: 'create',
        typeId: snapshot.typeId,
        start: range.start,
        end: range.end,
        anchor: { x: e.clientX, y: e.clientY + 10 },
      });
      return;
    }
    suppressClick.current = snapshot !== null && snapshot.deltaDays !== 0;
    setDrag(null);
    void commitDrag(snapshot);
  };

  const onClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const { x, y } = localPoint(e);
    const bar = hitTestBar(bars, x, y);
    if (bar) {
      requestOpenTask(bar.taskId);
      return;
    }
    const band = hitTestBand(bands, x, y);
    if (band) requestOpenTask(band.taskId);
  };

  // P0：双击任务条 → 应用内气泡改名（替代原生 window.prompt，可 Esc 放弃）
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>): void => {
    const { x, y } = localPoint(e);
    const bar = hitTestBar(bars, x, y);
    if (!bar) return;
    const task = data.tasks.find((t) => t.id === bar.taskId);
    if (!task) return;
    setNaming({
      mode: 'rename',
      taskId: task.id,
      title: task.title,
      anchor: { x: e.clientX, y: e.clientY + 10 },
    });
  };

  /* -------------------- 导航与缩放 -------------------- */
  const goToday = (): void => {
    setAnchor(todayISO());
    if (viewStyle !== 'timeline') return;
    requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (!el) return;
      const s = createScale(mode, todayISO(), {
        semesterStart: data.semester?.startDate,
        semesterEnd: data.semester?.endDate,
        viewportWidth,
      });
      const x = dateToX(s, todayISO());
      el.scrollTo({ left: Math.max(0, x - el.clientWidth / 2), behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    });
  };

  const shiftAnchor = (dir: -1 | 1): void => {
    const step =
      viewStyle === 'month'
        ? 30
        : viewStyle === 'week'
          ? 7
          : mode === 'day'
            ? 1
            : mode === 'week'
              ? 7
              : mode === 'month'
                ? 30
                : 90;
    setAnchor((a) => addDays(a, dir * step));
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const idx = VIEW_MODES.indexOf(mode);
    if (e.deltaY < 0 && idx > 0) setMode(VIEW_MODES[idx - 1]);
    if (e.deltaY > 0 && idx < VIEW_MODES.length - 1) setMode(VIEW_MODES[idx + 1]);
  };

  // P0：点「新建」先就地命名，确认才落库
  const createByButton = (e: React.MouseEvent<HTMLButtonElement>): void => {
    const today = todayISO();
    const r = e.currentTarget.getBoundingClientRect();
    setNaming({
      mode: 'create',
      typeId: lanes[0]?.typeId ?? '',
      start: today,
      end: today,
      anchor: { x: r.left, y: r.bottom + 6 },
    });
  };

  const createAtDate = (date: string): void => {
    requestCreateTask({ startDate: date, dueDate: date, typeId: lanes[0]?.typeId });
  };

  /* -------------------- 泳道顺序（F1.4） -------------------- */
  const moveLane = (typeId: string, dir: -1 | 1): void => {
    const idx = data.laneOrder.indexOf(typeId);
    if (idx < 0) return;
    const next = dir === -1 ? laneUp(data.laneOrder, idx) : laneDown(data.laneOrder, idx);
    void data.setLaneOrder(next);
  };

  /* -------------------- 键盘操作（§5.4 全键盘可达） -------------------- */
  // 方向键切换选中任务，Enter 打开详情，Ctrl+左右平移，Esc 取消选中。
  // 规格书写「平移半个吸附步长」，但任务日期按天存储（CHG-003 落库取整），
  // 因此实际平移 1 天；时段型任务先确认再写库。
  const orderedBars = useMemo(
    () => [...bars].sort((a, b) => a.laneIndex - b.laneIndex || a.x - b.x),
    [bars],
  );

  const nudgeTask = useCallback(
    async (task: Task, delta: 1 | -1) => {
      if (!task.startDate && !task.dueDate && !task.endDate) return;
      // 时段型任务键盘平移同样走应用内确认条（替代 window.confirm）
      if (task.form === 'time-block') {
        setShiftConfirm({ kind: 'nudge', task, delta });
        return;
      }
      await applyNudge(task, delta);
    },
    [applyNudge],
  );

  const onTimelineKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>): void => {
    if (e.key === 'Escape') {
      setSelectedId(undefined);
      return;
    }
    if (e.key === 'Enter') {
      if (selectedId) {
        e.preventDefault();
        requestOpenTask(selectedId);
      }
      return;
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      const task = data.tasks.find((t) => t.id === selectedId);
      if (task) void nudgeTask(task, e.key === 'ArrowRight' ? 1 : -1);
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    if (orderedBars.length === 0) return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
    const current = selectedId ? orderedBars.findIndex((b) => b.taskId === selectedId) : -1;
    const nextIndex = Math.min(orderedBars.length - 1, Math.max(0, (current < 0 ? 0 : current) + dir));
    setSelectedId(orderedBars[nextIndex].taskId);
  };

  const totalWidth = Math.max(scale.width, 320);
  const hasFilter =
    filters.keyword !== '' || filters.typeIds.length > 0 || filters.statuses.length > 0 || filters.tag !== '';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--app-bg)' }}>
      {/* 页面标题（跨页统一） */}
      <div className="ui-page-head" style={{ padding: '0 12px' }}>
        <h1 className="ui-page-title">工作台</h1>
      </div>

      {/* 工具栏：今日定位 | 视图/缩放 | 操作 ‖ 筛选（右侧，与任务页同侧同行） */}
      <div style={toolbarStyle}>
        <span style={groupStyle}>
          <button onClick={() => shiftAnchor(-1)} title="向前翻页" className="ui-btn-ghost" style={navBtnStyle}>
            <ChevronLeft size={16} />
          </button>
          <button onClick={goToday} className="ui-btn-ghost">
            <CalendarDays size={14} /> 今天
          </button>
          <button onClick={() => shiftAnchor(1)} title="向后翻页" className="ui-btn-ghost" style={navBtnStyle}>
            <ChevronRight size={16} />
          </button>
        </span>

        <span style={divider} />

        {/* F1.4 视图样式 + 时间轴缩放档 */}
        <span style={groupStyle}>
          {(Object.keys(VIEW_STYLE_LABEL) as ViewStyle[]).map((s) => (
            <button
              key={s}
              onClick={() => setViewStyle(s)}
              className="ui-btn-ghost"
              style={s === viewStyle ? activeToggle : undefined}
              title={s === 'timeline' ? '时间轴（可拖拽改期）' : '只读呈现，双击空白格新建'}
            >
              {VIEW_STYLE_LABEL[s]}
            </button>
          ))}
          {viewStyle === 'timeline' &&
            VIEW_MODES.map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className="ui-btn-ghost"
                style={m === mode ? activeToggle : undefined}
                title={`${VIEW_LABEL[m]}视图`}
              >
                {VIEW_LABEL[m]}
              </button>
            ))}
        </span>

        <span style={divider} />

        <span style={groupStyle}>
          <button onClick={createByButton} className="ui-btn-primary" disabled={busy}>
            <Plus size={14} /> 新建
          </button>
          <button onClick={() => void undo()} className="ui-btn-ghost" disabled={undoStack.length === 0 || busy} title="Ctrl+Z">
            <Undo2 size={14} /> 撤销{undoStack.length > 0 ? `(${undoStack.length})` : ''}
          </button>
          {/* 任务列表是工作台的列表视图（规格书 F2 能力入口），不做一级导航 */}
          <button
            onClick={() =>
              window.dispatchEvent(new CustomEvent('onepage:open-page', { detail: 'task' }))
            }
            className="ui-btn-ghost"
            title="以列表方式查看与筛选全部任务"
          >
            <ListTodo size={14} /> 任务列表
          </button>

          {viewStyle === 'timeline' && (
            <>
              <button
                onClick={() => setLoadView((v) => !v)}
                className="ui-btn-ghost"
                style={loadView ? activeToggle : undefined}
                title="F1.6 负载视图：同时显示截止型与时间块"
              >
                <Layers size={14} /> 负载视图
              </button>
              <div style={{ position: 'relative' }}>
                <button
                  onClick={() => setLanePanel((v) => !v)}
                  className="ui-btn-ghost"
                  style={lanePanel ? activeToggle : undefined}
                  title="F1.4 泳道顺序"
                >
                  <ChevronUp size={13} />
                  <ChevronDown size={13} /> 泳道
                </button>
                {lanePanel && (
                  <div style={lanePanelStyle}>
                    <div style={{ fontSize: 12, color: 'var(--app-text-muted)', marginBottom: 4 }}>上移 / 下移泳道</div>
                    {lanes.map((lane) => (
                      <div key={lane.typeId} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0' }}>
                        <span
                          style={{ width: 8, height: 8, borderRadius: 2, background: lane.color, flex: '0 0 auto' }}
                        />
                        <span style={{ flex: 1, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {lane.name}
                        </span>
                        <button onClick={() => moveLane(lane.typeId, -1)} style={miniBtn} title="上移">
                          ↑
                        </button>
                        <button onClick={() => moveLane(lane.typeId, 1)} style={miniBtn} title="下移">
                          ↓
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          <button
            type="button"
            className="ui-btn-ghost"
            title="查看已录入的课表"
            onClick={() =>
              window.dispatchEvent(new CustomEvent('onepage:open-page', { detail: 'semester' }))
            }
          >
            <CalendarDays size={14} /> 课表
          </button>

          {perfAvailable && (
            <button
              onClick={() => setShowPerf((v) => !v)}
              className="ui-btn-ghost"
              style={showPerf ? activeToggle : undefined}
              title="F1.5 内置性能面板"
            >
              <Gauge size={14} /> 性能
            </button>
          )}
        </span>

        <span style={{ flex: 1 }} />

        <span style={groupStyle}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
            <Filter size={14} />
            <input
              value={filters.keyword}
              onChange={(e) => setFilters({ keyword: e.target.value })}
              placeholder="搜索标题/备注/标签"
              style={input}
            />
          </label>

          <input
            value={filters.tag}
            onChange={(e) => setFilters({ tag: e.target.value })}
            placeholder="标签"
            style={{ ...input, maxWidth: 88 }}
            title="按标签精确筛选（F1.4）"
          />

          <select
            value={filters.statuses[0] ?? ''}
            onChange={(e) => setFilters({ statuses: e.target.value ? [e.target.value] : [] })}
            style={input}
          >
            <option value="">全部状态</option>
            <option value="not-started">未开始</option>
            <option value="in-progress">进行中</option>
            <option value="overdue">已逾期</option>
            <option value="done">已完成</option>
          </select>

          <select
            value={filters.typeIds[0] ?? ''}
            onChange={(e) => setFilters({ typeIds: e.target.value ? [e.target.value] : [] })}
            style={input}
          >
            <option value="">全部类型</option>
            {data.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          {hasFilter && (
            <button onClick={() => setFilters({ keyword: '', typeIds: [], statuses: [], tag: '' })} className="ui-btn-ghost">
              <RotateCcw size={14} /> 清筛选
            </button>
          )}
        </span>
      </div>

      {showHint && (
        <div style={hintBarStyle} role="note" aria-label="画布操作提示">
          <span>拖拽任务条改期 · 双击任务条改名 · 双击空白处新建</span>
          <button
            type="button"
            className="ui-btn-ghost"
            style={{ marginLeft: 'auto', padding: '0 6px', fontSize: 12 }}
            onClick={() => {
              setShowHint(false);
              void setSetting(GANTT_HINT_KEY, '1');
            }}
          >
            知道了
          </button>
        </div>
      )}

      {shiftConfirm && (
        <div
          role="alertdialog"
          aria-label="平移确认"
          style={{
            padding: '6px 12px',
            fontSize: 12,
            background: 'var(--app-surface)',
            borderBottom: '1px solid var(--app-border)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>
            {shiftConfirm.kind === 'drag'
              ? `确认把时间块「${shiftConfirm.state.task.title}」整体平移 ${shiftConfirm.state.deltaDays} 天？`
              : `「${shiftConfirm.task.title}」是时段型任务，确认整体平移 ${
                  shiftConfirm.delta > 0 ? '+' : ''
                }${shiftConfirm.delta} 天？`}
          </span>
          <button className="ui-btn-primary" onClick={() => void confirmShift()} disabled={busy}>
            确认平移
          </button>
          <button className="ui-btn-ghost" onClick={() => setShiftConfirm(null)}>
            取消
          </button>
        </div>
      )}

      {(data.error || toast || data.notice) && (
        <div
          style={{
            padding: '6px 12px',
            fontSize: 12,
            color: data.error ? 'var(--app-danger)' : 'var(--app-text-muted)',
            background: 'var(--app-surface)',
            borderBottom: '1px solid var(--app-border)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <span>{data.error ?? toast?.text ?? data.notice}</span>
          {toast?.action && !data.error && (
            <button className="ui-btn-ghost" onClick={() => void runToastAction(toast.action!)} disabled={busy}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}

      {viewStyle === 'timeline' ? (
        /* 主体：左侧泳道标题 + 右侧可横向滚动的时间轴 */
        <div style={{ display: 'flex', flex: 1, minHeight: 0, position: 'relative' }}>
          <div style={{ width: LABEL_WIDTH, flex: '0 0 auto', background: 'var(--app-surface)' }}>
            <div style={{ height: AXIS_HEIGHT, borderBottom: '1px solid var(--app-border)' }} />
            <canvas ref={labelsRef} />
          </div>

          <div
            ref={scrollRef}
            onWheel={onWheel}
            style={{ flex: 1, overflowX: 'auto', overflowY: 'hidden', position: 'relative' }}
          >
            <div style={{ width: totalWidth, height: AXIS_HEIGHT + height, position: 'relative' }}>
              <canvas ref={axisRef} style={{ position: 'absolute', left: 0, top: 0 }} />
              <canvas ref={gridRef} style={{ position: 'absolute', left: 0, top: AXIS_HEIGHT }} />
              <canvas ref={barsRef} style={{ position: 'absolute', left: 0, top: AXIS_HEIGHT }} />
              <canvas
                ref={overlayRef}
                tabIndex={0}
                aria-label="任务时间轴：方向键切换任务，Enter 打开详情，Ctrl+左右方向键平移一天，Esc 取消选中"
                style={{ position: 'absolute', left: 0, top: AXIS_HEIGHT, cursor: 'crosshair', touchAction: 'none' }}
                onPointerDown={(e) => {
                  (e.currentTarget as HTMLCanvasElement).focus();
                  onPointerDown(e);
                }}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onClick={onClick}
                onDoubleClick={onDoubleClick}
                onPointerLeave={() => setHovered(null)}
                onKeyDown={onTimelineKeyDown}
              />
            </div>
          </div>

          {/* F1.3-9 空状态：没有任何任务类型时，画布上无从下手，给出引导与一键建 */}
          {data.tasks.length === 0 && !data.loading && (
            <div style={emptyStateStyle}>
              <EmptyState
                icon={CalendarRange}
                title={hasFilter ? '没有符合筛选的任务' : '暂无计划任务'}
                desc={
                  hasFilter
                    ? '试试调整关键词、状态或类型筛选。'
                    : '点「新建」输入名称即可创建；也可以先去学期与课表导入课程，再一键生成时间块。'
                }
                action={
                  hasFilter ? (
                    <button
                      type="button"
                      className="ui-btn-ghost"
                      onClick={() => setFilters({ keyword: '', typeIds: [], statuses: [], tag: '' })}
                    >
                      <RotateCcw size={14} /> 清筛选
                    </button>
                  ) : (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
                      <button
                        onClick={(e) => {
                          const today = todayISO();
                          const r = e.currentTarget.getBoundingClientRect();
                          setNaming({
                            mode: 'create',
                            typeId: '',
                            start: today,
                            end: today,
                            anchor: { x: r.left, y: r.bottom + 6 },
                          });
                        }}
                        className="ui-btn-primary"
                        disabled={busy}
                      >
                        <Plus size={14} /> 新建任务
                      </button>
                      <button
                        type="button"
                        className="ui-btn-ghost"
                        onClick={() =>
                          window.dispatchEvent(new CustomEvent('onepage:open-page', { detail: 'semester' }))
                        }
                      >
                        去导入课表
                      </button>
                    </div>
                  )
                }
              />
            </div>
          )}
        </div>
      ) : (
        <CalendarView
          kind={viewStyle}
          anchor={anchor}
          tasks={data.tasks}
          types={data.types}
          today={todayISO()}
          onOpenTask={requestOpenTask}
          onCreateTaskAt={createAtDate}
        />
      )}

      {/* 底部状态（只留实时数据；快捷键与操作说明已收编到帮助中心） */}
      <div style={statusBarStyle}>
        <span>
          {scale.start} ~ {scale.end}（{scale.totalDays} 天）
        </span>
        <span>
          任务 {bars.length} 条 / 时间块 {bands.length} 个 / 命中 {data.tasks.length} 条
        </span>
        <span>泳道 {lanes.length}</span>
        {data.loading && <span>加载中…</span>}
      </div>

      {showPerf && <PerfPanel tasks={data.tasks} laneCount={lanes.length} barCount={bars.length} />}

      {/* 任务浮层（详情抽屉 / 完整表单）：外壳一次只挂一个模块，见 TaskOverlayBridge 的文件头 */}
      <TaskOverlayBridge />

      {/* 就地命名气泡：新建先命名再落库；双击任务条应用内改名 */}
      {naming && (
        <TaskNameBubble
          mode={naming.mode}
          initialTitle={naming.title}
          anchor={naming.anchor}
          onSubmit={(title) => void (naming.mode === 'create' ? commitCreate(title) : commitRename(title))}
          onCancel={() => setNaming(null)}
        />
      )}
    </div>
  );
}

/** 工具栏分组容器：组内紧凑，组间用分隔竖线区分 */
const groupStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
};

/** 切换类按钮的激活态（配合 .ui-btn-ghost 使用） */
const activeToggle: React.CSSProperties = {
  background: 'var(--app-primary-soft)',
  borderColor: 'var(--app-primary)',
  color: 'var(--app-primary)',
};

/** 纯图标导航按钮：在 ghost 基础上收紧左右 padding */
const navBtnStyle: React.CSSProperties = { padding: '0 8px' };

const miniBtn: React.CSSProperties = {
  padding: '0 5px',
  fontSize: 11,
  lineHeight: '18px',
  border: '1px solid var(--app-border)',
  borderRadius: 3,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  cursor: 'pointer',
};

const divider: React.CSSProperties = {
  width: 1,
  height: 18,
  background: 'var(--app-border)',
  margin: '0 2px',
};

const input: React.CSSProperties = {
  padding: '4px 6px',
  fontSize: 12,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  maxWidth: 180,
};

const GANTT_HINT_KEY = 'ui.gantt.hint.dismissed';

const hintBarStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '4px 12px',
  fontSize: 12,
  color: 'var(--app-text-muted)',
  background: 'var(--app-surface)',
  borderBottom: '1px solid var(--app-border)',
};

/** F1.3-9 空状态引导（没有任务类型时覆盖在画布中央） */
const emptyStateStyle: React.CSSProperties = {
  position: 'absolute',
  left: '50%',
  top: '40%',
  transform: 'translate(-50%, -50%)',
  width: 'min(420px, 86%)',
  padding: 18,
  textAlign: 'center',
  border: '1px solid var(--app-border)',
  borderRadius: 8,
  background: 'var(--app-surface)',
  boxShadow: '0 6px 20px rgba(0,0,0,.10)',
  zIndex: 20,
};

const lanePanelStyle: React.CSSProperties = {
  position: 'absolute',
  top: '100%',
  left: 0,
  zIndex: 30,
  width: 208,
  marginTop: 4,
  padding: 8,
  border: '1px solid var(--app-border)',
  borderRadius: 6,
  background: 'var(--app-surface)',
  boxShadow: '0 6px 18px rgba(0,0,0,.18)',
  maxHeight: 320,
  overflowY: 'auto',
};

const toolbarStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
  borderBottom: '1px solid var(--app-border)',
  background: 'var(--app-surface)',
  flexWrap: 'wrap',
};

const statusBarStyle: React.CSSProperties = {
  display: 'flex',
  gap: 16,
  padding: '4px 12px',
  fontSize: 12,
  color: 'var(--app-text-muted)',
  borderTop: '1px solid var(--app-border)',
  background: 'var(--app-surface)',
};
