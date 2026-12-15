import type { ModuleDefinition } from '@contracts/types';
import QuickCapturePage from './QuickCapturePage';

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
