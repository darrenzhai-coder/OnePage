import { lazy } from 'react';
import type { ModuleDefinition } from '@contracts/types';

// P2：页面组件懒加载——入口仅留元数据，点击导航时才加载页面 chunk
const TaskListPage = lazy(() => import('./TaskListPage'));

// 任务模块入口（A3 / hhy）
// 外壳用 import.meta.glob 自动发现本文件，无需修改中央注册表。
const moduleDef: ModuleDefinition = {
  id: 'task',
  name: '任务',
  icon: 'ListChecks',
  order: 20,
  route: '/task',
  permissions: ['task:read', 'task:write', 'semester:read'],
  component: TaskListPage,
};

export default moduleDef;
