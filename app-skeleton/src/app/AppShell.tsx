import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ComponentType, CSSProperties } from 'react';
import { invoke } from '@tauri-apps/api/core';
import {
  BarChart3,
  Bell,
  Command,
  Search,
  Copy,
  CircleHelp,
  CalendarDays,
  ChevronRight,
  GanttChartSquare,
  LayoutGrid,
  ListChecks,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  ScanText,
  Settings,
  Square,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { ModuleDefinition, Task } from '@contracts/types';
import { moduleRegistry } from './registry';
import { getSetting, onStatusItemsChange, setSetting, toast, type StatusItem } from './shell-api';
import { repoPort } from './repo-port';
import { onTaskChanged, requestCreateTask, requestOpenTask } from '@/lib/db/events';
import { taskIdFromNotificationPayload } from './notification-target';
import { loadAiConfig } from '@/modules/ai/ai-config';
import AiDrawer, { type AiDrawerRequest } from './ai/AiDrawer';
import SuggestionCard from './ai/SuggestionCard';
import CommandPalette, { type CommandItem } from './global/CommandPalette';
import NotificationCenter, { type NotificationItem } from './global/NotificationCenter';
import HelpPanel from './help/HelpPanel';
import PageSkeleton from './components/PageSkeleton';
import styles from './AppShell.module.css';

interface NavEntry {
  id: string;
  name: string;
  icon?: string;
  order?: number;
  // P4：类型化组件位（替代 unknown + 渲染前强转），支持 lazy 组件
  component: ComponentType;
}

// P2：显式图标表替代全量 icons 动态索引——全量注册表进主包且阻碍 tree-shaking
const NAV_ICONS: Record<string, LucideIcon> = {
  BarChart3,
  CalendarDays,
  GanttChartSquare,
  LayoutGrid,
  ListChecks,
  ScanText,
  Settings,
  Sparkles,
  Zap,
};

function NavIcon({ name }: { name?: string }) {
  const Cmp = name ? NAV_ICONS[name] : undefined;
  if (Cmp) return <Cmp size={16} />;
  return <LayoutGrid size={16} />;
}

/** 导航图标：点击时缩放 + 星点迸发（key 变化触发重放） */
function NavGlyph({
  id,
  icon,
  wiggle,
}: {
  id: string;
  icon?: string;
  wiggle: { id: string; n: number };
}) {
  const on = wiggle.id === id;
  return (
    <span
      key={on ? wiggle.n : 'idle'}
      className={`${styles.navIcon} ${on ? styles.navIconPop : ''}`}
    >
      <NavIcon name={icon} />
      {on && (
        <span className={styles.navSparkles} aria-hidden>
          {SPARKLE_BURST.map((s) => (
            <i
              key={`${s.dx},${s.dy}`}
              style={
                {
                  '--dx': `${s.dx}px`,
                  '--dy': `${s.dy}px`,
                  '--delay': `${s.delay}ms`,
                  '--sz': `${s.size}px`,
                } as CSSProperties
              }
            />
          ))}
        </span>
      )}
    </span>
  );
}

// 点击图标时的星点迸发：7 颗四角星沿径向散开，半径克制在侧栏内不被裁切
const SPARKLE_BURST = [
  { dx: 0, dy: -16, delay: 0, size: 8 },
  { dx: 11, dy: -11, delay: 45, size: 5 },
  { dx: 16, dy: 1, delay: 15, size: 7 },
  { dx: 10, dy: 12, delay: 70, size: 5 },
  { dx: -10, dy: 12, delay: 25, size: 7 },
  { dx: -16, dy: 1, delay: 55, size: 5 },
  { dx: -11, dy: -11, delay: 35, size: 4 },
] as const;

/** 系统开启「减少动态效果」时，装饰性动效一律不播放 */
function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// 窗口最小宽度为 1024，断点设在其上方，缩到接近最小时自动收起
const SIDEBAR_BREAKPOINT = 1120;

/** 本地日期 YYYY-MM-DD（不能用 toISOString，避免时区偏移） */
function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDay(d);
}

function dayDiff(from: string, to: string): number {
  return Math.round(
    (new Date(`${to}T00:00:00`).getTime() - new Date(`${from}T00:00:00`).getTime()) / 86400000,
  );
}

// 一级导航回归规格书 §2.1：工作台（甘特）/ 我的模块 / 智能 / 统计 / 设置
// 唯一保留的合并：AI 助手与智能摄入同属「智能」
interface NavGroupDef {
  id: string;
  name: string;
  icon: string;
  children: string[];
}

const NAV_GROUPS: NavGroupDef[] = [
  { id: 'group-smart', name: '智能', icon: 'Sparkles', children: ['ai', 'ingest'] },
];

const NAV_ORDER = ['gantt', 'modules', 'group-smart', 'stats', 'settings'];

// 导航显示名（不动模块自身定义）：甘特页即规格书里的「工作台（主页）」
const NAV_LABELS: Record<string, string> = { gantt: '工作台' };

// 计划里没有独立一级入口的页面：任务从工作台进入，学期走顶栏学期选择器，录入是动作
// example 是给模块开发者参考的最小示例，不占 v1.0 的一级导航位
const NAV_HIDDEN = new Set(['quick-capture', 'task', 'semester', 'example']);

// 隐藏页归属：在任务列表时，一级导航仍高亮它所属的「工作台」
const NAV_PARENT: Record<string, string> = { task: 'gantt' };

type NavRow =
  | { kind: 'item'; key: string; entry: NavEntry }
  | { kind: 'group'; key: string; def: NavGroupDef; children: NavEntry[] };

export default function AppShell() {
  // 内置页面（外壳自有，不占模块注册表）：我的模块 = 固定模块位画布（F4.1）
  const [builtins, setBuiltins] = useState<NavEntry[]>([]);
  useEffect(() => {
    import('./modules-page/MyModulesPage').then((m) => {
      setBuiltins([
        { id: 'modules', name: '我的模块', icon: 'Blocks', order: 20, component: m.default },
      ]);
    });
  }, []);

  // BUG-013 防线：启动心跳。settings 表写入 app.lastBootAt 证明「前端已加载 + DB 已就绪」，
  // 供 启动应用.cmd 的可加载性自检轮询（外部进程直读运行中的 WAL 库会 disk I/O error，
  // 自检脚本需先拷贝 db+wal+shm 三件再查，见 scripts/check-db-heartbeat.py）。
  useEffect(() => {
    void setSetting('app.lastBootAt', new Date().toISOString()).catch(() => undefined);
  }, []);

  // BUG-013 运行期防线：通知 Rust watchdog「前端已挂载」。30s 内未 invoke 则 Rust 弹窗询问
  // （继续等待 / 退出），保护用户直接双击 exe（绕开 启动应用.cmd）的场景。
  // invoke 失败仅在非 Tauri 预览环境，此时无 watchdog，catch 忽略即可。
  useEffect(() => {
    void invoke('frontend_ready').catch(() => undefined);
  }, []);

  const navEntries: NavEntry[] = [
    // P4：契约 ModuleDefinition.component 为 unknown（插件宿主宽容），进入导航前
    // 统一收窄为 ComponentType（lazy 组件兼容），渲染处不再需要强转
    ...moduleRegistry.map((m) => ({ ...m, component: m.component as ComponentType })),
    ...builtins,
  ].sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

  const [active, setActive] = useState<string>('');

  // 按 NAV_ORDER 组装一级行；未配置的新模块（未来插件、开发示例）追加在末尾
  const entryById = new Map(navEntries.map((e) => [e.id, e]));
  const navRows: NavRow[] = [];
  const placed = new Set<string>();
  for (const id of NAV_ORDER) {
    const group = NAV_GROUPS.find((g) => g.id === id);
    if (group) {
      const children = group.children
        .map((cid) => entryById.get(cid))
        .filter((e): e is NavEntry => e !== undefined);
      children.forEach((c) => placed.add(c.id));
      if (children.length > 0) navRows.push({ kind: 'group', key: group.id, def: group, children });
      continue;
    }
    const entry = entryById.get(id);
    if (entry) {
      placed.add(entry.id);
      if (!NAV_HIDDEN.has(entry.id)) navRows.push({ kind: 'item', key: entry.id, entry });
    }
  }
  for (const entry of navEntries) {
    if (!placed.has(entry.id) && !NAV_HIDDEN.has(entry.id)) {
      navRows.push({ kind: 'item', key: entry.id, entry });
    }
  }

  // 首页 = 第一行可直达的页面
  const homeId = navRows.find((r) => r.kind === 'item')?.entry.id ?? '';
  // 分组高亮：当前页属于哪个二级分组
  const activeGroup = NAV_GROUPS.find((g) => g.children.includes(active))?.id ?? '';
  // 指示器跟随「当前分组行」或「当前独立项」（隐藏页跟随其归属页）
  const indicatorKey = activeGroup || NAV_PARENT[active] || active;

  useEffect(() => {
    if (!active && homeId) setActive(homeId);
  }, [active, homeId]);

  // 滑动指示器（动效库「Sliding Indicator Tabs」）：只在选中项之间平移，不重排布局
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  const [indicator, setIndicator] = useState<{ top: number; height: number } | null>(null);

  const syncIndicator = useCallback(() => {
    const el = itemRefs.current.get(indicatorKey);
    if (!el) {
      setIndicator(null);
      return;
    }
    setIndicator({ top: el.offsetTop, height: el.offsetHeight });
  }, [indicatorKey]);

  useLayoutEffect(() => {
    syncIndicator();
  }, [syncIndicator, navEntries.length]);

  useEffect(() => {
    const onResize = () => syncIndicator();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [syncIndicator]);

  // 滚动阴影（动效库「Scroll Shadow」）：内容区一旦滚动，顶栏才浮现阴影
  // 用捕获阶段监听，兼容「整页滚动」和「页内独立滚动容器」两种实现
  const contentRef = useRef<HTMLElement | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = (e: Event) => {
      const target = e.target;
      const top =
        target instanceof HTMLElement
          ? target.scrollTop
          : (document.documentElement.scrollTop || document.body.scrollTop);
      const inside =
        target === document || target === document.documentElement
          ? true
          : contentRef.current?.contains(target as Node) ?? false;
      if (inside) setScrolled(top > 2);
    };
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  // 切换页面后滚动位置会重置，同步收回阴影
  useEffect(() => {
    setScrolled(false);
  }, [active]);

  // 侧边栏：可手动收起；窗口窄于断点时自动收起（不覆盖用户已保存的偏好）
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ui.sidebar') === 'collapsed';
    } catch {
      return false;
    }
  });

  // 用户显式选择（跨断点后按此恢复）
  const prefRef = useRef<boolean>(collapsed);
  const wasNarrowRef = useRef<boolean>(false);

  useEffect(() => {
    const onResize = (): void => {
      const narrow = window.innerWidth < SIDEBAR_BREAKPOINT;
      // 只在跨越断点时处理，避免拖拽窗口过程中反复强制收起
      if (narrow === wasNarrowRef.current) return;
      wasNarrowRef.current = narrow;
      setCollapsed(narrow ? true : prefRef.current);
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const toggleSidebar = (): void => {
    setCollapsed((prev) => {
      const next = !prev;
      prefRef.current = next;
      try {
        localStorage.setItem('ui.sidebar', next ? 'collapsed' : 'expanded');
      } catch {
        // 存储不可用时仅当前会话生效
      }
      return next;
    });
  };

  // 页面切换：快速淡入淡出（先 90ms 淡出，切换后由 page-enter 140ms 淡入）
  const [fading, setFading] = useState(false);
  const switchingRef = useRef(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const switchPage = (id: string): void => {
    if (!id || id === active) return;
    if (prefersReducedMotion()) {
      setActive(id);
      return;
    }
    if (switchingRef.current) return;
    switchingRef.current = true;
    setFading(true);
    window.setTimeout(() => {
      setActive(id);
      setFading(false);
      switchingRef.current = false;
    }, 90);
  };

  // 侧栏鱼眼缩放（动效库「macOS Fisheye Dock」）：只放大图标，最大 1.55 倍
  // 图标点击：轻微缩放 + 四周星点迸发。n 递增用于重复点击时重放动画
  const [iconWiggle, setIconWiggle] = useState<{ id: string; n: number }>({ id: '', n: 0 });

  // 二级菜单：悬停展开、离开收回；点击也可切换（键盘/触屏）
  const [flyout, setFlyout] = useState<{ groupId: string; top: number; left: number } | null>(null);
  const groupRefs = useRef(new Map<string, HTMLDivElement>());
  const openTimer = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);

  const clearFlyoutTimers = (): void => {
    if (openTimer.current !== null) window.clearTimeout(openTimer.current);
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  };

  const openGroupFlyout = (groupId: string): void => {
    const el = groupRefs.current.get(groupId);
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setFlyout({ groupId, top: rect.top, left: rect.right + 6 });
  };

  const scheduleOpen = (groupId: string): void => {
    clearFlyoutTimers();
    openTimer.current = window.setTimeout(() => openGroupFlyout(groupId), 70);
  };

  const scheduleClose = (): void => {
    clearFlyoutTimers();
    closeTimer.current = window.setTimeout(() => setFlyout(null), 160);
  };

  // 切换页面 / Esc / 滚动 / 窗口尺寸变化时收起二级菜单
  useEffect(() => {
    setFlyout(null);
  }, [active]);

  useEffect(() => {
    if (!flyout) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setFlyout(null);
    };
    const onClose = (): void => setFlyout(null);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onClose);
    document.addEventListener('scroll', onClose, { capture: true, passive: true });
    return () => {
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onClose);
      document.removeEventListener('scroll', onClose, { capture: true });
    };
  }, [flyout]);

  useEffect(() => clearFlyoutTimers, []);

  // 模块内跳转（如工作台工具条的「任务列表」）：统一走外壳切页，保持转场一致
  const switchPageRef = useRef(switchPage);
  switchPageRef.current = switchPage;
  useEffect(() => {
    const onOpen = (e: Event): void => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === 'string' && id) switchPageRef.current(id);
    };
    window.addEventListener('onepage:open-page', onOpen);
    return () => window.removeEventListener('onepage:open-page', onOpen);
  }, []);

  // Rust 后台通知线程：点击系统通知 → 跳任务页（规格书行 898 点击定位）
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import('@tauri-apps/api/event')
      .then(({ listen }) => listen('notification:open-tasks', () => switchPageRef.current('task')))
      .then((off) => {
        if (cancelled) off();
        else unlisten = off;
      })
      .catch(() => undefined); // 浏览器预览无 Tauri 事件桥，忽略
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  // 启动即注册快速录入全局热键（此前只在隐藏的「快速录入」设置页挂载时注册，
  // 用户根本进不去该页 → 热键从未生效）。注册失败不打扰用户，仅记日志，
  // 可到「设置 → 系统」里查看状态或换组合键。
  useEffect(() => {
    void import('../modules/quick-capture/hotkey.ts')
      .then(({ isTauriRuntime, loadAccelerator, registerShortcut }) => {
        if (!isTauriRuntime()) return;
        return registerShortcut(loadAccelerator()).then((result) => {
          if (!result.ok) console.warn('[quick-capture] 全局热键注册失败：', result.message);
        });
      })
      .catch(() => undefined);
  }, []);

  const onNavPointerMove = (e: React.PointerEvent<HTMLElement>): void => {
    if (prefersReducedMotion()) return;
    const y = e.clientY;
    itemRefs.current.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const distance = Math.abs(y - (rect.top + rect.height / 2));
      const falloff = Math.cos(Math.min(distance / 110, 1) * (Math.PI / 2));
      el.style.setProperty('--dock-scale', (1 + 0.55 * falloff).toFixed(3));
    });
  };

  const resetDock = (): void => {
    itemRefs.current.forEach((el) => el.style.setProperty('--dock-scale', '1'));
  };

  const [statusItems, setStatusItems] = useState<StatusItem[]>([]);
  useEffect(() => onStatusItemsChange(setStatusItems), []);

  // 外壳级数据快照：状态栏、通知中心、建议卡片共用
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [live, setLive] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const [lastBackup, setLastBackup] = useState('');
  const [aiSuggestion, setAiSuggestion] = useState('');

  const refreshShellData = useCallback(async () => {
    try {
      setLive(await repoPort.isLive());
      const tasks = await repoPort.getTasks();
      setAllTasks(tasks.filter((t) => t.status !== 'done' && !t.settled));
    } catch {
      setAllTasks([]);
    }
    try {
      const cfg = await loadAiConfig();
      setAiReady(cfg.hasKey);
    } catch {
      setAiReady(false);
    }
    try {
      setLastBackup((await getSetting('backup.lastAt')) ?? '');
    } catch {
      setLastBackup('');
    }
  }, []);

  useEffect(() => {
    void refreshShellData();
  }, [refreshShellData]);

  useEffect(() => onTaskChanged(() => void refreshShellData()), [refreshShellData]);

  // 浮层：命令面板 / 全局搜索 / 通知中心 / AI 抽屉
  const [palette, setPalette] = useState<'command' | 'search' | null>(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiRequest, setAiRequest] = useState<AiDrawerRequest>({ seq: 0 });

  useEffect(() => {
    const onAi = (e: Event): void => {
      const detail = (e as CustomEvent<Omit<AiDrawerRequest, 'seq'>>).detail ?? {};
      setAiRequest((prev) => ({ ...prev, ...detail, seq: prev.seq + 1 }));
      setAiOpen(true);
    };
    const onCmd = (): void => setPalette('command');
    const onSearch = (): void => setPalette('search');
    const onNotif = (): void => setNotifOpen(true);
    window.addEventListener('onepage:ai-open', onAi);
    window.addEventListener('onepage:open-command', onCmd);
    window.addEventListener('onepage:open-search', onSearch);
    window.addEventListener('onepage:open-notifications', onNotif);
    return () => {
      window.removeEventListener('onepage:ai-open', onAi);
      window.removeEventListener('onepage:open-command', onCmd);
      window.removeEventListener('onepage:open-search', onSearch);
      window.removeEventListener('onepage:open-notifications', onNotif);
    };
  }, []);

  const openTaskFromShell = useCallback((taskId: string) => {
    switchPageRef.current('gantt');
    window.setTimeout(() => requestOpenTask(taskId), 200);
  }, []);

  // D2-1（规格书行 898「点击通知能定位任务」）：Rust 侧现在会带任务 id 发
  // `notification:open-task`；拿到 id 就打开该任务的详情抽屉。
  // 取不到 id 时 Rust 会改发旧的 `notification:open-tasks`（上面那个 effect 兜底跳任务页）。
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen<{ taskId?: string }>('notification:open-task', (event) => {
          const taskId = taskIdFromNotificationPayload(event.payload);
          if (taskId) openTaskFromShell(taskId);
          else switchPageRef.current('task');
        }),
      )
      .then((off) => {
        if (cancelled) off();
        else unlisten = off;
      })
      .catch(() => undefined); // 浏览器预览无 Tauri 事件桥，忽略
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [openTaskFromShell]);

  const newTaskFromShell = useCallback(() => {
    switchPageRef.current('gantt');
    window.setTimeout(() => requestCreateTask(), 200);
  }, []);

  // §2.3 全局快捷键（Ctrl+Shift+N 由 Rust 全局热键处理）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // 焦点落在输入控件时不劫持输入相关键（T-40/T-41：输入框里 Ctrl+N/Ctrl+F/Alt+数字
      // 应只做文本框自身行为）；Ctrl+K 命令面板 / Ctrl+Shift+A AI 抽屉 / Esc 是全局功能键，保持全局生效
      const typing =
        e.target instanceof HTMLElement &&
        (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName));
      if (mod && !e.shiftKey && key === 'k') {
        e.preventDefault();
        setPalette('command');
      } else if (mod && e.shiftKey && key === 'a') {
        e.preventDefault();
        setAiOpen((v) => !v);
      } else if (e.key === 'Escape') {
        setPalette(null);
        setNotifOpen(false);
      } else if (typing) {
        return;
      } else if (mod && !e.shiftKey && key === 'n') {
        e.preventDefault();
        newTaskFromShell();
      } else if (mod && !e.shiftKey && key === 'f') {
        e.preventDefault();
        setPalette('search');
      } else if (e.altKey && key === '1') {
        e.preventDefault();
        switchPageRef.current('gantt');
      } else if (e.altKey && key === '2') {
        e.preventDefault();
        switchPageRef.current('modules');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newTaskFromShell]);

  const today = localDay(new Date());
  const todayTasks = allTasks.filter((t) => {
    const d = t.dueDate ?? t.startDate;
    return d === today;
  });
  const upcoming = allTasks.filter((t) => {
    const d = t.dueDate ?? t.startDate;
    return d !== undefined && d >= today && d <= addDays(today, 3);
  });
  const todayCount = live ? String(todayTasks.length) : '—';

  // 通知中心：任务提醒 + AI 建议摘要
  const notifications: NotificationItem[] = [];
  for (const t of allTasks) {
    const d = t.dueDate ?? t.startDate;
    if (!d) continue;
    const diff = dayDiff(today, d);
    if (diff < 0) {
      notifications.push({
        id: `overdue-${t.id}`,
        title: `已逾期 ${-diff} 天：${t.title}`,
        meta: `原定 ${d}`,
        tone: 'danger',
        taskId: t.id,
      });
    } else if (diff === 0) {
      notifications.push({
        id: `today-${t.id}`,
        title: `今天到期：${t.title}`,
        meta: d,
        tone: 'warn',
        taskId: t.id,
      });
    } else if (diff === 1) {
      notifications.push({
        id: `tomorrow-${t.id}`,
        title: `明天到期：${t.title}`,
        meta: d,
        tone: 'default',
        taskId: t.id,
      });
    }
  }
  notifications.sort((a, b) => (a.tone === 'danger' ? -1 : 0) - (b.tone === 'danger' ? -1 : 0));
  if (aiSuggestion) {
    notifications.unshift({
      id: 'ai-suggestion',
      title: aiSuggestion,
      meta: 'AI 建议',
      tone: 'ok',
    });
  }

  const [notifSeen, setNotifSeen] = useState(false);
  useEffect(() => {
    try {
      setNotifSeen(localStorage.getItem(`notify.seen.${today}`) === '1');
    } catch {
      setNotifSeen(false);
    }
  }, [today]);
  useEffect(() => {
    if (!notifOpen) return;
    setNotifSeen(true);
    try {
      localStorage.setItem(`notify.seen.${today}`, '1');
    } catch {
      /* 仅当前会话已读 */
    }
  }, [notifOpen, today]);
  const unread = notifSeen ? 0 : notifications.length;

  const activeEntry = navEntries.find((m) => m.id === active);
  const ActiveComponent = activeEntry?.component;

  const onQuickCapture = async () => {
    try {
      await invoke('open_quick_capture');
    } catch (e) {
      toast(`快速录入暂不可用：${String(e)}`, 'warn');
    }
  };

  // 命令面板（Ctrl+K）：页面跳转 + 常用动作
  const commands: CommandItem[] = [
    { id: 'cmd-gantt', label: '打开工作台', hint: 'Alt+1', run: () => switchPage('gantt') },
    { id: 'cmd-modules', label: '打开我的模块', hint: 'Alt+2', run: () => switchPage('modules') },
    {
      id: 'cmd-ai',
      label: '打开 AI 助手',
      hint: 'Ctrl+Shift+A',
      run: () => setAiOpen(true),
    },
    { id: 'cmd-ingest', label: '智能摄入', run: () => switchPage('ingest') },
    { id: 'cmd-stats', label: '统计', run: () => switchPage('stats') },
    { id: 'cmd-settings', label: '设置', run: () => switchPage('settings') },
    { id: 'cmd-new', label: '新建任务', hint: 'Ctrl+N', run: newTaskFromShell },
    { id: 'cmd-quick', label: '快速录入窗口', hint: 'Ctrl+Shift+N', run: () => void onQuickCapture() },
    { id: 'cmd-search', label: '搜索任务', hint: 'Ctrl+F', run: () => setPalette('search') },
    { id: 'cmd-help', label: '帮助与快捷键', run: () => setHelpOpen(true) },
  ];

  // 无边框窗口：自绘最小化/最大化/关闭，并跟随窗口状态切换图标
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    (async () => {
      try {
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const win = getCurrentWindow();
        const sync = async () => {
          const value = await win.isMaximized().catch(() => false);
          if (!disposed) setMaximized(value);
        };
        await sync();
        const off = await win.onResized(() => void sync());
        if (disposed) off();
        else unlisten = off;
      } catch {
        // 浏览器预览环境无窗口 API，忽略
      }
    })();
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const onWindowAction = async (action: 'minimize' | 'maximize' | 'close') => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      const win = getCurrentWindow();
      if (action === 'minimize') await win.minimize();
      else if (action === 'maximize') {
        await win.toggleMaximize();
        setMaximized(await win.isMaximized().catch(() => false));
      } else {
        await win.close();
      }
    } catch (e) {
      toast(`窗口操作失败：${String(e)}`, 'warn');
    }
  };

  return (
    <div className={styles.shell}>
      <header
        className={`${styles.topbar} ${scrolled ? styles.topbarScrolled : ''}`}
        data-tauri-drag-region
      >
        <button
          type="button"
          className={styles.iconBtn}
          onClick={toggleSidebar}
          title={collapsed ? '展开侧边栏' : '收起侧边栏'}
          aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
        >
          {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
        </button>
        <button
          type="button"
          className={styles.brand}
          onClick={() => switchPage(homeId)}
          title="回到首页"
        >
          <img className={styles.brandLogo} src="/logo.png" alt="" draggable={false} />
          <span className={styles.brandText} data-tauri-drag-region>
            寸页流年
          </span>
        </button>
        <span className={styles.topbarDivider} />
        <button
          type="button"
          className={styles.semesterBtn}
          onClick={() => switchPage('semester')}
          title="学期与课表（学期切换）"
        >
          <CalendarDays size={14} />
          <span>学期</span>
        </button>
        <button
          type="button"
          className={styles.searchBtn}
          onClick={() => setPalette('search')}
          title="全局搜索（Ctrl+F）"
        >
          <Search size={14} />
          <span>搜索</span>
          <kbd className={styles.miniKbd}>Ctrl+F</kbd>
        </button>
        <button className={styles.quickAdd} onClick={onQuickCapture} title="快速录入">
          ＋ 快速录入
        </button>
        <button
          type="button"
          className={styles.iconBtn}
          onClick={() => setPalette('command')}
          title="命令面板（Ctrl+K）"
          aria-label="命令面板"
        >
          <Command size={16} />
        </button>
        <span className={styles.topbarSpacer} data-tauri-drag-region />
        <button
          type="button"
          className={`${styles.iconBtn} ${styles.bellBtn}`}
          onClick={() => setNotifOpen((v) => !v)}
          title="通知中心"
          aria-label="通知中心"
          aria-expanded={notifOpen}
        >
          <Bell size={16} />
          {unread > 0 && <span className={styles.badge}>{unread > 9 ? '9+' : unread}</span>}
        </button>
        <button
          type="button"
          className={styles.iconBtn}
          onClick={() => setHelpOpen((v) => !v)}
          title="帮助（当前页说明与快捷键）"
          aria-label="帮助"
          aria-expanded={helpOpen}
        >
          <CircleHelp size={16} />
        </button>
        <div className={styles.winControls}>
          <button
            type="button"
            className={styles.winBtn}
            onClick={() => void onWindowAction('minimize')}
            title="最小化"
            aria-label="最小化"
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className={styles.winBtn}
            onClick={() => void onWindowAction('maximize')}
            title={maximized ? '向下还原' : '最大化'}
            aria-label={maximized ? '向下还原' : '最大化'}
          >
            {maximized ? <Copy size={13} /> : <Square size={12} />}
          </button>
          <button
            type="button"
            className={`${styles.winBtn} ${styles.winBtnClose}`}
            onClick={() => void onWindowAction('close')}
            title="关闭"
            aria-label="关闭"
          >
            <X size={15} />
          </button>
        </div>
      </header>

      <div className={styles.body}>
        <aside className={`${styles.sidebar} ${collapsed ? styles.sidebarCollapsed : ''}`}>
          <nav
            className={styles.nav}
            onPointerMove={onNavPointerMove}
            onPointerLeave={resetDock}
          >
            {indicator && (
              <span
                className={styles.navIndicator}
                style={{ transform: `translateY(${indicator.top}px)`, height: indicator.height }}
                aria-hidden
              />
            )}
            {navRows.map((row) => {
              if (row.kind === 'item') {
                return (
                  <div
                    key={row.key}
                    ref={(el) => {
                      if (el) itemRefs.current.set(row.key, el);
                      else itemRefs.current.delete(row.key);
                    }}
                    className={`${styles.navItem} ${
                      row.entry.id === active || NAV_PARENT[active] === row.entry.id
                        ? styles.navItemActive
                        : ''
                    }`}
                    role="button"
                    tabIndex={0}
                    aria-current={row.entry.id === active ? 'page' : undefined}
                    onClick={() => {
                      setIconWiggle((w) => ({ id: row.entry.id, n: w.n + 1 }));
                      switchPage(row.entry.id);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setIconWiggle((w) => ({ id: row.entry.id, n: w.n + 1 }));
                        switchPage(row.entry.id);
                      }
                    }}
                    title={collapsed ? (NAV_LABELS[row.entry.id] ?? row.entry.name) : undefined}
                  >
                    <NavGlyph id={row.entry.id} icon={row.entry.icon} wiggle={iconWiggle} />
                    <span className={styles.navLabel}>
                      {NAV_LABELS[row.entry.id] ?? row.entry.name}
                    </span>
                  </div>
                );
              }

              const isOpen = flyout?.groupId === row.key;
              return (
                <div
                  key={row.key}
                  ref={(el) => {
                    if (el) {
                      itemRefs.current.set(row.key, el);
                      groupRefs.current.set(row.key, el);
                    } else {
                      itemRefs.current.delete(row.key);
                      groupRefs.current.delete(row.key);
                    }
                  }}
                  className={`${styles.navItem} ${activeGroup === row.key ? styles.navItemActive : ''} ${
                    isOpen ? styles.navItemOpen : ''
                  }`}
                  role="button"
                  tabIndex={0}
                  aria-haspopup="menu"
                  aria-expanded={isOpen}
                  title={collapsed ? row.def.name : undefined}
                  onPointerEnter={() => scheduleOpen(row.key)}
                  onPointerLeave={scheduleClose}
                  onClick={() => (isOpen ? setFlyout(null) : openGroupFlyout(row.key))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isOpen) setFlyout(null);
                      else openGroupFlyout(row.key);
                    } else if (e.key === 'ArrowRight') {
                      openGroupFlyout(row.key);
                    }
                  }}
                >
                  <NavGlyph id={row.key} icon={row.def.icon} wiggle={iconWiggle} />
                  <span className={styles.navLabel}>{row.def.name}</span>
                  <ChevronRight
                    size={13}
                    className={`${styles.navChevron} ${isOpen ? styles.navChevronOpen : ''}`}
                  />
                </div>
              );
            })}
            {navRows.length === 0 && (
              <div className={styles.navEmpty}>没有注册的模块</div>
            )}
          </nav>
        </aside>

        {flyout &&
          (() => {
            const row = navRows.find((r) => r.key === flyout.groupId);
            if (!row || row.kind !== 'group') return null;
            return (
              <div
                className={styles.flyout}
                style={{ top: flyout.top, left: flyout.left }}
                role="menu"
                aria-label={row.def.name}
                onPointerEnter={clearFlyoutTimers}
                onPointerLeave={scheduleClose}
              >
                {row.children.map((c) => (
                  <div
                    key={c.id}
                    role="menuitem"
                    tabIndex={0}
                    className={`${styles.flyoutItem} ${c.id === active ? styles.flyoutItemActive : ''}`}
                    onClick={() => {
                      setIconWiggle((w) => ({ id: row.def.id, n: w.n + 1 }));
                      switchPage(c.id);
                      setFlyout(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setIconWiggle((w) => ({ id: row.def.id, n: w.n + 1 }));
                        switchPage(c.id);
                        setFlyout(null);
                      }
                    }}
                  >
                    <NavIcon name={c.icon} />
                    <span className={styles.flyoutLabel}>{c.name}</span>
                  </div>
                ))}
              </div>
            );
          })()}

        <div className={styles.contentWrap}>
          <main className={`${styles.content} ${fading ? styles.fading : ''}`} ref={contentRef}>
            {ActiveComponent ? (
              // P2：懒加载模块的加载态（甘特首页为静态导入，不经此 fallback）
              // 精修 D3：纯文字改为骨架屏，加载前后布局不跳动
              <Suspense fallback={<PageSkeleton />}>
                <ActiveComponent />
              </Suspense>
            ) : (
              <div className={styles.contentEmpty}>
                没有注册的模块。请按契约创建 src/modules/模块名/index.tsx。
              </div>
            )}
          </main>
        </div>
      </div>

      <footer className={styles.statusbar}>
        <span title="今日任务数">今日任务：{todayCount}</span>
        <span
          title="未来 3 天到期（含今天）"
          className={upcoming.length > 0 ? styles.tone_warn : styles.tone_default}
        >
          即将到期：{live ? upcoming.length : '—'}
        </span>
        <span className={aiReady ? styles.tone_ok : styles.tone_default}>
          AI：{aiReady ? '已配置' : '未配置'}
        </span>
        <span title="最近一次手动备份">
          备份：{lastBackup ? lastBackup.slice(0, 16).replace('T', ' ') : '未备份'}
        </span>
        {statusItems.map((s) => (
          <span key={s.id} title={s.title} className={styles[`tone_${s.tone ?? 'default'}`]}>
            {s.text}
          </span>
        ))}
      </footer>

      <SuggestionCard visible={active === 'gantt'} onSuggestion={setAiSuggestion} />

      {active === 'stats' && (
        <button
          type="button"
          className={styles.pageAiBtn}
          onClick={() => {
            setAiRequest((prev) => ({
              seq: prev.seq + 1,
              prompt: '请根据以下统计摘要生成一段本周复盘与下周建议。',
              context:
                `未完成任务 ${allTasks.length} 个；今天到期 ${todayTasks.length} 个；` +
                `未来 3 天到期 ${upcoming.length} 个。`,
              autoSend: true,
            }));
            setAiOpen(true);
          }}
          title="就地为统计页生成周报（F5.3）"
        >
          <Sparkles size={14} /> AI 周报
        </button>
      )}

      <CommandPalette
        open={palette !== null}
        mode={palette ?? 'command'}
        onClose={() => setPalette(null)}
        commands={commands}
        onOpenTask={openTaskFromShell}
      />

      <NotificationCenter
        open={notifOpen}
        items={notifications}
        onClose={() => setNotifOpen(false)}
        onOpenTask={openTaskFromShell}
      />

      <AiDrawer open={aiOpen} onClose={() => setAiOpen(false)} request={aiRequest} />

      {helpOpen && (
        <HelpPanel
          pageId={active}
          pageName={navEntries.find((e) => e.id === active)?.name ?? '帮助'}
          onClose={() => setHelpOpen(false)}
        />
      )}
    </div>
  );
}
