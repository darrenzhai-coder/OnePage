import { lazy } from 'react';
import type { ModuleDefinition } from '@contracts/types';

// P2：页面懒加载，入口仅留元数据
const ExamplePage = lazy(() => import('./ExamplePage'));

const moduleDef: ModuleDefinition = {
  id: 'example',
  name: '模块示例',
  icon: 'LayoutGrid',
  order: 90,
  permissions: ['task:read'],
  component: ExamplePage,
};

export default moduleDef;