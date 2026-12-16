// 任务详情抽屉（A3 / hhy）
//
// 对应任务书 A3 第 5 条：右侧详情抽屉，字段内联编辑 + 快捷操作；
// 第 3 条：子任务勾选后主任务进度自动更新；
// 第 4 条：依赖添加/移除 + 环检测提示。
// 键盘（A3-5）：Esc 关闭、Tab/Shift+Tab 在抽屉内循环（焦点陷阱）、
//              ↑/↓ 在字段间移动、Ctrl+Enter 保存并关闭（纯逻辑见 focus.ts）。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Circle, Copy, Plus, Sparkles, Trash2, X } from 'lucide-react';
import {
  getTaskUrgency,
  listTaskUrgencySnapshots,
  loadScheduleSnapshot,
  openAiDrawer,
} from '@/app/shell-api';
import type { UrgencySnapshot } from '../../lib/db/repositories/urgency-repo';
import { explainUrgency, URGENCY_LEVEL_LABEL } from '../../lib/schedule/urgency';
import type { UrgencyBatchResult, UrgencyLevel } from '../../lib/schedule/urgency';
import { formatMinutes, DEFAULT_WORK_WINDOW } from '../../lib/schedule/free-time';
import type { ClockInterval } from '../../lib/schedule/free-time';

import type { Task, TaskPatch, TaskType, Subtask, Priority } from '../../../../contracts/types.ts';
import { getRepos } from '../../lib/db/index.ts';
import { notifyTaskChanged } from '../../lib/db/events.ts';
import { trackUsage } from '../../app/usage-tracker.ts';
import { DependencyCycleError } from '../../lib/db/graph.ts';
import { newId } from '../../lib/db/ids.ts';
import {
  collectFocusables,
  indexOfActive,
  isFieldNavKey,
  isSaveShortcut,
  moveFocusWithin,
  tabTarget,
} from './focus.ts';
import { DEFAULT_TASK_TITLE } from '../gantt/actions.ts';

export interface TaskDetailDrawerProps {
  taskId: string;
  onClose: () => void;
}

const PRIORITY_LABEL: Record<Priority, string> = { high: '高', medium: '中', low: '低' };
const STATUS_LABEL: Record<Task['status'], string> = {
  'not-started': '未开始',
  'in-progress': '进行中',
  done: '已完成',
};

export default function TaskDetailDrawer(props: TaskDetailDrawerProps): JSX.Element | null {
  const { taskId, onClose } = props;
  const [task, setTask] = useState<Task | null>(null);
  const [deps, setDeps] = useState<Task[]>([]);
  const [dependents, setDependents] = useState<Task[]>([]);
  const [candidates, setCandidates] = useState<Task[]>([]);
  const [types, setTypes] = useState<TaskType[]>([]);
  const [subInput, setSubInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 删除用「两步内联确认」替代 window.confirm：先点「删除」出确认/取消，再点才真正写库，
  // 杜绝原生弹窗时序不可控导致「先删后弹、取消无效」
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const rootRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  // 默认标题（「新任务」）首次打开时自动聚焦全选，直接打字即可改名；每个任务只聚焦一次
  const didFocusTitle = useRef(false);
  useEffect(() => {
    didFocusTitle.current = false;
  }, [taskId]);

  // P1：加载竞态防护——快速切换 taskId 时，旧请求的迟到响应不得覆盖新任务数据
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const stale = (): boolean => seq !== loadSeq.current;
    try {
      const repos = await getRepos();
      const t = await repos.tasks.get(taskId);
      if (stale()) return;
      if (!t) {
        setError('任务不存在或已删除');
        setTask(null);
        return;
      }
      const [d, dd, all, tt] = await Promise.all([
        repos.tasks.dependencies(taskId),
        repos.tasks.dependents(taskId),
        repos.tasks.list(),
        repos.taskTypes.list(),
      ]);
      if (stale()) return;
      setTask(t);
      setDeps(d);
      setDependents(dd);
      setCandidates(all.filter((x) => x.id !== taskId));
      setTypes(tt);
      setError(null);
    } catch (err) {
      if (stale()) return;
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [taskId]);

  useEffect(() => {
    void load();
  }, [load]);

  // 标题是默认值时自动聚焦全选，降低「不知道标题可改」的认知成本
  useEffect(() => {
    if (didFocusTitle.current || !task) return;
    if (task.title.trim() === '' || task.title === DEFAULT_TASK_TITLE) {
      didFocusTitle.current = true;
      titleRef.current?.focus();
      titleRef.current?.select();
    }
  }, [task]);

  /* -------------------- F19 紧迫度 -------------------- */
  const [urgency, setUrgency] = useState<UrgencyBatchResult | null>(null);
  const [urgencyNote, setUrgencyNote] = useState<string | null>(null);
  const [showWhy, setShowWhy] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const [workWindow, setWorkWindow] = useState<ClockInterval>(DEFAULT_WORK_WINDOW);
  const [semesterEnd, setSemesterEnd] = useState<string | null>(null);
  const [snapshots, setSnapshots] = useState<UrgencySnapshot[]>([]);

  useEffect(() => {
    void loadScheduleSnapshot()
      .then((s) => {
        setDegraded(s.degraded);
        setWorkWindow(s.workWindow);
        setSemesterEnd(s.semester?.endDate ?? null);
      })
      .catch(() => setDegraded(true));
  }, []);

  useEffect(() => {
    if (!task) {
      setUrgency(null);
      return;
    }
    let cancelled = false;
    const blockedIds = new Set(deps.filter((d) => d.status !== 'done').map((d) => d.id));
    getTaskUrgency(task, { blockedIds })
      .then((result) => {
        if (cancelled) return;
        setUrgency(result);
        setUrgencyNote(result ? null : '未设置截止/结束日期，暂不计算紧迫度。');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setUrgency(null);
        setUrgencyNote(err instanceof Error ? err.message : String(err));
      });
    return () => {
      cancelled = true;
    };
    // 字段变化（优先级/截止/计划时长/类型/状态）或依赖变化时重算
  }, [
    task?.id,
    task?.priority,
    task?.dueDate,
    task?.endDate,
    task?.planMinutes,
    task?.typeId,
    task?.form,
    task?.status,
    deps,
  ]);

  // F19.2：截止在学期外时，空闲时段按学期结束日截断，需明确提示
  const dueForUrgency = task?.dueDate ?? task?.endDate ?? null;
  const clampedToSemester = Boolean(dueForUrgency && semesterEnd && dueForUrgency > semesterEnd);

  const patch = useCallback(
    async (p: TaskPatch): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const repos = await getRepos();
        const updated = await repos.tasks.update(taskId, p);
        if (p.status === 'done') trackUsage('task.complete');
        setTask(updated);
        notifyTaskChanged(taskId);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [taskId],
  );

  // 失焦即存的字段（标题/备注）保存成功后给 1.5s「已保存 ✓」反馈（T-17：否则用户不知道存没存上）
  const [savedHint, setSavedHint] = useState(false);
  const savedTimer = useRef<number | null>(null);
  const showSaved = useCallback((): void => {
    setSavedHint(true);
    if (savedTimer.current) window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSavedHint(false), 1500);
  }, []);
  useEffect(
    () => () => {
      if (savedTimer.current) window.clearTimeout(savedTimer.current);
    },
    [],
  );

  /* -------------------- 键盘可达性（A3-5） -------------------- */

  /** Ctrl+Enter：把标题/备注这类「失焦才保存」的字段先提交，再关闭 */
  const saveAndClose = useCallback(async (): Promise<void> => {
    if (task) await patch({ title: task.title, notes: task.notes ?? undefined });
    onClose();
  }, [task, patch, onClose]);

  // 打开后把焦点放进抽屉（第一个可交互元素）
  useEffect(() => {
    if (!task) return;
    const first = collectFocusables(rootRef.current)[0];
    first?.focus();
  }, [task?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const root = rootRef.current;
      // Esc 全局生效（焦点可能落在抽屉外）
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (!root) return;
      if (isSaveShortcut(e)) {
        e.preventDefault();
        void saveAndClose();
        return;
      }
      const inside = root.contains(document.activeElement);
      if (!inside) return;

      const delta = isFieldNavKey(e);
      if (delta !== 0) {
        // 文本域里的上下键仍用于移动光标/滚动
        if (e.target instanceof HTMLTextAreaElement) return;
        if (moveFocusWithin(root, delta)) e.preventDefault();
        return;
      }

      if (e.key === 'Tab') {
        const focusables = collectFocusables(root);
        if (focusables.length === 0) return;
        const { next, wraps } = tabTarget(indexOfActive(focusables, document.activeElement), focusables.length, e.shiftKey);
        if (wraps) {
          e.preventDefault();
          focusables[Math.max(0, next)]?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saveAndClose]);

  const saveSubtasks = useCallback(
    async (subtasks: Subtask[]): Promise<void> => {
      setBusy(true);
      try {
        const repos = await getRepos();
        const updated = await repos.tasks.setSubtasks(taskId, subtasks);
        setTask(updated);
        notifyTaskChanged(taskId);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [taskId],
  );

  const addSubtask = async (): Promise<void> => {
    const title = subInput.trim();
    if (!title || !task) return;
    const next: Subtask[] = [...task.subtasks, { id: newId(), title, done: false }];
    setSubInput('');
    await saveSubtasks(next);
  };

  const addDependency = async (dependsOnId: string): Promise<void> => {
    if (!dependsOnId) return;
    setBusy(true);
    setError(null);
    try {
      const repos = await getRepos();
      await repos.tasks.addDependency(taskId, dependsOnId);
      await load();
      notifyTaskChanged(taskId);
    } catch (err) {
      if (err instanceof DependencyCycleError) {
        setError(`不能这样设置依赖：会形成环（${err.cycle.join(' → ')}）。请先移除相关依赖。`);
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const removeDependency = async (dependsOnId: string): Promise<void> => {
    setBusy(true);
    try {
      const repos = await getRepos();
      await repos.tasks.removeDependency(taskId, dependsOnId);
      await load();
      notifyTaskChanged(taskId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const removeTask = async (): Promise<void> => {
    // 内联两步确认已在此函数之外完成，这里直接执行
    setBusy(true);
    try {
      const repos = await getRepos();
      await repos.tasks.softDelete(taskId);
      setConfirmingDelete(false);
      notifyTaskChanged(taskId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async (): Promise<void> => {
    setBusy(true);
    try {
      const repos = await getRepos();
      await repos.tasks.duplicate(taskId);
      notifyTaskChanged();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const availableDeps = useMemo(
    () => candidates.filter((c) => !deps.some((d) => d.id === c.id)),
    [candidates, deps],
  );

  if (!task) {
    return (
      <aside ref={rootRef} style={drawerStyle}>
        <div style={{ padding: 16, fontSize: 13, color: error ? 'var(--app-danger)' : 'var(--app-text-muted)' }}>
          {error ?? '加载中…'}
        </div>
      </aside>
    );
  }

  return (
    <aside ref={rootRef} style={drawerStyle} aria-label="任务详情">
      <header style={headerStyle}>
        <input
          ref={titleRef}
          value={task.title}
          onChange={(e) => setTask({ ...task, title: e.target.value })}
          onBlur={() =>
            void patch({ title: task.title }).then((ok) => {
              if (ok) showSaved();
            })
          }
          placeholder="任务名称"
          title="点击编辑标题，失焦自动保存"
          style={{
            ...inputStyle,
            fontSize: 15,
            fontWeight: 600,
            border: 'none',
            borderBottom: '1px solid var(--app-border)',
            borderRadius: 0,
            background: 'transparent',
            flex: 1,
            padding: '2px 0',
          }}
        />
        {savedHint && (
          <span role="status" style={{ fontSize: 11, color: 'var(--app-success)', whiteSpace: 'nowrap' }}>
            已保存 ✓
          </span>
        )}
        <button onClick={onClose} style={iconBtn} title="关闭（Esc）">
          <X size={16} />
        </button>
      </header>

      {(task.title.trim() === '' || task.title === DEFAULT_TASK_TITLE) && (
        <div style={{ padding: '2px 12px 0', fontSize: 11, color: 'var(--app-text-muted)' }}>
          标题可直接点击编辑，失焦自动保存
        </div>
      )}

      {error && (
        <div style={{ padding: '6px 12px', fontSize: 12, color: 'var(--app-danger)', background: 'rgba(220,38,38,.06)' }}>
          {error}
        </div>
      )}

      <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
        {/* 快捷操作 */}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          <button
            style={btn}
            disabled={busy}
            onClick={() =>
              void patch({
                status: task.status === 'done' ? 'in-progress' : 'done',
                progress: task.status === 'done' ? undefined : 100,
              })
            }
          >
            <CheckCircle2 size={14} />
            {task.status === 'done' ? '取消完成' : '标记完成'}
          </button>
          <button style={btn} disabled={busy} onClick={() => void duplicate()}>
            <Copy size={14} /> 复制
          </button>
          <button
            style={btn}
            disabled={busy}
            onClick={() =>
              openAiDrawer({
                prompt: `帮我把任务「${task.title}」拆解成可执行的子任务与步骤建议。`,
                context: `任务：${task.title}\n截止：${task.dueDate ?? '未定'}\n进度：${task.progress}%`,
                autoSend: true,
              })
            }
          >
            <Sparkles size={14} /> AI 拆解
          </button>
          {confirmingDelete ? (
            <>
              <button
                style={{ ...btn, background: 'var(--app-danger)', color: '#fff' }}
                disabled={busy}
                onClick={() => void removeTask()}
              >
                <Trash2 size={14} /> 确认删除（进回收站）
              </button>
              <button style={btn} disabled={busy} onClick={() => setConfirmingDelete(false)}>
                取消
              </button>
            </>
          ) : (
            <button
              style={{ ...btn, color: 'var(--app-danger)' }}
              disabled={busy}
              onClick={() => setConfirmingDelete(true)}
            >
              <Trash2 size={14} /> 删除
            </button>
          )}
        </div>

        {/* F19.1：紧迫度分级 + 可展开计算依据（与今日待办/AI 建议共用同一内核） */}
        <Section title="紧迫度">
          {!urgency && (
            <div style={{ fontSize: 12, color: 'var(--app-text-muted)' }}>
              {urgencyNote ?? '计算中…'}
            </div>
          )}
          {urgency && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ ...urgencyBadge, color: URGENCY_COLOR[urgency.level], borderColor: URGENCY_COLOR[urgency.level] }}>
                  {URGENCY_LEVEL_LABEL[urgency.level]}
                </span>
                <span style={{ fontSize: 12, color: 'var(--app-text)' }}>
                  {urgency.level === 'pending'
                    ? '待估（计划时长未填，且同类型无历史中位数）'
                    : `U = ${urgency.U?.toFixed(2)} · c = ${urgency.c?.toFixed(2)} · w ${urgency.w.toFixed(1)} · t ${urgency.t.toFixed(2)}`}
                </span>
                {urgency.overdue && <span style={tagStyle}>已逾期</span>}
                {urgency.estimated && <span style={tagStyle}>估算</span>}
                {urgency.nearDeadline && <span style={tagStyle}>临近截止</span>}
                {urgency.blocked && (
                  <span style={{ ...tagStyle, color: 'var(--app-warning)', borderColor: 'var(--app-warning)' }}>
                    被阻塞
                  </span>
                )}
                {clampedToSemester && (
                  <span style={{ ...tagStyle, color: 'var(--app-warning)', borderColor: 'var(--app-warning)' }}>
                    学期外截止
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12, color: 'var(--app-text-muted)', marginTop: 4 }}>
                到截止前可用 {formatMinutes(urgency.availableMinutes)}
                {degraded && `（未导入课表，按 ${workWindow.start}–${workWindow.end} 估算）`}
                {clampedToSemester && `（截止在学期结束后，按 ${semesterEnd} 截断）`}
              </div>
              <button
                type="button"
                style={{ ...btn, marginTop: 6, fontSize: 12 }}
                onClick={() => {
                  const next = !showWhy;
                  setShowWhy(next);
                  if (next) {
                    void listTaskUrgencySnapshots(task.id, 5)
                      .then(setSnapshots)
                      .catch(() => setSnapshots([]));
                  }
                }}
                aria-expanded={showWhy}
              >
                {showWhy ? '收起计算依据' : '查看计算依据与历史快照'}
              </button>
              {showWhy && (
                <ol style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, color: 'var(--app-text-muted)', lineHeight: 1.7 }}>
                  {explainUrgency(urgency).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                  {degraded && <li>{`课表未导入：空闲时段按工作时段 ${workWindow.start}–${workWindow.end} 估算，导入后自动精算。`}</li>}
                  {clampedToSemester && <li>{`截止日期在学期结束后：可用工时只统计到学期结束日 ${semesterEnd}。`}</li>}
                </ol>
              )}
              {showWhy && snapshots.length > 0 && (
                <div style={{ marginTop: 8, fontSize: 11, color: 'var(--app-text-muted)' }}>
                  <div style={{ marginBottom: 2 }}>历史快照（保留 30 天，最多 5 条）</div>
                  <ul style={{ margin: 0, paddingLeft: 16, lineHeight: 1.6 }}>
                    {snapshots.map((s) => (
                      <li key={s.id}>
                        {s.calculatedAt.replace('T', ' ').slice(5, 16)} · {s.formulaVersion} ·{' '}
                        {URGENCY_LEVEL_LABEL[s.level]}
                        {s.u === null ? '' : ` · U=${s.u.toFixed(2)}`} · 可用{' '}
                        {formatMinutes(s.availableMinutes)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </Section>

        {/* 基础字段（内联编辑） */}
        <Section title="字段">
          <Line label="状态">
            <select
              value={task.status}
              onChange={(e) => void patch({ status: e.target.value as Task['status'] })}
              style={inputStyle}
            >
              {(Object.keys(STATUS_LABEL) as Task['status'][]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </Line>

          <Line label="类型">
            <select value={task.typeId} onChange={(e) => void patch({ typeId: e.target.value })} style={inputStyle}>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Line>

          <Line label="优先级">
            <select
              value={task.priority}
              onChange={(e) => void patch({ priority: e.target.value as Priority })}
              style={inputStyle}
            >
              {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </Line>

          <Line label="方向">
            <select
              value={task.direction ?? ''}
              onChange={(e) => void patch({ direction: (e.target.value || undefined) as Task['direction'] })}
              style={inputStyle}
            >
              <option value="">未标注</option>
              <option value="baoyan">保研</option>
              <option value="kaoyan">考研</option>
              <option value="employment">就业</option>
              <option value="abroad">出国</option>
              <option value="exploration">探索</option>
              <option value="personal">个人</option>
            </select>
          </Line>

          <Line label="投资属性">
            <select
              value={task.investment ?? ''}
              onChange={(e) => void patch({ investment: (e.target.value || undefined) as Task['investment'] })}
              style={inputStyle}
            >
              <option value="">未标注</option>
              <option value="investment">投资型</option>
              <option value="consumption">消耗型</option>
              <option value="exploration">探索型</option>
            </select>
          </Line>

          <Line label="投入权重">
            <input
              type="number"
              min={0.5}
              max={2}
              step={0.1}
              value={task.weight}
              onChange={(e) =>
                void patch({ weight: e.target.value === '' ? 1 : Number(e.target.value) })
              }
              style={inputStyle}
            />
          </Line>

          <Line label="开始">
            <input
              type="date"
              value={task.startDate ?? ''}
              onChange={(e) => void patch({ startDate: e.target.value || undefined })}
              style={inputStyle}
            />
          </Line>

          <Line label={task.form === 'time-block' ? '结束' : '截止'}>
            <input
              type="date"
              value={(task.form === 'time-block' ? task.endDate : task.dueDate) ?? ''}
              onChange={(e) =>
                void patch(
                  task.form === 'time-block'
                    ? { endDate: e.target.value || undefined }
                    : { dueDate: e.target.value || undefined },
                )
              }
              style={inputStyle}
            />
          </Line>

          <Line label="计划时长">
            <input
              type="number"
              min={0}
              step={15}
              value={task.planMinutes ?? ''}
              onChange={(e) => void patch({ planMinutes: e.target.value === '' ? undefined : Number(e.target.value) })}
              style={inputStyle}
            />
          </Line>

          <Line label="进度">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                type="range"
                min={0}
                max={100}
                value={task.progress}
                onChange={(e) => setTask({ ...task, progress: Number(e.target.value) })}
                onMouseUp={(e) => void patch({ progress: Number((e.target as HTMLInputElement).value) })}
                style={{ flex: 1 }}
              />
              <span style={{ fontSize: 12, width: 36, textAlign: 'right' }}>{task.progress}%</span>
            </div>
          </Line>
        </Section>

        {/* 子任务 */}
        <Section title={`子任务（${task.subtasks.filter((s) => s.done).length}/${task.subtasks.length}）`}>
          {task.subtasks.length === 0 && (
            <div style={{ fontSize: 12, color: 'var(--app-text-muted)', marginBottom: 6 }}>还没有子任务</div>
          )}
          {task.subtasks.map((s) => (
            <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 0' }}>
              <button
                style={{ ...iconBtn, padding: 0 }}
                onClick={() =>
                  void saveSubtasks(task.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)))
                }
                title={s.done ? '取消完成' : '标记完成'}
              >
                {s.done ? <CheckCircle2 size={15} color="var(--app-success)" /> : <Circle size={15} color="var(--app-text-muted)" />}
              </button>
              <span
                style={{
                  flex: 1,
                  fontSize: 13,
                  textDecoration: s.done ? 'line-through' : 'none',
                  color: s.done ? 'var(--app-text-muted)' : 'var(--app-text)',
                }}
              >
                {s.title}
              </span>
              <button
                style={{ ...iconBtn, padding: 0 }}
                onClick={() => void saveSubtasks(task.subtasks.filter((x) => x.id !== s.id))}
                title="删除子任务"
              >
                <Trash2 size={13} color="var(--app-text-muted)" />
              </button>
            </div>
          ))}
          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
            <input
              value={subInput}
              onChange={(e) => setSubInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void addSubtask();
                }
              }}
              placeholder="添加子任务后回车"
              style={{ ...inputStyle, flex: 1 }}
            />
            <button style={btn} onClick={() => void addSubtask()} disabled={busy}>
              <Plus size={14} />
            </button>
          </div>
        </Section>

        {/* 依赖 */}
        <Section title="依赖（先完成前置才能做本任务）">
          {deps.length === 0 && (
            <div style={{ fontSize: 12, color: 'var(--app-text-muted)', marginBottom: 6 }}>没有前置任务</div>
          )}
          {deps.map((d) => (
            <div key={d.id} style={chipStyle}>
              <Circle size={11} color={d.status === 'done' ? 'var(--app-success)' : 'var(--app-warning)'} />
              <span style={{ flex: 1, textDecoration: d.status === 'done' ? 'line-through' : 'none' }}>{d.title}</span>
              <button style={{ ...iconBtn, padding: 0 }} onClick={() => void removeDependency(d.id)} title="移除依赖">
                <X size={12} />
              </button>
            </div>
          ))}

          <select
            value=""
            onChange={(e) => void addDependency(e.target.value)}
            style={{ ...inputStyle, marginTop: 6 }}
            disabled={busy}
          >
            <option value="">+ 添加前置任务…</option>
            {availableDeps.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          {dependents.length > 0 && (
            <div style={{ marginTop: 8, fontSize: 12, color: 'var(--app-text-muted)' }}>
              被以下任务依赖：
              {dependents.map((d) => (
                <span key={d.id} style={{ marginLeft: 6 }}>
                  {d.title}
                </span>
              ))}
            </div>
          )}
        </Section>

        {/* 备注 */}
        <Section title="备注">
          <textarea
            value={task.notes ?? ''}
            onChange={(e) => setTask({ ...task, notes: e.target.value })}
            onBlur={() =>
              void patch({ notes: task.notes ?? undefined }).then((ok) => {
                if (ok) showSaved();
              })
            }
            rows={4}
            placeholder="Markdown / 纯文本均可"
            style={{ ...inputStyle, resize: 'vertical' }}
          />
        </Section>

        <div style={{ fontSize: 11, color: 'var(--app-text-muted)', marginTop: 8 }}>
          创建 {task.createdAt} · 更新 {task.updatedAt}
        </div>
      </div>
    </aside>
  );
}

function Section(props: { title: string; children: React.ReactNode }): JSX.Element {
  return (
    <section style={{ marginBottom: 18 }}>
      <h4 style={{ margin: '0 0 8px', fontSize: 12, color: 'var(--app-text-muted)', fontWeight: 600 }}>{props.title}</h4>
      {props.children}
    </section>
  );
}

function Line(props: { label: string; children: React.ReactNode }): JSX.Element {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
      <span style={{ width: 64, fontSize: 12, color: 'var(--app-text-muted)', flex: '0 0 auto' }}>{props.label}</span>
      <div style={{ flex: 1 }}>{props.children}</div>
    </div>
  );
}

const drawerStyle: React.CSSProperties = {
  width: 380,
  flex: '0 0 auto',
  display: 'flex',
  flexDirection: 'column',
  borderLeft: '1px solid var(--app-border)',
  background: 'var(--app-surface)',
  height: '100%',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '8px 12px',
  borderBottom: '1px solid var(--app-border)',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '5px 7px',
  fontSize: 13,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  boxSizing: 'border-box',
};

const btn: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '5px 10px',
  fontSize: 12,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  cursor: 'pointer',
};

const iconBtn: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 4,
  border: 'none',
  background: 'transparent',
  cursor: 'pointer',
  color: 'var(--app-text-muted)',
};

const URGENCY_COLOR: Record<UrgencyLevel, string> = {
  red: 'var(--app-urgency-red)',
  orange: 'var(--app-urgency-orange)',
  yellow: 'var(--app-urgency-yellow)',
  green: 'var(--app-urgency-green)',
  pending: 'var(--app-text-muted)',
};

const urgencyBadge: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: 22,
  fontSize: 11,
  lineHeight: 1.5,
  padding: '0 5px',
  border: '1px solid currentColor',
  borderRadius: 5,
};

const tagStyle: React.CSSProperties = {
  fontSize: 10,
  lineHeight: 1.5,
  padding: '0 4px',
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  color: 'var(--app-text-muted)',
};

const chipStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 13,
  padding: '3px 6px',
  borderRadius: 4,
  background: 'var(--app-surface-2)',
  marginBottom: 4,
};
