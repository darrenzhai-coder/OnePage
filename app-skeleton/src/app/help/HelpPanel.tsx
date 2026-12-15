// 帮助面板：顶栏「?」按钮唤出的下拉卡片，内容随当前页面切换。
// 说明文字统一由外壳 help-content.ts 维护，模块页面不再内嵌小字。

import { useEffect, useRef } from 'react';
import { Sparkles } from 'lucide-react';
import { DEFAULT_HELP, HELP_CONTENT } from './help-content';
import styles from './HelpPanel.module.css';

export interface HelpPanelProps {
  pageId: string;
  pageName: string;
  onClose: () => void;
}

export default function HelpPanel({ pageId, pageName, onClose }: HelpPanelProps): JSX.Element {
  const entry = HELP_CONTENT[pageId] ?? DEFAULT_HELP;
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    panelRef.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <>
      <div className={styles.backdrop} onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-label={`${pageName}帮助`}
        tabIndex={-1}
      >
        <header className={styles.head}>
          <h2 className={styles.title}>{pageName}</h2>
          <p className={styles.intro}>{entry.intro}</p>
        </header>
        <div className={styles.body}>
          {entry.sections.map((s) => (
            <section key={s.heading} className={styles.section}>
              <h3 className={styles.heading}>{s.heading}</h3>
              <ul className={styles.list}>
                {s.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <footer className={styles.foot}>
          <button
            type="button"
            className={styles.onboardingBtn}
            onClick={() => {
              onClose();
              window.dispatchEvent(new Event('onepage:show-onboarding'));
            }}
          >
            <Sparkles size={14} /> 查看新手引导
          </button>
        </footer>
      </div>
    </>
  );
}
