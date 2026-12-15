import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import AppShell from './app/AppShell';
import ToastHost from './app/ToastHost';
import OnboardingWizard from './app/onboarding/OnboardingWizard';
import { applySavedCustomCss, applySavedTheme } from './app/theme/theme-service';
import { registerSettingsSection, getSetting, setSetting, toast } from './app/shell-api';
import AppearanceSection from './app/theme/AppearanceSection';

const ONBOARDING_DONE_KEY = 'ui.onboarding.done';
const SHOW_ONBOARDING_EVENT = 'onepage:show-onboarding';

export default function App() {
  const [showOnboarding, setShowOnboarding] = useState(false);
  // B1 落点：向导建完任务后，顶部留一条可关闭的提示（不是弹窗、不挡操作）
  const [landing, setLanding] = useState<{ count: number } | null>(null);

  useEffect(() => {
    // 启动：先套用预置主题，再注入已保存的自定义 CSS（自定义 CSS 优先级更高）
    applySavedTheme().catch(() => undefined);
    applySavedCustomCss().catch(() => undefined);
    registerSettingsSection({
      id: 'appearance',
      title: '外观',
      order: 10,
      component: AppearanceSection,
    });
    // 启动：把用户保存的关闭行为同步给 Rust 壳（默认 tray，F8）
    getSetting('system.closeBehavior')
      .then((v) => invoke('set_close_behavior', { behavior: v === 'exit' ? 'exit' : 'tray' }))
      .catch(() => undefined);
    // 首次启动（未完成过引导）则展示新手引导
    getSetting(ONBOARDING_DONE_KEY)
      .then((v) => {
        if (v !== '1') setShowOnboarding(true);
      })
      .catch(() => setShowOnboarding(true));
    // 帮助面板 / 设置-关于 可重新打开引导
    const onShow = () => setShowOnboarding(true);
    window.addEventListener(SHOW_ONBOARDING_EVENT, onShow);
    // 桌面应用禁用浏览器式右键菜单
    const onContextMenu = (e: MouseEvent) => e.preventDefault();
    document.addEventListener('contextmenu', onContextMenu);
    return () => {
      window.removeEventListener(SHOW_ONBOARDING_EVENT, onShow);
      document.removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  const finishOnboarding = (result: { taskIds: string[]; semesterId?: string }) => {
    setSetting(ONBOARDING_DONE_KEY, '1').catch(() => undefined);
    setShowOnboarding(false);
    if (result.taskIds.length > 0) {
      setLanding({ count: result.taskIds.length });
      // 落点：直接进甘特，让用户看见自己刚建的东西
      window.dispatchEvent(new CustomEvent('onepage:open-page', { detail: 'gantt' }));
    }
  };

  return (
    <>
      <AppShell />
      <ToastHost />
      {landing && (
        <div
          data-testid="onboarding-landing-bar"
          style={{
            position: 'fixed',
            top: 10,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 150,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '8px 12px',
            borderRadius: 10,
            background: 'var(--app-surface)',
            border: '1px solid var(--app-border)',
            boxShadow: '0 8px 24px color-mix(in srgb, #000 12%, transparent)',
            fontSize: 12.5,
            color: 'var(--app-text)',
          }}
        >
          <span>已放进 {landing.count} 条任务 · 拖动任务条可以改期</span>
          <button
            type="button"
            onClick={() => {
              window.dispatchEvent(new CustomEvent(SHOW_ONBOARDING_EVENT));
              toast('可以重新走一遍设置', 'info');
            }}
            style={{
              border: 'none',
              background: 'var(--app-primary-soft)',
              color: 'var(--app-text)',
              fontSize: 12,
              padding: '4px 8px',
              borderRadius: 8,
              cursor: 'pointer',
            }}
          >
            60 秒上手
          </button>
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setLanding(null)}
            style={{
              border: 'none',
              background: 'none',
              color: 'var(--app-text-muted)',
              cursor: 'pointer',
              fontSize: 14,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      )}
      {showOnboarding && <OnboardingWizard onFinish={finishOnboarding} />}
    </>
  );
}
