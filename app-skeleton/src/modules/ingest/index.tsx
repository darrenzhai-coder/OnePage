import { lazy } from 'react';
import type { ModuleDefinition } from '@contracts/types';

// P2：页面懒加载，入口仅留元数据
const IngestPage = lazy(() => import('./IngestPage'));

// 模块入口：目录名 = 模块 id，外壳用 import.meta.glob 自动发现。
const moduleDef: ModuleDefinition = {
  id: 'ingest',
  name: '智能摄入',
  icon: 'ScanText',
  order: 30,
  permissions: ['task:read', 'task:write', 'course:read'],
  component: IngestPage,
};

export default moduleDef;
