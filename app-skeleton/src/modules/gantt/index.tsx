import type { ModuleDefinition } from '@contracts/types';
import GanttPage from './GanttPage';

// 甘特主页模块入口（A2 / hhy）
// 外壳用 import.meta.glob 自动发现本文件，无需修改中央注册表。
const moduleDef: ModuleDefinition = {
  id: 'gantt',
  name: '甘特',
  icon: 'GanttChartSquare',
  order: 10,
  route: '/gantt',
  permissions: ['task:read', 'task:write'],
  component: GanttPage,
};

export default moduleDef;
