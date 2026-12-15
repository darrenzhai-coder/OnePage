// 快速录入面板（A3 / hhy）——一行文字落库，连续录入不打断
//
// 入口：任务页工具栏「快速录入」。键盘：Enter 保存并继续、Esc 关闭。
// 与完整表单（TaskForm）的分工：这里只收「标题 + 日期前缀」，其余字段用默认值，
// 适合「课上记一条」「临时想到一件事」；需要填类型/时长/备注时走完整表单。

import { useEffect, useMemo, useState } from 'react';
import { Zap } from 'lucide-react';

import type { Priority, Task, TaskType } from '../../../../contracts/types.ts';
import { getRepos } from '../../lib/db/index.ts';
import { notifyTaskChanged } from '../../lib/db/events.ts';
import { todayISO } from '../../lib/db/dates.ts';
import { validateTaskInput } from '../../lib/db/validate.ts';
import { canSubmitQuickCapture, parseQuickCapture, quickCaptureInput } from './quick.ts';

export interface QuickCaptureProps {
  types: readonly TaskType[];
  onClose: () => void;
  onCreated?: (task: Task) => void;
}

export default function QuickCapture(props: QuickCaptureProps): JSX.Element {
  const { types, onClose, onCreated } = props;
  const [text, setText] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [typeId, setTypeId] = useState<string>(() => types[0]?.id ?? '');
  const [priority, setPriority] = useState<Priority>('medium');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string[]>([]);

  const parsed = useMemo(() => parseQuickCapture(text), [text]);
  const effectiveDue = dueDate || parsed.dueDate || todayISO();

  useEffect(() => {
    if (!typeId && types.length > 0) setTypeId(types[0].id);
  }, [types, typeId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const submit = async (): Promise<void> => {
    if (busy) return;
    setError(null);
    if (!canSubmitQuickCapture({ title: text, typeId })) {
      setError('先写点内容，例如「明天 交作业」。');
      return;
    }

    setBusy(true);
    try {
      const repos = await getRepos();
      // 先保证有类型，再做整份校验：否则空库首启会被「必须选择任务类型」拦下
      let finalType = typeId;
      if (!finalType) {
        const list = await repos.taskTypes.list();
        finalType = list[0]?.id ?? (await repos.taskTypes.create({ name: '默认类型', color: '#4b5563' })).id;
        setTypeId(finalType);
      }

      const input = quickCaptureInput(
        { title: text, dueDate: dueDate || undefined, typeId: finalType, priority },
        todayISO(),
      );
      const issues = validateTaskInput(input);
      if (issues.length > 0) {
        setError(issues[0].message);
        return;
      }

      const task = await repos.tasks.create(input);
      setDone((prev) => [`${task.title}（${task.dueDate ?? '—'}）`, ...prev].slice(0, 3));
      setText('');
      setDueDate('');
      notifyTaskChanged(task.id);
      onCreated?.(task);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={overlayStyle} onClick={onClose}>
      <div style={modalStyle} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="快速录入">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <Zap size={15} />
          <strong style={{ fontSize: 14 }}>快速录入</strong>
          <span style={{ flex: 1 }} />
          <span style={{ fontSize: 11, color: 'var(--app-text-muted)' }}>Enter 保存并继续 · Esc 关闭</span>
        </div>

        <input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            }
          }}
          placeholder="明天 交数据结构作业 / 10-25 写开题报告"
          style={{ ...inputStyle, fontSize: 14, padding: '8px 10px' }}
        />

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
          <label style={labelStyle}>
            截止
            <input
              type="date"
              value={effectiveDue}
              onChange={(e) => setDueDate(e.target.value)}
              style={{ ...inputStyle, width: 150 }}
            />
          </label>
          {types.length > 0 && (
            <label style={labelStyle}>
              类型
              <select value={typeId} onChange={(e) => setTypeId(e.target.value)} style={{ ...inputStyle, width: 130 }}>
                {types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label style={labelStyle}>
            优先级
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              style={{ ...inputStyle, width: 90 }}
            >
              <option value="high">高</option>
              <option value="medium">中</option>
              <option value="low">低</option>
            </select>
          </label>
          <span style={{ flex: 1 }} />
          <button onClick={onClose} style={btnStyle} type="button">
            关闭
          </button>
          <button
            onClick={() => void submit()}
            disabled={busy}
            style={{ ...btnStyle, background: 'var(--app-primary)', color: '#fff', borderColor: 'var(--app-primary)' }}
            type="button"
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </div>

        <div style={{ marginTop: 6, fontSize: 11, color: 'var(--app-text-muted)' }}>
          将保存为「{parsed.title || '（待输入）'}」，截止 <strong>{effectiveDue}</strong>
          {parsed.dueDate && !dueDate ? '（从文字里识别）' : ''}
        </div>

        {error && <div style={{ marginTop: 6, fontSize: 12, color: 'var(--app-danger)' }}>{error}</div>}

        {done.length > 0 && (
          <div style={{ marginTop: 8, fontSize: 11, color: 'var(--app-text-muted)' }}>
            已添加：
            {done.map((d, i) => (
              <div key={`${d}-${i}`}>· {d}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0,0,0,0.24)',
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  paddingTop: '18vh',
  zIndex: 70,
};

const modalStyle: React.CSSProperties = {
  width: 'min(620px, 92vw)',
  background: 'var(--app-surface)',
  borderRadius: 8,
  padding: 16,
  boxShadow: 'var(--app-shadow-md, 0 6px 24px rgba(0,0,0,.18))',
};

const inputStyle: React.CSSProperties = {
  padding: '5px 7px',
  fontSize: 13,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  boxSizing: 'border-box',
};

const labelStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 5,
  fontSize: 12,
  color: 'var(--app-text-muted)',
};

const btnStyle: React.CSSProperties = {
  padding: '5px 12px',
  fontSize: 12,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  cursor: 'pointer',
};
