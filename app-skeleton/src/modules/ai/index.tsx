// AI 模块入口（契约 module-entry.md：每模块 index.tsx 导出默认 ModuleDefinition，外壳自动注册）
import { lazy } from 'react';
import type { ModuleDefinition } from '@contracts/types';
import { pushStatusItem, registerSettingsSection } from '@/app/shell-api';
import AiSection from './AiSection';
import { loadAiConfig } from './ai-config';

// P2：AI 页面懒加载（AiSection 为设置区块，保持静态注册）
const AiPage = lazy(() => import('./AiPage'));

registerSettingsSection({ id: 'ai', title: 'AI', order: 40, component: AiSection });

// 状态栏 AI 状态（任务书 C3-6：无 Key 时可见降级提示）
loadAiConfig()
  .then((c) =>
    pushStatusItem({
      id: 'ai',
      text: c.hasKey ? `AI 就绪（${c.model}）` : 'AI 未配置',
      tone: c.hasKey ? 'ok' : 'warn',
      title: c.hasKey ? c.baseUrl : '设置 → AI 配置 API Key',
    }),
  )
  .catch(() => undefined);

const mod: ModuleDefinition = {
  id: 'ai',
  name: 'AI 助手',
  icon: 'Sparkles',
  order: 30,
  component: AiPage,
};

export default mod;
