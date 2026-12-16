// 我的模块（F4.1 v1.0：固定模块位 + 3 个内置模块 + 配置持久化）
// 今日待办 / 课表 / 摄入管道；布局与开关存 settings，重启恢复。
// 插件宿主只作为页底折叠的「插件实验区」，不占主位（v1.0 不开放外部插件）。

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, CalendarDays, CheckSquare, Inbox, Settings2 } from 'lucide-react';
import type { Task } from '@contracts/types';
import PluginHostPage from '../plugin-host/PluginHostPage';
import { repoPort } from '../repo-port';
import { getSetting, setSetting, toast } from '../shell-api';
import { computeUrgencies } from '../schedule-service';
import {
  sortByUrgency,
  URGENCY_LEVEL_LABEL,
  type UrgencyBatchResult,
  type UrgencyLevel,
} from '../../lib/schedule/urgency';
import { loadState, activeSemester, coursesOf, saveState, newId } from '../../modules/semester/semester-store';
import type { SemesterState } from '../../modules/semester/semester-store';
import { loadLiveState, liveCourseNames, persistCourse } from '../../modules/semester/live-semester-store';
import { analyze, commit } from '../../modules/ingest/pipeline';
import { candidateIssue } from '../../modules/ingest/ConfirmPanel';
import { parseFailureText } from '../../modules/ingest/IngestPage';
import { notifyTaskChanged } from '../../lib/db/events';
import { taskStore } from '../../modules/ingest/live-task-store';
import { isPastCourseTask } from '../../modules/semester/course-task';
import type { IngestCandidate } from '../../modules/ingest/rules';
import styles from './MyModulesPage.module.css';

const CONFIG_KEY = 'modules.page.v1';
const WIDGET_IDS = ['today', 'timetable', 'ingest'] as const;
type WidgetId = (typeof WIDGET_IDS)[number];

interface PageConfig {
  order: WidgetId[];
  hidden: WidgetId[];
}

const DEFAULT_CONFIG: PageConfig = { order: [...WIDGET_IDS], hidden: [] };

function localDate(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + days);
  return localDate(d);
}

function normalizeConfig(raw: string | null): PageConfig {
  if (!raw) return DEFAULT_CONFIG;
  try {
    const parsed = JSON.parse(raw) as Partial<PageConfig>;
    const order = (parsed.order ?? []).filter((id): id is WidgetId =>
      (WIDGET_IDS as readonly string[]).includes(id),
    );
    for (const id of WIDGET_IDS) if (!order.includes(id)) order.push(id);
    const hidden = (parsed.hidden ?? []).filter((id): id is WidgetId =>
      (WIDGET_IDS as readonly string[]).includes(id),
    );
    return { order, hidden };
  } catch {
    return DEFAULT_CONFIG;
  }
}

/* ---------------- 今日待办 ---------------- */

const URGENCY_COLOR: Record<UrgencyLevel, string> = {
  red: 'var(--app-urgency-red)',
  orange: 'var(--app-urgency-orange)',
  yellow: 'var(--app-urgency-yellow)',
  green: 'var(--app-urgency-green)',
  pending: 'var(--app-text-muted)',
};

function TodayWidget({ version }: { version: number }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [urgencies, setUrgencies] = useState<Map<string, UrgencyBatchResult>>(new Map());
  const [loading, setLoading] = useState(true);
  const [newTitle, setNewTitle] = useState('');
  const [adding, setAdding] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const all = await repoPort.getTasks();
      // 已经上完的课程时间块不进今日待办，避免历史课表一直挂在逾期里
      const active = all.filter(
        (t) => t.status !== 'done' && !t.settled && !isPastCourseTask(t),
      );
      setTasks(active);
      // F19：今日待办与详情抽屉共用同一紧迫度内核，按 U 排序并显示分级
      try {
        setUrgencies(await computeUrgencies(active));
      } catch {
        setUrgencies(new Map());
      }
    } catch {
      setTasks([]);
      setUrgencies(new Map());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, version]);

  const { overdue, today, week } = useMemo(() => {
    const base = localDate();
    const end = addDays(base, 6);
    const groups: { overdue: Task[]; today: Task[]; week: Task[] } = {
      overdue: [],
      today: [],
      week: [],
    };
    for (const t of tasks) {
      const due = t.dueDate ?? t.startDate ?? t.endDate;
      if (!due) continue;
      if (due < base) groups.overdue.push(t);
      else if (due === base) groups.today.push(t);
      else if (due <= end) groups.week.push(t);
    }
    // F19.1：同组内按紧迫度红→橙→黄→绿→待估排序（同级 U 降序、截止升序）
    return {
      overdue: sortByUrgency(groups.overdue, urgencies),
      today: sortByUrgency(groups.today, urgencies),
      week: sortByUrgency(groups.week, urgencies),
    };
  }, [tasks, urgencies]);

  const complete = async (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    try {
      const result = await repoPort.updateTask(id, { status: 'done', progress: 100 });
      if (!result) {
        toast('勾选未写入（数据层不可用）', 'warn');
        void refresh(); // P1：写入失败时还原被乐观移除的行
      } else notifyTaskChanged(id);
    } catch (e) {
      toast(`勾选失败：${String(e)}`, 'error');
      void refresh();
    }
  };

  // 空态就地新建（T-28）：默认截止型 · 截止今天，一行回车即建
  const addToday = async () => {
    const title = newTitle.trim();
    if (!title || adding) return;
    setAdding(true);
    try {
      const today = localDate();
      const created = await repoPort.createTask({
        title,
        form: 'deadline',
        typeId: '',
        dueDate: today,
        startDate: today,
        weight: 1,
        skillTags: [],
        crossSemester: false,
        priority: 'medium',
        subtasks: [],
        tags: [],
      });
      setNewTitle('');
      notifyTaskChanged(created.id);
      toast(`已添加「${title}」（截止今天）`, 'ok');
      void refresh();
    } catch (e) {
      toast(`添加失败：${String(e)}`, 'error');
    } finally {
      setAdding(false);
    }
  };

  const row = (t: Task) => {
    const u = urgencies.get(t.id);
    const label = u ? URGENCY_LEVEL_LABEL[u.level] : '';
    return (
      <li key={t.id} className={styles.todoRow}>
        <input type="checkbox" onChange={() => void complete(t.id)} aria-label={`完成 ${t.title}`} />
        {u && (
          <span
            className={styles.urgencyBadge}
            style={{ color: URGENCY_COLOR[u.level], borderColor: URGENCY_COLOR[u.level] }}
            title={
              u.level === 'pending'
                ? '紧迫度待估（计划时长未填且无同类型中位数）'
                : `紧迫度 ${label}：U=${u.U?.toFixed(2)}，可用 ${u.availableHours.toFixed(1)}h`
            }
          >
            {label}
          </span>
        )}
        <span className={styles.todoTitle}>{t.title}</span>
        <span className={styles.todoDue}>{t.dueDate ?? t.startDate}</span>
      </li>
    );
  };

  return (
    <div className={styles.widgetBody}>
      {loading && <p className={styles.muted}>读取中…</p>}
      {!loading && overdue.length + today.length + week.length === 0 && (
        <div className={styles.emptyAdd}>
          <p className={styles.muted}>今天与本周没有待办，可以就地添一条：</p>
          <div className={styles.emptyAddRow}>
            <input
              className={styles.emptyAddInput}
              value={newTitle}
              placeholder="例如：明天要交的实验报告"
              aria-label="新建待办标题"
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void addToday();
              }}
            />
            <button
              type="button"
              className="ui-btn-primary"
              disabled={adding || newTitle.trim() === ''}
              onClick={() => void addToday()}
            >
              添加
            </button>
          </div>
          <p className={styles.muted}>默认：截止型 · 截止今天 · 优先级中，建好后可在任务页改全字段</p>
        </div>
      )}
      {overdue.length > 0 && (
        <div className={styles.group}>
          <div className={styles.groupTitle}>已逾期 · {overdue.length}</div>
          <ul className={styles.todoList}>{overdue.slice(0, 5).map(row)}</ul>
        </div>
      )}
      {today.length > 0 && (
        <div className={styles.group}>
          <div className={styles.groupTitle}>今天 · {today.length}</div>
          <ul className={styles.todoList}>{today.map(row)}</ul>
        </div>
      )}
      {week.length > 0 && (
        <div className={styles.group}>
          <div className={styles.groupTitle}>本周 · {week.length}</div>
          <ul className={styles.todoList}>{week.slice(0, 8).map(row)}</ul>
        </div>
      )}
    </div>
  );
}

/* ---------------- 课表 ---------------- */

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

interface TimetableSnapshot {
  courses: ReturnType<typeof coursesOf>;
  maxSection: number;
  semester: ReturnType<typeof activeSemester>;
}

function snapshotFrom(state: SemesterState): TimetableSnapshot {
  const courses = coursesOf(state);
  const maxSection = courses.reduce((m, c) => Math.max(m, c.endSection), 0);
  return { courses, maxSection, semester: activeSemester(state) };
}

function readTimetableSnapshot(): TimetableSnapshot | null {
  try {
    return snapshotFrom(loadState());
  } catch {
    return null;
  }
}

function TimetableWidget() {
  const [snapshot, setSnapshot] = useState<TimetableSnapshot | null>(() => readTimetableSnapshot());
  // 空态就地添加（T-29）：最小学期课程表单（名称 + 星期 + 起止节次）
  const [draft, setDraft] = useState({ name: '', weekday: 1, startSection: 1, endSection: 2 });
  const [addError, setAddError] = useState('');

  // 双源统一：Tauri 下改读 SQLite（含一次性迁移），浏览器预览保持 localStorage
  useEffect(() => {
    void loadLiveState().then((snap) => setSnapshot(snapshotFrom(snap.state)));
  }, []);

  const addCourse = () => {
    const name = draft.name.trim();
    if (!name) {
      setAddError('先填课程名');
      return;
    }
    void (async () => {
      try {
        // semesterId 以当前快照（live 数据）为准；快照未就绪时回退 localStorage
        const semesterId = snapshot?.semester.id ?? activeSemester(loadState()).id;
        const lo = Math.min(draft.startSection, draft.endSection);
        const hi = Math.max(draft.startSection, draft.endSection);
        const course = {
          id: newId('course'),
          semesterId,
          name,
          weekday: draft.weekday,
          startSection: lo,
          endSection: hi,
          oddEven: 'all' as const,
          color: '#4b5563',
          credits: 2,
          courseStatus: 'taking' as const,
        };
        const ok = await persistCourse(course);
        if (!ok) {
          const state = loadState();
          saveState({ ...state, courses: [...state.courses, course] });
        }
        const snap = await loadLiveState();
        setSnapshot(snapshotFrom(snap.state));
        setDraft({ name: '', weekday: draft.weekday, startSection: 1, endSection: 2 });
        setAddError('');
        toast(`已添加「${name}」，可在「学期与课表」补全教师/地点`, 'ok');
      } catch (e) {
        setAddError(`保存失败：${String(e)}`);
      }
    })();
  };

  if (!snapshot || snapshot.courses.length === 0) {
    return (
      <div className={styles.emptyAdd}>
        <p className={styles.muted}>还没有课程，就地添一门：</p>
        <div className={styles.emptyAddRow}>
          <input
            className={styles.emptyAddInput}
            value={draft.name}
            placeholder="课程名，例如：高等数学"
            aria-label="课程名"
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') addCourse();
            }}
          />
          <select
            className={styles.emptyAddSelect}
            value={draft.weekday}
            aria-label="星期"
            onChange={(e) => setDraft((d) => ({ ...d, weekday: Number(e.target.value) }))}
          >
            {WEEKDAYS.map((w, i) => (
              <option key={w} value={i + 1}>
                周{w}
              </option>
            ))}
          </select>
          <select
            className={styles.emptyAddSelect}
            value={draft.startSection}
            aria-label="开始节次"
            onChange={(e) => setDraft((d) => ({ ...d, startSection: Number(e.target.value) }))}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                第{i + 1}节
              </option>
            ))}
          </select>
          <select
            className={styles.emptyAddSelect}
            value={draft.endSection}
            aria-label="结束节次"
            onChange={(e) => setDraft((d) => ({ ...d, endSection: Number(e.target.value) }))}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                到{i + 1}节
              </option>
            ))}
          </select>
          <button type="button" className="ui-btn-primary" onClick={addCourse}>
            添加
          </button>
        </div>
        {addError ? (
          <p className={styles.issue}>{addError}</p>
        ) : (
          <p className={styles.muted}>默认：每周 · 2 学分，更多字段去「学期与课表」补</p>
        )}
      </div>
    );
  }

  const rows = Math.min(Math.max(snapshot.maxSection, 1), 12);

  return (
    <div className={styles.timetableWrap}>
      <div
        className={styles.timetable}
        style={{ gridTemplateRows: `18px repeat(${rows}, 30px)` }}
      >
        <span className={styles.timetableCorner} />
        {WEEKDAYS.map((label) => (
          <span key={label} className={styles.timetableHead}>
            {label}
          </span>
        ))}
        {Array.from({ length: rows }, (_, i) => (
          <span key={`s-${i}`} className={styles.timetableSection} style={{ gridRow: i + 2 }}>
            {i + 1}
          </span>
        ))}
        {snapshot.courses.map((c) => {
          const lo = Math.min(c.startSection, c.endSection);
          const hi = Math.max(c.startSection, c.endSection);
          return (
            <span
              key={c.id}
              className={styles.timetableBlock}
              style={{
                gridRow: `${lo + 1} / span ${Math.min(hi, rows) - lo + 1}`,
                gridColumn: c.weekday + 1,
                borderLeftColor: c.color,
                background: `${c.color}14`,
              }}
              title={[c.name, c.teacher ? `教师：${c.teacher}` : '', c.location ? `地点：${c.location}` : '']
                .filter(Boolean)
                .join('\n')}
            >
              <b>{c.name}</b>
              {c.oddEven !== 'all' && (
                <i>{c.oddEven === 'odd' ? '单' : '双'}</i>
              )}
            </span>
          );
        })}
      </div>
      <p className={styles.muted}>
        {snapshot.semester.name} · 共 {snapshot.courses.length} 门课
      </p>
    </div>
  );
}

/* ---------------- 摄入管道 ---------------- */

function IngestWidget({ onChanged }: { onChanged: () => void }) {
  const [raw, setRaw] = useState('');
  const [candidates, setCandidates] = useState<IngestCandidate[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const run = async () => {
    if (!raw.trim()) {
      setNotice('先粘一段通知或作业要求');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      let courses: string[] = [];
      try {
        courses = (await liveCourseNames()) ?? [];
      } catch {
        /* 课表不可读时按无课程处理 */
      }
      const result = await analyze(raw, taskStore, { importDate: localDate(), courses });
      setCandidates(result.candidates);
      setNotice(
        result.candidates.length === 0
          ? '没抽出任务，试着一行写一件事'
          : `抽出 ${result.candidates.length} 条，勾选后入库`,
      );
    } catch (e) {
      setNotice(parseFailureText(e));
    } finally {
      setBusy(false);
    }
  };

  const write = async () => {
    setBusy(true);
    try {
      const result = await commit(candidates, taskStore, { source: 'text' });
      setNotice(`已写入 ${result.created.length} 条`);
      setCandidates([]);
      setRaw('');
      onChanged();
    } catch (e) {
      setNotice(`入库失败：${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const chosen = candidates.filter((c) => c.selected).length;
  // 与摄入页 ConfirmPanel 同一套校验：缺截止时间的候选不能进库，
  // 否则会撞 validateTaskInput 的 ValidationError 且整批失败
  const invalidChosen = candidates.filter(
    (c) => c.selected && candidateIssue(c) !== null,
  ).length;

  return (
    <div className={styles.widgetBody}>
      <textarea
        className={styles.ingestInput}
        rows={3}
        value={raw}
        placeholder="粘贴群通知 / 作业要求，一行一条最准"
        onChange={(e) => setRaw(e.target.value)}
      />
      <div className={styles.ingestRow}>
        <button type="button" className="ui-btn-primary" disabled={busy} onClick={() => void run()}>
          {busy ? '解析中…' : '解析'}
        </button>
        {candidates.length > 0 && (
          <button
            type="button"
            className="ui-btn-primary"
            disabled={busy || chosen === 0 || invalidChosen > 0}
            onClick={() => void write()}
          >
            入库 {chosen} 条
          </button>
        )}
        {invalidChosen > 0 && (
          <span className={styles.muted}>有 {invalidChosen} 条缺截止时间，先在下方补日期</span>
        )}
        {notice && <span className={styles.muted}>{notice}</span>}
      </div>
      {candidates.length > 0 && (
        <ul className={styles.todoList}>
          {candidates.map((c) => (
            <li key={c.id} className={styles.todoRow}>
              <input
                type="checkbox"
                checked={c.selected}
                onChange={() =>
                  setCandidates((prev) =>
                    prev.map((x) => (x.id === c.id ? { ...x, selected: !x.selected } : x)),
                  )
                }
              />
              <span className={styles.todoTitle}>
                <input
                  className={styles.titleInput}
                  value={c.title}
                  aria-label="候选标题"
                  placeholder="补一个标题"
                  onChange={(e) =>
                    setCandidates((prev) =>
                      prev.map((x) => (x.id === c.id ? { ...x, title: e.target.value } : x)),
                    )
                  }
                />
                {c.duplicateOf && <em className={styles.dup}>疑似重复</em>}
                {c.selected && candidateIssue(c) && (
                  <em className={styles.issue}>{candidateIssue(c)}</em>
                )}
              </span>
              <input
                type="date"
                className={styles.dueInput}
                value={c.dueDate ?? ''}
                aria-label={`截止日期：${c.title}`}
                onChange={(e) =>
                  setCandidates((prev) =>
                    prev.map((x) =>
                      x.id === c.id ? { ...x, dueDate: e.target.value || undefined } : x,
                    ),
                  )
                }
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- 页面 ---------------- */

const WIDGET_META: Record<
  WidgetId,
  { name: string; hint: string; icon: typeof CheckSquare }
> = {
  today: { name: '今日待办', hint: '今日与本周任务，勾选完成同步到甘特', icon: CheckSquare },
  timetable: { name: '课表', hint: '本周课程安排', icon: CalendarDays },
  ingest: { name: '摄入管道', hint: '粘贴 → 抽取 → 确认 → 入库', icon: Inbox },
};

export default function MyModulesPage() {
  const [config, setConfig] = useState<PageConfig>(DEFAULT_CONFIG);
  const [editing, setEditing] = useState(false);
  const [version, setVersion] = useState(0);
  // F4.3 右键模块菜单：配置 / 隐藏 / 上移 / 下移（v1.0 固定槽位，不做跨页移动）
  const [menu, setMenu] = useState<{ id: WidgetId; x: number; y: number } | null>(null);

  useEffect(() => {
    void getSetting(CONFIG_KEY).then((raw) => setConfig(normalizeConfig(raw)));
  }, []);

  const persist = (next: PageConfig) => {
    setConfig(next);
    void setSetting(CONFIG_KEY, JSON.stringify(next));
  };

  const toggleHidden = (id: WidgetId) => {
    const hidden = config.hidden.includes(id)
      ? config.hidden.filter((x) => x !== id)
      : [...config.hidden, id];
    persist({ ...config, hidden });
  };

  const move = (id: WidgetId, dir: -1 | 1) => {
    const order = [...config.order];
    const idx = order.indexOf(id);
    const next = idx + dir;
    if (idx < 0 || next < 0 || next >= order.length) return;
    [order[idx], order[next]] = [order[next], order[idx]];
    persist({ ...config, order });
  };

  const shown = config.order.filter((id) => !config.hidden.includes(id));

  const render = (id: WidgetId) => {
    if (id === 'today') return <TodayWidget version={version} />;
    if (id === 'timetable') return <TimetableWidget />;
    return <IngestWidget onChanged={() => setVersion((v) => v + 1)} />;
  };

  return (
    <div className={styles.page}>
      <header className="ui-page-head">
        <div className={styles.titleRow}>
          <div>
            <h1 className="ui-page-title">我的模块</h1>
            <p className="ui-page-sub">
              v1.0 固定模块位：今日待办 / 课表 / 摄入管道。布局与开关自动保存，重启恢复。
            </p>
          </div>
          <button
            type="button"
            className="ui-btn-ghost"
            onClick={() => setEditing((v) => !v)}
          >
            <Settings2 size={14} /> {editing ? '完成配置' : '配置模块'}
          </button>
        </div>
      </header>

      {editing && (
        <section className={styles.configBar}>
          {config.order.map((id) => (
            <div key={id} className={styles.configRow}>
              <label>
                <input
                  type="checkbox"
                  checked={!config.hidden.includes(id)}
                  onChange={() => toggleHidden(id)}
                />
                {WIDGET_META[id].name}
              </label>
              <span className={styles.muted}>{WIDGET_META[id].hint}</span>
              <button type="button" className={styles.iconBtn} title="上移" onClick={() => move(id, -1)}>
                <ArrowUp size={13} />
              </button>
              <button type="button" className={styles.iconBtn} title="下移" onClick={() => move(id, 1)}>
                <ArrowDown size={13} />
              </button>
            </div>
          ))}
          <p className={styles.muted}>拖拽布局与多页面画布属 v1.1，不在首版范围。</p>
        </section>
      )}

      <div className={styles.grid}>
        {shown.map((id) => {
          const Icon = WIDGET_META[id].icon;
          return (
            <section
              key={id}
              className={styles.widget}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ id, x: e.clientX, y: e.clientY });
              }}
            >
              <header className={styles.widgetHead}>
                <span className={styles.widgetTitle}>
                  <Icon size={13} /> {WIDGET_META[id].name}
                </span>
              </header>
              {render(id)}
            </section>
          );
        })}
        {shown.length === 0 && (
          <p className={styles.muted}>所有模块都被隐藏了，点「配置模块」重新打开。</p>
        )}
      </div>

      <details className={styles.pluginArea}>
        <summary>插件实验区（v1.0 未开放外部插件）</summary>
        <PluginHostPage />
      </details>

      {menu && (
        <>
          <div
            className={styles.menuBackdrop}
            onClick={() => setMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(null);
            }}
          />
          <div className={styles.contextMenu} style={{ left: menu.x, top: menu.y }} role="menu">
            <button
              type="button"
              onClick={() => {
                setEditing(true);
                setMenu(null);
              }}
            >
              配置模块
            </button>
            <button
              type="button"
              onClick={() => {
                move(menu.id, -1);
                setMenu(null);
              }}
            >
              上移
            </button>
            <button
              type="button"
              onClick={() => {
                move(menu.id, 1);
                setMenu(null);
              }}
            >
              下移
            </button>
            <button
              type="button"
              className={styles.dangerItem}
              onClick={() => {
                toggleHidden(menu.id);
                setMenu(null);
              }}
            >
              隐藏此模块
            </button>
          </div>
        </>
      )}
    </div>
  );
}
