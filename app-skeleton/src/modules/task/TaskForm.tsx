// 任务表单（A3 / hhy）
//
// 说明：任务书建议 react-hook-form + zod，但骨架 package.json 未包含 react-hook-form，
// 而契约禁止私自引入依赖，故改用「受控表单 + src/lib/db/validate 复用校验」。
// zod 已在依赖里，但没有必要为此再写一套 schema（校验规则必须与数据层一致，避免两处漂移）。

import { useEffect, useMemo, useState } from 'react';

import type {
  Task,
  TaskForm as TaskFormValue,
  TaskInput,
  TaskType,
  Priority,
  Direction,
  InvestmentAttr,
} from '../../../../contracts/types.ts';
import { validateTaskInput } from '../../lib/db/validate.ts';
import type { ValidationIssue } from '../../lib/db/validate.ts';
import { todayISO, addDays } from '../../lib/db/dates.ts';

export interface TaskFormProps {
  types: TaskType[];
  /** 传入任务 = 编辑模式；不传 = 新建 */
  task?: Task;
  /** 新建时的预填（甘特空白拖拽、AI 草稿、摄入草稿都用它） */
  prefill?: Partial<TaskInput>;
  onSubmit: (input: TaskInput) => Promise<void>;
  onCancel: () => void;
}

const PRIORITY_LABEL: Record<Priority, string> = { high: '高', medium: '中', low: '低' };
const FORM_LABEL: Record<TaskFormValue, string> = {
  deadline: '截止型',
  'time-block': '时间块型',
  'long-term': '长期型',
};

// F16.3：方向标签 / 投资属性 / 投入权重（可由任务类型继承，也可覆盖）
const DIRECTION_LABEL: Record<Direction, string> = {
  baoyan: '保研',
  kaoyan: '考研',
  employment: '就业',
  abroad: '出国',
  exploration: '探索',
  personal: '个人',
};

const INVESTMENT_LABEL: Record<InvestmentAttr, string> = {
  investment: '投资型',
  consumption: '消耗型',
  exploration: '探索型',
};

function toInput(task?: Task, prefill?: Partial<TaskInput>): TaskInput {
  const base: TaskInput = {
    title: '',
    form: 'deadline',
    typeId: '',
    dueDate: todayISO(),
    startDate: addDays(todayISO(), -1),
    weight: 1,
    skillTags: [],
    crossSemester: false,
    priority: 'medium',
    subtasks: [],
    tags: [],
  };
  if (task) {
    // 编辑：把实体摊平成 TaskInput（去掉自动字段）
    const {
      id: _id,
      createdAt: _c,
      updatedAt: _u,
      deletedAt: _d,
      status: _s,
      progress: _p,
      settled: _st,
      carryover: _ca,
      ...rest
    } = task;
    void _id;
    void _c;
    void _u;
    void _d;
    void _s;
    void _p;
    void _st;
    void _ca;
    return { ...base, ...rest };
  }
  return { ...base, ...prefill };
}

export default function TaskForm(props: TaskFormProps): JSX.Element {
  const { types, task, prefill, onSubmit, onCancel } = props;
  const [value, setValue] = useState<TaskInput>(() => toInput(task, prefill));
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tagText, setTagText] = useState(() => (task?.tags ?? prefill?.tags ?? []).join(', '));

  // 类型默认取第一个，避免用户忘了选
  useEffect(() => {
    if (!value.typeId && types.length > 0) {
      setValue((v) => ({ ...v, typeId: types[0].id }));
    }
  }, [types, value.typeId]);

  const set = <K extends keyof TaskInput>(key: K, v: TaskInput[K]): void => {
    setValue((prev) => ({ ...prev, [key]: v }));
  };

  /** 选类型时继承该类型的方向/投资属性，之后仍可手动覆盖 */
  const changeType = (typeId: string): void => {
    const picked = types.find((t) => t.id === typeId);
    setValue((prev) => ({
      ...prev,
      typeId,
      direction: picked?.direction ?? prev.direction,
      investment: picked?.investment ?? prev.investment,
    }));
  };

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const tags = tagText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const candidate: TaskInput = { ...value, tags };
    const found = validateTaskInput(candidate);
    setIssues(found);
    if (found.length > 0) return;

    setSaving(true);
    setError(null);
    try {
      await onSubmit(candidate);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const issueOf = (field: string): string | undefined => issues.find((i) => i.field === field)?.message;

  const title = useMemo(() => (task ? '编辑任务' : '新建任务'), [task]);

  return (
    <div style={overlayStyle} onClick={onCancel}>
      <form
        onSubmit={(e) => void submit(e)}
        onClick={(e) => e.stopPropagation()}
        style={modalStyle}
      >
        <h3 style={{ margin: '0 0 12px' }}>{title}</h3>

        {!task && (
          <div style={{ fontSize: 11, color: 'var(--app-text-muted)', margin: '-6px 0 10px' }}>
            已预填：截止型 · 截止今天 · 优先级中 · 权重 1，每一项都可以直接改
          </div>
        )}

        {error && <div style={{ color: 'var(--app-danger)', fontSize: 12, marginBottom: 8 }}>{error}</div>}

        <Field label="标题" required issue={issueOf('title')}>
          <input
            autoFocus
            value={value.title}
            onChange={(e) => set('title', e.target.value)}
            placeholder="例如：数据结构实验二"
            style={inputStyle}
          />
        </Field>

        <Row>
          <Field label="任务类型" required issue={issueOf('typeId')}>
            <select value={value.typeId} onChange={(e) => changeType(e.target.value)} style={inputStyle}>
              <option value="">请选择</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="任务形态" required>
            <select
              value={value.form}
              onChange={(e) => set('form', e.target.value as TaskFormValue)}
              style={inputStyle}
            >
              {(Object.keys(FORM_LABEL) as TaskFormValue[]).map((f) => (
                <option key={f} value={f}>
                  {FORM_LABEL[f]}
                </option>
              ))}
            </select>
          </Field>
        </Row>

        {/* P2：方向/投资属性移入下方「更多选项」折叠区 */}

        <Row>
          <Field
            label="开始时间"
            required={value.form !== 'deadline'}
            issue={issueOf('startDate')}
            hint={value.form === 'deadline' ? '可空，空时甘特按「截止 − 计划时长」推算' : undefined}
          >
            <input
              type="date"
              value={value.startDate ?? ''}
              onChange={(e) => set('startDate', e.target.value || undefined)}
              style={inputStyle}
            />
          </Field>

          {value.form === 'time-block' ? (
            <Field label="结束时间" required issue={issueOf('endDate')}>
              <input
                type="date"
                value={value.endDate ?? ''}
                onChange={(e) => set('endDate', e.target.value || undefined)}
                style={inputStyle}
              />
            </Field>
          ) : (
            <Field label="截止时间" required issue={issueOf('dueDate')}>
              <input
                type="date"
                value={value.dueDate ?? ''}
                onChange={(e) => set('dueDate', e.target.value || undefined)}
                style={inputStyle}
              />
            </Field>
          )}
        </Row>

        <Row>
          <Field label="计划时长（分钟）" issue={issueOf('planMinutes')}>
            <input
              type="number"
              min={0}
              step={15}
              value={value.planMinutes ?? ''}
              onChange={(e) => {
                const raw = e.target.value;
                setValue((prev) => ({
                  ...prev,
                  planMinutes: raw === '' ? undefined : Number(raw),
                  durationSource: raw === '' ? undefined : 'manual',
                }));
              }}
              style={inputStyle}
            />
          </Field>

          <Field label="优先级">
            <select
              value={value.priority}
              onChange={(e) => set('priority', e.target.value as Priority)}
              style={inputStyle}
            >
              {(Object.keys(PRIORITY_LABEL) as Priority[]).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </select>
          </Field>

        </Row>

        {value.form === 'long-term' && (
          <Row>
            <Field label="重复规则" issue={issueOf('repeatRule')} hint="长期型需填重复规则或勾选跨学期">
              <select
                value={value.repeatRule ?? ''}
                onChange={(e) => set('repeatRule', e.target.value || undefined)}
                style={inputStyle}
              >
                <option value="">不重复</option>
                <option value="daily">每天</option>
                <option value="weekly">每周</option>
                <option value="monthly">每月</option>
              </select>
            </Field>
            <Field label="跨学期">
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={value.crossSemester}
                  onChange={(e) => set('crossSemester', e.target.checked)}
                />
                是
              </label>
            </Field>
          </Row>
        )}

        <Field label="备注">
          <textarea
            value={value.notes ?? ''}
            onChange={(e) => set('notes', e.target.value || undefined)}
            rows={3}
            style={{ ...inputStyle, resize: 'vertical' }}
          />
        </Field>

        {/* P2：高级选项默认折叠——新建只需标题/类型/时间即可保存；
            编辑已有任务时默认展开，便于查看与修改高级值 */}
        <details open={Boolean(task)} style={{ margin: '4px 0 2px', fontSize: 13 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--app-text-muted)' }}>
            更多选项（方向 / 权重 / 标签）
          </summary>
          <div style={{ marginTop: 10 }}>
            <Row>
              <Field label="方向标签" hint="默认继承任务类型，可覆盖">
                <select
                  value={value.direction ?? ''}
                  onChange={(e) => set('direction', (e.target.value || undefined) as Direction | undefined)}
                  style={inputStyle}
                >
                  <option value="">继承类型 / 未标注</option>
                  {(Object.keys(DIRECTION_LABEL) as Direction[]).map((d) => (
                    <option key={d} value={d}>
                      {DIRECTION_LABEL[d]}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="投资属性" hint="投资/消耗/探索，用于回顾与权重">
                <select
                  value={value.investment ?? ''}
                  onChange={(e) =>
                    set('investment', (e.target.value || undefined) as InvestmentAttr | undefined)
                  }
                  style={inputStyle}
                >
                  <option value="">继承类型 / 未标注</option>
                  {(Object.keys(INVESTMENT_LABEL) as InvestmentAttr[]).map((v) => (
                    <option key={v} value={v}>
                      {INVESTMENT_LABEL[v]}
                    </option>
                  ))}
                </select>
              </Field>
            </Row>

            <Row>
              <Field label="投入权重" hint="0.5–2.0，默认 1" issue={issueOf('weight')}>
                <input
                  type="number"
                  min={0.5}
                  max={2}
                  step={0.1}
                  value={value.weight}
                  onChange={(e) => set('weight', e.target.value === '' ? 1 : Number(e.target.value))}
                  style={inputStyle}
                />
              </Field>
            </Row>

            <Field label="标签（逗号分隔）">
              <input value={tagText} onChange={(e) => setTagText(e.target.value)} style={inputStyle} />
            </Field>
          </div>
        </details>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
          <button type="button" onClick={onCancel} style={btnStyle} disabled={saving}>
            取消
          </button>
          <button type="submit" style={{ ...btnStyle, background: 'var(--app-primary)', color: '#fff' }} disabled={saving}>
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field(props: {
  label: string;
  required?: boolean;
  issue?: string;
  hint?: string;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <label style={{ display: 'block', marginBottom: 10, flex: 1, minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: 12, marginBottom: 4, color: 'var(--app-text-muted)' }}>
        {props.label}
        {props.required ? ' *' : ''}
      </span>
      {props.children}
      {props.issue && <span style={{ display: 'block', fontSize: 11, color: 'var(--app-danger)', marginTop: 2 }}>{props.issue}</span>}
      {props.hint && !props.issue && (
        <span style={{ display: 'block', fontSize: 11, color: 'var(--app-text-muted)', marginTop: 2 }}>{props.hint}</span>
      )}
    </label>
  );
}

function Row(props: { children: React.ReactNode }): JSX.Element {
  return <div style={{ display: 'flex', gap: 12 }}>{props.children}</div>;
}

const overlayStyle: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0,0,0,0.28)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 60,
};

const modalStyle: React.CSSProperties = {
  width: 'min(680px, 92vw)',
  maxHeight: '88vh',
  overflowY: 'auto',
  background: 'var(--app-surface)',
  borderRadius: 8,
  padding: 20,
  boxShadow: 'var(--app-shadow-md, 0 4px 16px rgba(0,0,0,.12))',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px',
  fontSize: 13,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  boxSizing: 'border-box',
};

const btnStyle: React.CSSProperties = {
  padding: '6px 14px',
  fontSize: 13,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
  cursor: 'pointer',
};
