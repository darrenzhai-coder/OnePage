import type { ModuleDefinition } from '@contracts/types';
import SettingsPage from './SettingsPage';

const moduleDef: ModuleDefinition = {
  id: 'settings',
  name: '设置',
  icon: 'Settings',
  order: 100,
  permissions: ['settings:write'],
  component: SettingsPage,
};

export default moduleDef;
