// 全局 AI 抽屉（F5.3）：Ctrl+Shift+A 唤起，对话式；输出可一键转为任务。
// 未配置 Key 时置灰并解释原因（F5.1 降级策略），其余功能不受影响。

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Send, Sparkles, Square, X } from 'lucide-react';
import { chatCompletionStream } from '@/modules/ai/provider';
import { loadAiConfig, type AiConfig } from '@/modules/ai/ai-config';
import { toast } from '../shell-api';
import { repoPort } from '../repo-port';
import { trackUsage } from '../usage-tracker';
import { buildAiContext, loadContextFlags, saveContextFlag, type AiContextFlags } from './context';
import { deriveTaskTitle } from './derive-title';
import Markdown from './Markdown';
import styles from './AiDrawer.module.css';

interface Msg {
  role: 'user' | 'assistant';
  content: string;
}

export interface AiDrawerRequest {
  seq: number;
  prompt?: string;
  context?: string;
  autoSend?: boolean;
}

interface Props {
  open: boolean;
  onClose: () => void;
  request: AiDrawerRequest;
}

const SYSTEM_PROMPT =
  '你是大学生的任务与学习助手。回答简洁、可执行，使用中文。' +
  '用户会附带自己的任务与课表上下文（仅结构化信息）。不要编造不存在的数据。';

export default function AiDrawer({ open, onClose, request }: Props) {
  const [config, setConfig] = useState<AiConfig | null>(null);
  const [flags, setFlags] = useState<AiContextFlags>({ tasks: true, courses: true });
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // P1：配置是否已加载完成——autoSend 必须等它就绪，否则首开会误判「无 Key」
  const [configReady, setConfigReady] = useState(false);
  const [saveIdx, setSaveIdx] = useState<number | null>(null);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveDue, setSaveDue] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastSeq = useRef(0);

  useEffect(() => {
    if (!open) return;
    setConfigReady(false);
    void loadAiConfig().then((c) => {
      setConfig(c);
      setConfigReady(true);
    });
    void loadContextFlags().then(setFlags);
    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const send = useCallback(
    async (text: string, extraContext?: string) => {
      const content = text.trim();
      if (!content || busy) return;
      if (!configReady) {
        setError('正在读取 AI 配置，请稍后重试。');
        return;
      }
      if (!config?.hasKey) {
        setError('未配置 API Key，AI 功能暂不可用。请到「设置 → AI」填写后重试。');
        return;
      }
      setError('');
      setBusy(true);
      const userMsg: Msg = { role: 'user', content };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');

      try {
        const ctx = await buildAiContext(flags);
        const composed = extraContext ? `${ctx}\n\n就地入口附带内容：\n${extraContext}` : ctx;
        const history = [...messages, userMsg].map((m) => ({ role: m.role, content: m.content }));
        setMessages((prev) => [...prev, { role: 'assistant', content: '' }]);
        await chatCompletionStream(
          [{ role: 'system', content: `${SYSTEM_PROMPT}\n\n${composed}` }, ...history],
          (full) => {
            setMessages((prev) => {
              const next = [...prev];
              next[next.length - 1] = { role: 'assistant', content: full };
              return next;
            });
          },
        );
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setMessages((prev) => {
          const next = [...prev];
          if (next[next.length - 1]?.role === 'assistant' && next[next.length - 1].content === '') {
            next.pop();
          }
          return next;
        });
      } finally {
        setBusy(false);
      }
    },
    [busy, config?.hasKey, flags, messages],
  );

  // 就地 AI 按钮 / 命令面板带来的请求
  useEffect(() => {
    if (!open || request.seq === lastSeq.current) return;
    if (!request.prompt) return;
    // P1：autoSend 等配置就绪后再消费 seq；未就绪时直接返回，本 effect 会随
    // configReady/send 变化重跑，不会丢失这次自动发送
    if (request.autoSend && !configReady) return;
    lastSeq.current = request.seq;
    setInput(request.prompt);
    if (request.autoSend) void send(request.prompt, request.context);
  }, [open, request, send, configReady]);

  const toggleFlag = async (name: keyof AiContextFlags) => {
    const next = { ...flags, [name]: !flags[name] };
    setFlags(next);
    await saveContextFlag(name, next[name]);
  };

  // P0：标题从 AI 回答中提取「首条建议」，不再把客套首行当任务名
  const openSave = (idx: number) => {
    const text = messages[idx]?.content ?? '';
    setSaveTitle(deriveTaskTitle(text));
    setSaveDue('');
    setSaveIdx(idx);
  };

  // P0：固定按「截止型」入库且截止日期必填——抽屉只有一个日期字段，
  // 之前不填日期按长期型入库必然撞 validateTaskInput 的 ValidationError
  const confirmSave = async () => {
    const title = saveTitle.trim();
    if (!title || !saveDue) return;
    try {
      await repoPort.createTask({
        title,
        form: 'deadline',
        dueDate: saveDue,
        typeId: 'default',
        weight: 1,
        skillTags: [],
        crossSemester: false,
        priority: 'medium',
        subtasks: [],
        tags: ['AI'],
      });
      trackUsage('ai.suggestion');
      toast(`已创建任务「${title}」`, 'ok');
      setSaveIdx(null);
    } catch (e) {
      toast(`入库失败：${String(e)}`, 'error');
    }
  };

  if (!open) return null;

  return (
    <aside className={styles.drawer} ref={panelRef} aria-label="AI 助手抽屉">
      <header className={styles.head}>
        <span className={styles.title}>
          <Sparkles size={15} /> AI 助手
        </span>
        <button type="button" className={styles.iconBtn} onClick={onClose} title="关闭（Esc）">
          <X size={15} />
        </button>
      </header>

      <div className={styles.contextRow}>
        <span className={styles.muted}>发送范围：</span>
        <label className={styles.check}>
          <input type="checkbox" checked={flags.tasks} onChange={() => void toggleFlag('tasks')} />
          任务
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={flags.courses} onChange={() => void toggleFlag('courses')} />
          课表
        </label>
        <span className={styles.privacy}>不含笔记全文与附件</span>
      </div>

      {!config?.hasKey && (
        <div className={styles.notice}>
          未配置 API Key，AI 功能暂不可用。
          <button
            type="button"
            className={styles.link}
            onClick={() => {
              // P1：直达设置的 AI 分区（设置页懒加载，挂载时消费 sessionStorage 目标分区；
              // 键名与 SettingsPage.tsx 中的 PENDING 常量保持一致）
              sessionStorage.setItem('onepage.settings.pendingSection', 'ai');
              window.dispatchEvent(new CustomEvent('onepage:open-page', { detail: 'settings' }));
              onClose();
            }}
          >
            去设置
          </button>
        </div>
      )}

      <div className={styles.messages}>
        {messages.length === 0 && (
          <div className={styles.empty}>
            <p>问点什么，或让它帮你安排今天。</p>
            <div className={styles.chips}>
              {['今天最该做哪三件事？', '帮我把这周的任务排个期', '明天有课，今晚该提前做什么？'].map((s) => (
                <button key={s} type="button" className={styles.chip} onClick={() => void send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={m.role === 'user' ? styles.userMsg : styles.aiMsg}>
            <div className={styles.bubble}>
              {m.role === 'assistant' && m.content ? (
                <Markdown text={m.content} />
              ) : (
                m.content || (busy ? '…' : '')
              )}
            </div>
            {m.role === 'assistant' && m.content && !busy && (
              <button type="button" className={styles.applyBtn} onClick={() => openSave(i)}>
                存为任务
              </button>
            )}
          </div>
        ))}
        {error && <div className={styles.error}>{error}</div>}
      </div>

      {saveIdx !== null && (
        <div className={styles.saveBox}>
          <div className={styles.saveTitle}>存为任务（确认后写入）</div>
          <input
            className={styles.input}
            value={saveTitle}
            onChange={(e) => setSaveTitle(e.target.value)}
            placeholder="任务标题"
            aria-label="任务标题"
          />
          <div className={styles.muted}>标题取自 AI 回答的首条建议，可直接修改；将按「截止型」入库</div>
          <div className={styles.saveRow}>
            <label className={styles.muted} htmlFor="ai-save-due">
              截止日期（必填）
            </label>
            <input
              id="ai-save-due"
              className={styles.input}
              type="date"
              value={saveDue}
              onChange={(e) => setSaveDue(e.target.value)}
            />
            <button
              type="button"
              className="ui-btn-primary"
              disabled={!saveTitle.trim() || !saveDue}
              onClick={() => void confirmSave()}
            >
              <Check size={14} /> 确认
            </button>
            <button type="button" className="ui-btn-ghost" onClick={() => setSaveIdx(null)}>
              取消
            </button>
          </div>
          {!saveDue && <div className={styles.muted}>请选择截止日期后才能入库</div>}
        </div>
      )}

      <div className={styles.composer}>
        <textarea
          ref={inputRef}
          className={styles.textarea}
          rows={2}
          value={input}
          disabled={busy}
          placeholder="输入问题，Enter 发送，Shift+Enter 换行"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(input);
            }
          }}
        />
        <button
          type="button"
          className="ui-btn-primary"
          disabled={busy || !input.trim()}
          onClick={() => void send(input)}
        >
          {busy ? <Square size={14} /> : <Send size={14} />} {busy ? '生成中' : '发送'}
        </button>
      </div>
      <div className={styles.foot}>Ctrl+Shift+A 随时呼出 · Esc 关闭</div>
    </aside>
  );
}
