import type { ModuleDefinition } from '@contracts/types';
import ExamplePage from './ExamplePage';

const moduleDef: ModuleDefinition = {
  id: 'example',
  name: '模块示例',
  icon: 'LayoutGrid',
  order: 90,
  permissions: ['task:read'],
  component: ExamplePage,
};

export default moduleDef;