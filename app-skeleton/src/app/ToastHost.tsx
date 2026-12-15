import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { onToastsChange, dismissToast, type ToastMessage } from './shell-api';
import styles from './AppShell.module.css';

const SWIPE_THRESHOLD = 90;

/** 单条通知：横向拖拽超过阈值即滑走（动效库「Stack Card Swipe」的滑出侧） */
function SwipeToast({ toast }: { toast: ToastMessage }) {
  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const startXRef = useRef(0);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    draggingRef.current = true;
    movedRef.current = false;
    startXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.classList.add(styles.toastDragging);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current) return;
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) > 4) movedRef.current = true;
    e.currentTarget.style.transform = `translateX(${dx}px) rotate(${dx * 0.04}deg)`;
    e.currentTarget.style.opacity = String(Math.max(0.35, 1 - Math.abs(dx) / 320));
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>): void => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    const el = e.currentTarget;
    el.classList.remove(styles.toastDragging);
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) > SWIPE_THRESHOLD) {
      el.style.transform = `translateX(${dx > 0 ? 420 : -420}px) rotate(${dx > 0 ? 12 : -12}deg)`;
      el.style.opacity = '0';
      window.setTimeout(() => dismissToast(toast.id), 260);
    } else {
      el.style.transform = '';
      el.style.opacity = '';
    }
  };

  return (
    <div
      className={`${styles.toast} ${styles[`toast_${toast.tone}`]}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={() => {
        if (!movedRef.current) dismissToast(toast.id);
      }}
    >
      {toast.text}
    </div>
  );
}

export default function ToastHost() {
  const [items, setItems] = useState<ToastMessage[]>([]);
  useEffect(() => onToastsChange(setItems), []);
  if (items.length === 0) return null;
  return (
    <div className={styles.toastHost}>
      {items.map((t) => (
        <SwipeToast key={t.id} toast={t} />
      ))}
    </div>
  );
}
