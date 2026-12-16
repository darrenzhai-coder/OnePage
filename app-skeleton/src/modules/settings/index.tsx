import { lazy } from 'react';
import type { ModuleDefinition } from '@contracts/types';

// P2：页面懒加载，入口仅留元数据
const SettingsPage = lazy(() => import('./SettingsPage'));

const moduleDef: ModuleDefinition = {
  id: 'settings',
  name: '设置',
  icon: 'Settings',
  order: 100,
  permissions: ['settings:write'],
  component: SettingsPage,
};

export default moduleDef;
