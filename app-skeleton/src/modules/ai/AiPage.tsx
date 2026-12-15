// AI 助手页（任务书 C3：自然语言建任务；无 Key 置灰降级；草稿确认后入库；用量提示）
import { useEffect, useMemo, useState } from 'react';
import { Sparkles, Send, Check, X } from 'lucide-react';
import type { AiTaskDraft, TaskForm } from '@contracts/types';
import { repoPort } from '@/app/repo-port';
import { toast } from '@/app/shell-api';
import { trackUsage } from '@/app/usage-tracker';
import { validateTaskInput } from '@/lib/db/validate';
import EmptyState from '@/app/components/EmptyState';
import { loadAiConfig, type AiConfig } from './ai-config';
import { nlToTaskDraft, draftToTaskInput } from './nl-task';
import { AiError } from './provider';
import styles from './AiPage.module.css';

const FORM_LABEL: Record<TaskForm, string> = {
  deadline: '截止型',
  'time-block': '时段型',
  'long-term': '长期型',
};

const EXAMPLES = [
  '明天下午三点交高数作业',
  '本周要复习操作系统第三章',
  '周五晚 7 点小组展示，准备半小时',
];

export default function AiPage() {
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<AiTaskDraft | null>(null);
  const [crossSem, setCrossSem] = useState(false);
  const [usage, setUsage] = useState<string>('');

  useEffect(() => {
    loadAiConfig().then(setConfig);
  }, []);

  const ready = Boolean(config?.hasKey);

  async function generate() {
    setBusy(true);
    setUsage('');
    try {
      const started = Date.now();
      const d = await nlToTaskDraft(input);
      setDraft(d);
      setUsage(`耗时 ${((Date.now() - started) / 1000).toFixed(1)}s`);
    } catch (e) {
      const msg = e instanceof AiError ? e.message : `生成失败：${String(e)}`;
      toast(msg, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!draft) return;
    try {
      await repoPort.createTask({ ...draftToTaskInput(draft), crossSemester: crossSem });
      trackUsage('ai.suggestion');
      toast(`已创建任务「${draft.title}」`, 'ok');
      setDraft(null);
      setCrossSem(false);
      setInput('');
    } catch (e) {
      toast(`入库失败：${String(e)}`, 'error');
    }
  }

  // 与 TaskForm / 摄入页同一套校验：时段型要起止日期、长期型要起止+重复或跨学期，
  // 不满足就禁用入库按钮并把原因列出来，杜绝「点了才报 ValidationError」
  const draftIssues = useMemo(
    () => (draft ? validateTaskInput({ ...draftToTaskInput(draft), crossSemester: crossSem }) : []),
    [draft, crossSem],
  );

  return (
    <div className={styles.page}>
      <header className="ui-page-head">
        <h1 className={`ui-page-title ${styles.titleRow}`}>
          <Sparkles size={18} /> AI 助手
        </h1>
      </header>

      {!ready && (
        <div className={styles.notice}>
          未配置 API Key，AI 功能暂不可用。请到「设置 → AI」填入 DeepSeek（或任意 OpenAI
          兼容服务）的 Key 后重试。
        </div>
      )}

      <section className={styles.card}>
        <div className={styles.cardTitle}>自然语言建任务</div>
        {!draft && input.trim() === '' && (
          <EmptyState
            icon={Sparkles}
            title="向 AI 描述你的任务"
            desc="说一句带时间的事，AI 会拆成任务草稿，确认后入库"
            action={
              <div className={styles.chips}>
                {EXAMPLES.map((text) => (
                  <button key={text} type="button" className={styles.chip} onClick={() => setInput(text)}>
                    {text}
                  </button>
                ))}
              </div>
            }
          />
        )}
        <textarea
          className={styles.input}
          rows={3}
          placeholder="例：下周一晚 7 点交高数第三章作业，估计要做两个小时"
          value={input}
          disabled={!ready || busy}
          onChange={(e) => setInput(e.target.value)}
        />
        <div className={styles.row}>
          <button
            className={draft ? 'ui-btn-ghost' : 'ui-btn-primary'}
            disabled={!ready || busy || !input.trim()}
            onClick={generate}
          >
            <Send size={14} /> {busy ? '生成中…' : '生成草稿'}
          </button>
          {usage && <span className={styles.usage}>{usage}</span>}
        </div>
      </section>

      {draft && (
        <section className={styles.card}>
          <div className={styles.cardTitle}>
            草稿确认 <span className={styles.conf}>把握 {(draft.confidence * 100).toFixed(0)}%</span>
          </div>
          <label className={styles.field}>
            标题
            <input
              value={draft.title}
              onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            />
          </label>
          <div className={styles.grid}>
            <label className={styles.field}>
              开始日期{(draft.form === 'time-block' || draft.form === 'long-term') && '（必填）'}
              <input
                type="date"
                value={draft.startDate ?? ''}
                onChange={(e) => setDraft({ ...draft, startDate: e.target.value || undefined })}
              />
            </label>
            <label className={styles.field}>
              截止日期{(draft.form !== 'time-block') && '（必填）'}
              <input
                type="date"
                value={draft.dueDate ?? ''}
                onChange={(e) => setDraft({ ...draft, dueDate: e.target.value || undefined })}
              />
            </label>
            <label className={styles.field}>
              结束日期{draft.form === 'time-block' && '（必填）'}
              <input
                type="date"
                value={draft.endDate ?? ''}
                onChange={(e) => setDraft({ ...draft, endDate: e.target.value || undefined })}
              />
            </label>
            <label className={styles.field}>
              形态
              <select
                value={draft.form ?? 'deadline'}
                onChange={(e) => setDraft({ ...draft, form: e.target.value as TaskForm })}
              >
                {Object.entries(FORM_LABEL).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.field}>
              预计时长（分钟）
              <input
                type="number"
                min={1}
                value={draft.planMinutes ?? ''}
                onChange={(e) =>
                  setDraft({ ...draft, planMinutes: e.target.value ? Number(e.target.value) : undefined })
                }
              />
            </label>
            {draft.form === 'long-term' && (
              <label className={styles.field} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={crossSem}
                  onChange={(e) => setCrossSem(e.target.checked)}
                />
                跨学期任务
              </label>
            )}
          </div>
          <div className={styles.row}>
            <button className="ui-btn-primary" onClick={confirm} disabled={draftIssues.length > 0}>
              <Check size={14} /> 确认入库
            </button>
            <button className="ui-btn-ghost" onClick={() => setDraft(null)}>
              <X size={14} /> 放弃
            </button>
          </div>
          {draftIssues.length > 0 && (
            <ul className={styles.issueList}>
              {draftIssues.map((iss) => (
                <li key={iss.field}>{iss.message}</li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
