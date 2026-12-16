// 任务列表页（A3 / hhy）
//
// 覆盖任务书 A3：
//   1 新建/编辑表单（TaskForm）        2 回收站（删除/恢复/彻底删除）
//   3 子任务与进度（详情抽屉内）       3 优先级/状态展示与批量操作
//   5 右侧详情抽屉（TaskDetailDrawer） 6 接收 AI/摄入草稿（TaskInput 直传 + 事件）
//
// 与 A2 的联动：甘特点击任务 → window 事件 sw:open-task → 本页打开抽屉；
// 本页写库后 → sw:task-changed → 甘特刷新。

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArchiveRestore, Inbox, ListTodo, Plus, RefreshCw, Search, SearchX, Trash2, XCircle, Zap } from 'lucide-react';

import type { Task, TaskInput, TaskType, Priority } from '../../../../contracts/types.ts';
import { getRepos } from '../../lib/db/index.ts';
import { onOpenTask, onTaskChanged, onCreateTask, notifyTaskChanged } from '../../lib/db/events.ts';
import { isOverdue } from '../../lib/db/validate.ts';
import { todayISO, diffDays } from '../../lib/db/dates.ts';
import { trackUsage } from '../../app/usage-tracker.ts';
import EmptyState from '../../app/components/EmptyState.tsx';

import TaskForm from './TaskForm.tsx';
import TaskDetailDrawer from './TaskDetailDrawer.tsx';
import QuickCapture from './QuickCapture.tsx';

const PRIORITY_LABEL: Record<Priority, string> = { high: '高', medium: '中', low: '低' };
const STATUS_LABEL: Record<Task['status'], string> = {
  'not-started': '未开始',
  'in-progress': '进行中',
  done: '已完成',
};

export default function TaskListPage(): JSX.Element {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [types, setTypes] = useState<TaskType[]>([]);
  const [deleted, setDeleted] = useState<Task[]>([]);
  const [showRecycle, setShowRecycle] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // 批量删除两步内联确认（替代 window.confirm，避免原生弹窗时序问题导致先删后弹）
  const [confirmingBulkDelete, setConfirmingBulkDelete] = useState(false);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [formPrefill, setFormPrefill] = useState<Partial<TaskInput> | undefined>(undefined);
  const [editing, setEditing] = useState<Task | undefined>(undefined);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 批量操作结果反馈（操作后批量条消失，改在这里短暂显示）
  const [batchHint, setBatchHint] = useState<string | null>(null);

  useEffect(() => {
    if (!batchHint) return;
    const timer = window.setTimeout(() => setBatchHint(null), 4000);
    return () => window.clearTimeout(timer);
  }, [batchHint]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const repos = await getRepos();
      const [list, typeList, del] = await Promise.all([
        repos.tasks.list(),
        repos.taskTypes.list(),
        repos.tasks.listDeleted(),
        repos.tasks.purgeExpired(30),
      ]);
      setTasks(list);
      setTypes(typeList);
      setDeleted(del);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => onTaskChanged(() => void load()), [load]);
  useEffect(() => onOpenTask((id) => setDrawerId(id)), []);
  useEffect(
    () =>
      onCreateTask((prefill) => {
        setEditing(undefined);
        setFormPrefill(prefill as Partial<TaskInput> | undefined);
        setFormOpen(true);
      }),
    [],
  );

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return tasks.filter((t) => {
      // 「逾期」是派生状态（F2.1 不持久化），这里与甘特筛选口径保持一致
      if (statusFilter === 'overdue') {
        if (!isOverdue(t, todayISO())) return false;
      } else if (statusFilter && t.status !== statusFilter) return false;
      if (typeFilter && t.typeId !== typeFilter) return false;
      if (kw) {
        const hay = `${t.title} ${t.notes ?? ''} ${t.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [tasks, keyword, statusFilter, typeFilter]);

  const typeName = useCallback(
    (id: string): string => types.find((t) => t.id === id)?.name ?? '未分类',
    [types],
  );
  const typeColor = useCallback(
    (id: string): string => types.find((t) => t.id === id)?.color ?? '#9ca3af',
    [types],
  );

  const toggleSelect = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = filtered.length > 0 && filtered.every((t) => selected.has(t.id));
  const toggleAll = (): void => {
    setSelected(allSelected ? new Set() : new Set(filtered.map((t) => t.id)));
  };

  const batch = async (
    hint: string,
    fn: (repos: Awaited<ReturnType<typeof getRepos>>) => Promise<void>,
  ): Promise<void> => {
    setError(null);
    setBatchHint(null);
    const n = selected.size;
    try {
      const repos = await getRepos();
      await fn(repos);
      setSelected(new Set());
      // 批量条随选择清空而消失，结果反馈放到工具栏下方短暂显示（T-18：操作完要知道发生了什么）
      setBatchHint(hint.replace('{n}', String(n)));
      notifyTaskChanged();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const submitForm = async (input: TaskInput): Promise<void> => {
    const repos = await getRepos();
    if (editing) {
      await repos.tasks.update(editing.id, input);
    } else {
      await repos.tasks.create(input);
    }
    setFormOpen(false);
    setEditing(undefined);
    setFormPrefill(undefined);
    notifyTaskChanged();
    await load();
  };

  const openCreateForm = (): void => {
    setEditing(undefined);
    setFormPrefill(undefined);
    setFormOpen(true);
  };

  const today = todayISO();

  return (
    <div style={{ display: 'flex', height: '100%', background: 'var(--app-bg)' }}>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* 页面标题（跨页统一） */}
        <div className="ui-page-head" style={{ padding: '0 12px' }}>
          <h1 className="ui-page-title">任务</h1>
        </div>

        {/* 工具栏：操作在左，搜索/筛选在右（与甘特页同侧同行） */}
        <div style={toolbarStyle}>
          <button className="ui-btn-primary" onClick={openCreateForm} title="打开完整表单新建（标题自动聚焦，可填全部字段）">
            <Plus size={14} /> 新建
          </button>
          <button className="ui-btn-ghost" onClick={() => setQuickOpen(true)} title="一行文字快速录入（F8 精简入口）">
            <Zap size={14} /> 快速录入
          </button>
          <button
            className="ui-btn-ghost"
            style={showRecycle ? { background: 'var(--app-surface-2)' } : undefined}
            onClick={() => setShowRecycle((v) => !v)}
          >
            <Inbox size={14} /> 回收站{deleted.length > 0 ? ` (${deleted.length})` : ''}
          </button>
          <button className="ui-btn-ghost" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={14} /> 刷新
          </button>

          <span style={{ flex: 1 }} />

          <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12 }}>
            <Search size={14} />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜索标题/备注/标签"
              style={inputStyle}
            />
          </label>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={inputStyle}>
            <option value="">全部状态</option>
            {(Object.keys(STATUS_LABEL) as Task['status'][]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
            <option value="overdue">已逾期</option>
          </select>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={inputStyle}>
            <option value="">全部类型</option>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div style={{ padding: '6px 12px', fontSize: 12, color: 'var(--app-danger)', background: 'var(--app-surface)' }}>
            {error}
          </div>
        )}

        {batchHint && !error && (
          <div
            style={{
              padding: '6px 12px',
              fontSize: 12,
              color: 'var(--app-text-muted)',
              background: 'var(--app-surface)',
              borderBottom: '1px solid var(--app-border)',
            }}
          >
            {batchHint}
          </div>
        )}

        {/* 批量操作条 */}
        {selected.size > 0 && (
          <div style={{ ...toolbarStyle, background: 'var(--app-surface-2)', borderBottom: '1px solid var(--app-border)' }}>
            <span style={{ fontSize: 12 }}>已选 {selected.size} 项</span>
            <select
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                void batch(
                  v === 'done' ? '已将 {n} 项标记为已完成' : `已对 {n} 项设置优先级：${PRIORITY_LABEL[v as Priority]}`,
                  async (r) => {
                    await r.tasks.bulkUpdate([...selected], v === 'done' ? { status: 'done', progress: 100 } : { priority: v as Priority });
                    if (v === 'done') trackUsage('task.complete');
                  },
                );
              }}
              style={inputStyle}
            >
              <option value="">批量设置…</option>
              <option value="high">优先级：高</option>
              <option value="medium">优先级：中</option>
              <option value="low">优先级：低</option>
              <option value="done">标记完成</option>
            </select>
            <select
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                void batch(`已将 {n} 项的类型改为「${typeName(v)}」`, async (r) => {
                  await r.tasks.bulkUpdate([...selected], { typeId: v });
                });
              }}
              style={inputStyle}
            >
              <option value="">批量改类型…</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {confirmingBulkDelete ? (
              <>
                <button
                  className="ui-btn-ghost"
                  style={{ background: 'var(--app-danger)', color: '#fff' }}
                  onClick={() =>
                    void batch('已将 {n} 个任务移入回收站', async (r) => {
                      await r.tasks.bulkSoftDelete([...selected]);
                      setConfirmingBulkDelete(false);
                    })
                  }
                >
                  <Trash2 size={14} /> 确认删除 {selected.size} 个（进回收站）
                </button>
                <button className="ui-btn-ghost" onClick={() => setConfirmingBulkDelete(false)}>
                  取消
                </button>
              </>
            ) : (
              <button
                className="ui-btn-ghost"
                style={{ color: 'var(--app-danger)' }}
                onClick={() => setConfirmingBulkDelete(true)}
              >
                <Trash2 size={14} /> 批量删除
              </button>
            )}
            <button className="ui-btn-ghost" onClick={() => setSelected(new Set())}>
              <XCircle size={14} /> 取消选择
            </button>
          </div>
        )}

        {/* 列表 / 回收站 */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 12 }}>
          {showRecycle ? (
            <RecycleBin deleted={deleted} typeName={typeName} onChanged={() => void load()} onError={setError} />
          ) : filtered.length === 0 ? (
            tasks.length === 0 ? (
              <EmptyState
                icon={ListTodo}
                title="暂无任务"
                desc="点「新建」创建第一个任务，或在甘特空白处拖出一段时间、输入名称快速创建。"
                action={
                  <button className="ui-btn-primary" onClick={openCreateForm}>
                    <Plus size={14} /> 新建任务
                  </button>
                }
              />
            ) : (
              <EmptyState icon={SearchX} title="没有符合条件的任务" desc="试试调整搜索关键词或筛选条件。" />
            )
          ) : (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--app-text-muted)', fontSize: 12 }}>
                  <th style={{ width: 28, padding: '4px 6px' }}>
                    <input type="checkbox" checked={allSelected} onChange={toggleAll} />
                  </th>
                  <th style={{ padding: '4px 6px' }}>标题</th>
                  <th style={{ width: 90, padding: '4px 6px' }}>类型</th>
                  <th style={{ width: 96, padding: '4px 6px' }}>截止</th>
                  <th style={{ width: 70, padding: '4px 6px' }}>优先级</th>
                  <th style={{ width: 80, padding: '4px 6px' }}>状态</th>
                  <th style={{ width: 90, padding: '4px 6px' }}>进度</th>
                  <th style={{ width: 60, padding: '4px 6px' }} />
                </tr>
              </thead>
              <tbody>
                {filtered.map((t) => {
                  const overdue = isOverdue(t, today);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setDrawerId(t.id)}
                      style={{
                        borderTop: '1px solid var(--app-border)',
                        cursor: 'pointer',
                        background: drawerId === t.id ? 'var(--app-surface-2)' : 'transparent',
                      }}
                    >
                      <td style={{ padding: '6px' }} onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={selected.has(t.id)} onChange={() => toggleSelect(t.id)} />
                      </td>
                      <td style={{ padding: '6px' }}>
                        {/* P1：标题用语义化 button，键盘 Tab+Enter 可打开详情（原仅行 onClick 鼠标可达） */}
                        <button
                          type="button"
                          onClick={() => setDrawerId(t.id)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            font: 'inherit',
                            color: 'inherit',
                            cursor: 'pointer',
                            textAlign: 'left',
                            textDecoration: t.status === 'done' ? 'line-through' : 'none',
                          }}
                        >
                          {t.title}
                        </button>
                        {t.form === 'time-block' && <Badge>时间块</Badge>}
                        {t.subtasks.length > 0 && (
                          <Badge>
                            {t.subtasks.filter((s) => s.done).length}/{t.subtasks.length}
                          </Badge>
                        )}
                      </td>
                      <td style={{ padding: '6px' }}>
                        <ColorDot color={typeColor(t.typeId)} />
                        {typeName(t.typeId)}
                      </td>
                      <td style={{ padding: '6px', color: overdue ? 'var(--app-danger)' : undefined }}>
                        {t.form === 'time-block' ? t.endDate ?? t.startDate ?? '—' : t.dueDate ?? '—'}
                        {overdue && <span title="已逾期"> !</span>}
                      </td>
                      <td style={{ padding: '6px' }}>{PRIORITY_LABEL[t.priority]}</td>
                      <td style={{ padding: '6px' }}>{STATUS_LABEL[t.status]}</td>
                      <td style={{ padding: '6px' }}>
                        <div style={{ height: 5, background: 'var(--app-surface-2)', borderRadius: 3, overflow: 'hidden' }}>
                          <div style={{ width: `${t.progress}%`, height: '100%', background: 'var(--app-primary)' }} />
                        </div>
                      </td>
                      <td style={{ padding: '6px' }} onClick={(e) => e.stopPropagation()}>
                        <button
                          className="ui-btn-text"
                          title="编辑"
                          onClick={() => {
                            setEditing(t);
                            setFormPrefill(undefined);
                            setFormOpen(true);
                          }}
                        >
                          编辑
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div style={statusBarStyle}>
          <span>共 {tasks.length} 条</span>
          <span>当前显示 {filtered.length} 条</span>
          <span>回收站 {deleted.length} 条</span>
          {loading && <span>加载中…</span>}
        </div>
      </div>

      {drawerId && <TaskDetailDrawer taskId={drawerId} onClose={() => setDrawerId(null)} />}

      {quickOpen && (
        <QuickCapture
          types={types}
          onClose={() => setQuickOpen(false)}
          onCreated={() => {
            void load();
          }}
        />
      )}

      {formOpen && (
        <TaskForm
          types={types}
          task={editing}
          prefill={formPrefill}
          onSubmit={submitForm}
          onCancel={() => {
            setFormOpen(false);
            setEditing(undefined);
            setFormPrefill(undefined);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------ 回收站 ------------------------------ */

function RecycleBin(props: {
  deleted: Task[];
  typeName: (id: string) => string;
  onChanged: () => void;
  onError: (msg: string | null) => void;
}): JSX.Element {
  const { deleted, typeName, onChanged, onError } = props;
  // 「彻底删除」逐行两步确认（替代 window.confirm，避免原生弹窗时序问题）
  const [confirmingPurgeId, setConfirmingPurgeId] = useState<string | null>(null);

  const act = async (fn: (repos: Awaited<ReturnType<typeof getRepos>>) => Promise<void>): Promise<void> => {
    onError(null);
    try {
      const repos = await getRepos();
      await fn(repos);
      notifyTaskChanged();
      onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  if (deleted.length === 0) {
    return <EmptyState icon={Trash2} title="回收站是空的" desc="删除的任务会保留 30 天，到期自动清理。" />;
  }

  return (
    <div>
      <div style={{ fontSize: 12, color: 'var(--app-text-muted)', marginBottom: 8 }}>
        回收站内的任务保留 30 天，到期自动清理。
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: 'left', color: 'var(--app-text-muted)', fontSize: 12 }}>
            <th style={{ padding: '4px 6px' }}>标题</th>
            <th style={{ width: 100, padding: '4px 6px' }}>类型</th>
            <th style={{ width: 150, padding: '4px 6px' }}>删除时间</th>
            <th style={{ width: 80, padding: '4px 6px' }}>剩余天数</th>
            <th style={{ width: 160, padding: '4px 6px' }} />
          </tr>
        </thead>
        <tbody>
          {deleted.map((t) => {
            const left = t.deletedAt ? 30 - diffDays(t.deletedAt.slice(0, 10), todayISO()) : 30;
            return (
              <tr key={t.id} style={{ borderTop: '1px solid var(--app-border)' }}>
                <td style={{ padding: '6px' }}>{t.title}</td>
                <td style={{ padding: '6px' }}>{typeName(t.typeId)}</td>
                <td style={{ padding: '6px' }}>{t.deletedAt?.replace('T', ' ') ?? '—'}</td>
                <td style={{ padding: '6px', color: left <= 3 ? 'var(--app-danger)' : undefined }}>
                  {Math.max(0, left)} 天
                </td>
                <td style={{ padding: '6px', display: 'flex', gap: 6 }}>
                  <button className="ui-btn-ghost" onClick={() => void act(async (r) => r.tasks.restore(t.id))}>
                    <ArchiveRestore size={13} /> 恢复
                  </button>
                  {confirmingPurgeId === t.id ? (
                    <>
                      <button
                        className="ui-btn-primary"
                        style={{ background: 'var(--app-danger)' }}
                        onClick={() => {
                          setConfirmingPurgeId(null);
                          void act(async (r) => r.tasks.purge(t.id));
                        }}
                      >
                        <Trash2 size={13} /> 确认删除，无法恢复
                      </button>
                      <button className="ui-btn-ghost" onClick={() => setConfirmingPurgeId(null)}>
                        取消
                      </button>
                    </>
                  ) : (
                    <button
                      className="ui-btn-ghost"
                      style={{ color: 'var(--app-danger)' }}
                      onClick={() => setConfirmingPurgeId(t.id)}
                    >
                      <Trash2 size={13} /> 彻底删除
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Badge(props: { children: React.ReactNode }): JSX.Element {
  return (
    <span
      style={{
        marginLeft: 6,
        fontSize: 10,
        padding: '1px 5px',
        borderRadius: 8,
        background: 'var(--app-surface-2)',
        color: 'var(--app-text-muted)',
      }}
    >
      {props.children}
    </span>
  );
}

function ColorDot(props: { color: string }): JSX.Element {
  return (
    <span
      style={{
        display: 'inline-block',
        width: 7,
        height: 7,
        borderRadius: 4,
        background: props.color,
        marginRight: 5,
      }}
    />
  );
}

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

const inputStyle: React.CSSProperties = {
  padding: '4px 6px',
  fontSize: 12,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  maxWidth: 180,
};
