// 模块元信息（与 ModuleDefinition 契约保持一致；抽成纯数据便于单测检查 id/权限/顺序）。
import type { ModuleDefinition, ModulePermission } from '@contracts/types';

export const STATS_MODULE_ID = 'stats';
export const STATS_MODULE_NAME = '统计与回顾';
export const STATS_MODULE_ICON = 'BarChart3';
export const STATS_MODULE_ORDER = 60;
export const STATS_MODULE_ROUTE = '/stats';
export const STATS_MODULE_PERMISSIONS: readonly ModulePermission[] = ['stats:read', 'task:read'];

export function createStatsModuleDefinition(
  component: ModuleDefinition['component'],
): ModuleDefinition {
  return {
    id: STATS_MODULE_ID,
    name: STATS_MODULE_NAME,
    icon: STATS_MODULE_ICON,
    order: STATS_MODULE_ORDER,
    route: STATS_MODULE_ROUTE,
    permissions: [...STATS_MODULE_PERMISSIONS],
    component,
  };
}
