// 通知中心（§2.2）：聚合任务提醒与 AI 建议摘要；首版无云端推送。

import { BellOff } from 'lucide-react';
import styles from './NotificationCenter.module.css';

export interface NotificationItem {
  id: string;
  title: string;
  meta?: string;
  tone?: 'default' | 'ok' | 'warn' | 'danger';
  taskId?: string;
}

interface Props {
  open: boolean;
  items: NotificationItem[];
  onClose: () => void;
  onOpenTask: (taskId: string) => void;
}

export default function NotificationCenter({ open, items, onClose, onOpenTask }: Props) {
  if (!open) return null;
  return (
    <>
      <div className={styles.backdrop} onClick={onClose} />
      <div className={styles.panel} role="dialog" aria-label="通知中心">
        <header className={styles.head}>
          <span>通知</span>
          <span className={styles.count}>{items.length}</span>
        </header>
        {items.length === 0 ? (
          <div className={styles.empty}>
            <BellOff size={16} />
            <span>暂无提醒</span>
          </div>
        ) : (
          <ul className={styles.list}>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={styles.item}
                  onClick={() => {
                    if (item.taskId) onOpenTask(item.taskId);
                    onClose();
                  }}
                >
                  <span className={`${styles.dot} ${styles[`tone_${item.tone ?? 'default'}`]}`} />
                  <span className={styles.body}>
                    <span className={styles.title}>{item.title}</span>
                    {item.meta && <span className={styles.meta}>{item.meta}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <footer className={styles.foot}>任务提醒与 AI 建议摘要 · 首版无云同步</footer>
      </div>
    </>
  );
}
