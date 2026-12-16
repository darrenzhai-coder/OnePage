import { lazy } from 'react';
import type { ModuleDefinition } from '@contracts/types';

// P2：页面懒加载，入口仅留元数据
const QuickCapturePage = lazy(() => import('./QuickCapturePage'));

// 模块入口：外壳用 import.meta.glob 自动发现，不需要任何人改中央注册文件。
const moduleDef: ModuleDefinition = {
  id: 'quick-capture',
  name: '快速录入',
  icon: 'Zap',
  order: 10,
  permissions: ['task:read', 'task:write'],
  component: QuickCapturePage,
};

export default moduleDef;
