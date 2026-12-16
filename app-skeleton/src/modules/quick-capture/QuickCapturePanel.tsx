// B1 · 快速录入面板
//
// 设计目标的来源是验收项本身：「从热键按下到任务落库 ≤30 秒」。
// 所以这里刻意做成零层级：默认聚焦、回车就存、没有二次确认、没有必填弹窗。
// 唯一会拦人的情况是「一行里只有日期没有标题」——这时在下方给一句人话提示，不弹窗。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import type { Task } from '@contracts/types';
import { buildTaskInput, parseQuickInput } from './parse-quick-input';
import { isLive, taskRepo } from './live-task-repo';
import { notifyTaskChanged } from '../../lib/db/events';
import { readClipboardText } from './clipboard';
import styles from './quick-capture.module.css';

export interface QuickCapturePanelProps {
  /** 落库成功回调；独立小窗用它来关闭窗口 */
  onCreated?: (task: Task) => void;
  /** Esc 回调；小窗模式传 close，页面模式不传（Esc 退化为清空） */
  onEscape?: () => void;
  autoFocus?: boolean;
  /** 小窗模式：紧凑排版、不显示最近列表 */
  compact?: boolean;
}

const DATE_CHIPS = ['今天', '明天', '后天', '本周五', '下周一'];

export default function QuickCapturePanel({
  onCreated,
  onEscape,
  autoFocus = true,
  compact = false,
}: QuickCapturePanelProps) {
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [recent, setRecent] = useState<Task[]>([]);
  // live=真实 SQLite（与其他模块互通）；false=localStorage mock 兜底（仅浏览器预览）
  const [live, setLive] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void isLive()
      .then(setLive)
      .catch(() => setLive(false));
  }, []);

  const draft = useMemo(() => parseQuickInput(text), [text]);

  const refreshRecent = useCallback(async () => {
    if (compact) return;
    try {
      const now = new Date();
      const start = `${now.getFullYear() - 1}-01-01`;
      const end = `${now.getFullYear() + 1}-12-31`;
      const all = await taskRepo.listByRange(start, end);
      setRecent([...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6));
    } catch {
      // 最近列表只是便利信息，读失败不该影响录入
    }
  }, [compact]);

  useEffect(() => {
    void refreshRecent();
  }, [refreshRecent]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 2400);
    return () => clearTimeout(timer);
  }, [flash]);

  const submit = useCallback(async () => {
    if (saving) return;
    const parsed = parseQuickInput(text);
    if (!parsed.title.trim()) {
      setError(
        text.trim() === ''
          ? '先写要做的事，按回车就存'
          : '只识别到日期，还缺标题（例如「交实验报告 明天」）',
      );
      inputRef.current?.focus();
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const created = await taskRepo.create(buildTaskInput(parsed));
      // P0：快速录入也要广播任务变更——甘特/任务列表/调度缓存依赖该事件刷新
      notifyTaskChanged(created.id);
      setText('');
      setFlash(`已添加：${created.title}`);
      onCreated?.(created);
      await refreshRecent();
    } catch (err) {
      // 错误原文透出：整合后要能直接对上 ipc 的错误码
      setError(`保存失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
      inputRef.current?.focus();
    }
  }, [onCreated, refreshRecent, saving, text]);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // 中文输入法组合输入时按回车是在选词，不能当成提交
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (onEscape) onEscape();
      else {
        setText('');
        setError(null);
      }
    }
  };

  // 剪贴板转草稿：只填进输入框，绝不直接入库——用户还能改，符合「先确认再写」的一贯口径
  const handlePaste = useCallback(async () => {
    try {
      const raw = await readClipboardText();
      if (raw.trim() === '') {
        setError('剪贴板是空的');
        return;
      }
      // 剪贴板常是整段通知，压成一行再交给解析器（换行会干扰标题）
      setText(raw.replace(/\s+/g, ' ').trim().slice(0, 300));
      setError(null);
      inputRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submit();
  };

  const appendChip = (chip: string) => {
    setText((prev) => (prev.trim() === '' ? `${chip} ` : `${prev.replace(/\s+$/, '')} ${chip} `));
    inputRef.current?.focus();
  };

  return (
    <div className={compact ? `${styles.qcp} ${styles.qcpCompact}` : styles.qcp}>
      <form onSubmit={handleSubmit} className={styles.qcpForm}>
        <input
          ref={inputRef}
          className={styles.qcpInput}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={handleKeyDown}
          placeholder="要做什么？例如：交实验报告 明天 15:00"
          aria-label="快速录入输入框"
          disabled={saving}
          autoComplete="off"
        />
        <button className={styles.qcpSubmit} type="submit" disabled={saving}>
          {saving ? '保存中' : '回车建任务'}
        </button>
      </form>

      <div className={styles.qcpChips}>
        {DATE_CHIPS.map((chip) => (
          <button key={chip} type="button" className={styles.qcpChip} onClick={() => appendChip(chip)}>
            {chip}
          </button>
        ))}
        <span className={styles.qcpHint}>日期词可写「明天 / 周五 / 10月8日 / 下午三点」</span>
        <button type="button" className={styles.qcpChip} onClick={() => void handlePaste()}>
          粘贴剪贴板
        </button>
      </div>

      <div className={styles.qcpPreview}>
        {draft.title ? (
          <>
            <span className={styles.qcpPreviewTitle}>{draft.title}</span>
            {draft.dueDate && <span className={styles.qcpTag}>截止 {draft.dueDate}</span>}
            {draft.dueTime && <span className={styles.qcpTag}>{draft.dueTime}</span>}
          </>
        ) : (
          <span className={styles.qcpPreviewEmpty}>解析预览会出现在这里</span>
        )}
      </div>

      {error && <div className={styles.qcpError}>{error}</div>}
      {flash && <div className={styles.qcpFlash}>{flash}</div>}

      {!compact && (
        <div className={styles.qcpRecent}>
          <div className={styles.qcpRecentHead}>
            <span>最近录入</span>
            <span className={styles.qcpHint}>{live ? '写入任务库（甘特/任务页可见）' : 'mock 仓库 · 仅浏览器预览'}</span>
          </div>
          {recent.length === 0 ? (
            <div className={styles.qcpPreviewEmpty}>还没有任务，敲一行试试</div>
          ) : (
            <ul className={styles.qcpRecentList}>
              {recent.map((task) => (
                <li key={task.id}>
                  <span className={styles.qcpRecentTitle}>{task.title}</span>
                  <span className={styles.qcpRecentMeta}>
                    {task.dueDate ?? '无截止'} · {task.createdAt.slice(11, 16)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
