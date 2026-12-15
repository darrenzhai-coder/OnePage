// 命令面板 + 全局搜索（§2.2 / §2.3：Ctrl+K；Ctrl+F 打开搜索）
// 命令来源由外壳注入；任务结果来自真实数据层。

import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import type { Task } from '@contracts/types';
import { repoPort } from '../repo-port';
import styles from './CommandPalette.module.css';

export interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

interface Props {
  open: boolean;
  mode: 'command' | 'search';
  onClose: () => void;
  commands: CommandItem[];
  onOpenTask: (taskId: string) => void;
}

export default function CommandPalette({ open, mode, onClose, commands, onOpenTask }: Props) {
  const [query, setQuery] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const loadTasks = (): void => {
    setLoadFailed(false);
    void repoPort
      .getTasks()
      .then((list) => setTasks(list.filter((t) => !t.deletedAt)))
      .catch(() => setLoadFailed(true));
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setCursor(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    loadTasks();
    return () => window.clearTimeout(timer);
  }, [open]);

  const q = query.trim().toLowerCase();

  const matchedCommands = useMemo(() => {
    if (!q) return commands;
    return commands.filter((c) =>
      `${c.label} ${c.hint ?? ''} ${c.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [commands, q]);

  const matchedTasks = useMemo(() => {
    if (!q) return [];
    return tasks
      .filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.tags.some((tag) => tag.toLowerCase().includes(q)),
      )
      .slice(0, 8);
  }, [tasks, q]);

  const total = matchedCommands.length + matchedTasks.length;

  useEffect(() => {
    if (cursor >= total) setCursor(0);
  }, [total, cursor]);

  if (!open) return null;

  const runAt = (index: number) => {
    if (index < matchedCommands.length) {
      matchedCommands[index].run();
      onClose();
      return;
    }
    const task = matchedTasks[index - matchedCommands.length];
    if (task) {
      onClose();
      onOpenTask(task.id);
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose}>
      <div className={styles.panel} onClick={(e) => e.stopPropagation()} role="dialog">
        <div className={styles.searchRow}>
          <Search size={15} className={styles.searchIcon} />
          <input
            ref={inputRef}
            className={styles.input}
            value={query}
            placeholder={mode === 'search' ? '搜索任务…（Ctrl+F）' : '输入命令，或搜索任务…（Ctrl+K）'}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (total > 0) setCursor((c) => (c + 1) % total);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (total > 0) setCursor((c) => (c - 1 + total) % total);
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runAt(cursor);
              }
            }}
          />
          <kbd className={styles.kbd}>Esc</kbd>
        </div>

        <div className={styles.list}>
          {matchedCommands.length > 0 && (
            <div className={styles.group}>
              <div className={styles.groupTitle}>命令</div>
              {matchedCommands.map((c, i) => (
                <button
                  key={c.id}
                  type="button"
                  className={`${styles.row} ${cursor === i ? styles.rowActive : ''}`}
                  onMouseEnter={() => setCursor(i)}
                  onClick={() => runAt(i)}
                >
                  <span>{c.label}</span>
                  {c.hint && <span className={styles.hint}>{c.hint}</span>}
                </button>
              ))}
            </div>
          )}
          {matchedTasks.length > 0 && (
            <div className={styles.group}>
              <div className={styles.groupTitle}>任务</div>
              {matchedTasks.map((t, i) => {
                const idx = matchedCommands.length + i;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={`${styles.row} ${cursor === idx ? styles.rowActive : ''}`}
                    onMouseEnter={() => setCursor(idx)}
                    onClick={() => runAt(idx)}
                  >
                    <span>{t.title}</span>
                    <span className={styles.hint}>{t.dueDate ?? t.startDate ?? ''}</span>
                  </button>
                );
              })}
            </div>
          )}
          {loadFailed && (
            <div className={styles.empty}>
              任务列表加载失败
              <button type="button" className={styles.retryBtn} onClick={loadTasks}>
                重试
              </button>
            </div>
          )}
          {!loadFailed && total === 0 && <div className={styles.empty}>没有匹配的命令或任务</div>}
        </div>

        <div className={styles.foot}>
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
}
