// 统计模块入口：外壳通过 import.meta.glob 自动发现，无需改中央注册文件。
import { lazy } from 'react';
import { createStatsModuleDefinition } from './module-definition';

// P2：页面懒加载，入口仅留元数据
const statsModule = createStatsModuleDefinition(lazy(() => import('./StatsPage')));

export default statsModule;
