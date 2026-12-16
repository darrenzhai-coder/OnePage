import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { getSettingsSections, onSettingsSectionsChange, type SettingsSection } from '@/app/shell-api';
import SystemSection from './sections/SystemSection';
import DataSection from './sections/DataSection';
import styles from './SettingsPage.module.css';

// 设置页框架：内置分区（系统集成 / 数据）+ 插槽分区（外观 / AI 等由对应模块注册）
export default function SettingsPage() {
  const builtin: SettingsSection[] = [
    { id: 'system', title: '系统集成', order: 20, component: SystemSection },
    { id: 'data', title: '数据', order: 30, component: DataSection },
    { id: 'about', title: '关于', order: 90, component: AboutSection },
  ];

  const [slotSections, setSlotSections] = useState<SettingsSection[]>(getSettingsSections());
  useEffect(() => onSettingsSectionsChange(setSlotSections), []);

  const sections = [...slotSections, ...builtin].sort(
    (a, b) => (a.order ?? 100) - (b.order ?? 100),
  );

  const [active, setActive] = useState(sections[0]?.id ?? '');

  // P1：支持「去设置直达指定分区」（如 AI 抽屉无 Key 时直达 AI 分区）。
  // 设置页懒加载可能晚于跳转事件：调用方先写 sessionStorage，这里挂载时消费；
  // 页面已挂载时通过 onepage:settings-section 事件切换。键名与 AiDrawer 保持一致。
  useEffect(() => {
    const pending = sessionStorage.getItem('onepage.settings.pendingSection');
    if (pending) {
      sessionStorage.removeItem('onepage.settings.pendingSection');
      setActive(pending);
    }
    const onSection = (e: Event): void => {
      const id = (e as CustomEvent<string>).detail;
      if (id) setActive(id);
    };
    window.addEventListener('onepage:settings-section', onSection);
    return () => window.removeEventListener('onepage:settings-section', onSection);
  }, []);

  const activeSection = sections.find((s) => s.id === active) ?? sections[0];
  const ActiveComponent = activeSection?.component;

  // 分区滑动指示器（与侧栏同一套动效）：弹簧曲线平移 + 高度过渡
  const itemRefs = useRef(new Map<string, HTMLDivElement>());
  const [pill, setPill] = useState<{ top: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const el = activeSection ? itemRefs.current.get(activeSection.id) : undefined;
    setPill(el ? { top: el.offsetTop, height: el.offsetHeight } : null);
  }, [activeSection?.id, sections.length]);

  return (
    <div className={styles.settingsWrap}>
      <header className="ui-page-head">
        <h1 className="ui-page-title">设置</h1>
      </header>
      <div className={styles.settingsPage}>
        <aside className={styles.sectionNav}>
          {pill && (
            <span
              className={styles.sectionIndicator}
              style={{ transform: `translateY(${pill.top}px)`, height: pill.height }}
              aria-hidden
            />
          )}
          {sections.map((s) => (
            <div
              key={s.id}
              ref={(el) => {
                if (el) itemRefs.current.set(s.id, el);
                else itemRefs.current.delete(s.id);
              }}
              className={`${styles.sectionItem} ${s.id === activeSection?.id ? styles.sectionItemActive : ''}`}
              onClick={() => setActive(s.id)}
            >
              {s.title}
            </div>
          ))}
        </aside>
        <div className={styles.sectionBody}>
          {ActiveComponent ? <ActiveComponent /> : null}
        </div>
      </div>
    </div>
  );
}

function AboutSection() {
  // 版本号从 bundle version（tauri.conf.json）读取：原先这里写死 "v0.1.0（v1.0a 开发版）"，
  // 0.2.0 发布时未同步，是 P3-3 期间发现的展示层漂移，改为运行时读取后不会再漂。
  const [version, setVersion] = useState('');
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(''));
  }, []);
  return (
    <section>
      <h3>关于</h3>
      <p>寸页流年 · OnePage{version ? ` v${version}` : ''}</p>
      <p className={styles.muted}>数据仅存本机；AI 功能需自行配置 Key，未配置时不影响其他功能。</p>
      <p className={styles.muted} data-testid="update-policy">
        本版不提供自动更新：应用不会联网检查新版本，也不会自动下载或安装更新。
        升级方式为手动——请先卸载旧版本（卸载时不要勾选「删除应用程序数据」），再安装新的安装包。
        安装器检测到旧版本时会中止，不支持在旧安装目录上直接覆盖安装。
      </p>
      <button
        type="button"
        className="ui-btn-ghost"
        onClick={() => window.dispatchEvent(new Event('onepage:show-onboarding'))}
      >
        重新查看新手引导
      </button>
    </section>
  );
}
