import { lazy } from 'react';
import type { ModuleDefinition } from '@contracts/types';

// P2：页面懒加载，入口仅留元数据
const SemesterPage = lazy(() => import('./SemesterPage'));

// 模块入口：id 必须与契约里的模块 id 一致，目录名与 id 同名。
const moduleDef: ModuleDefinition = {
  id: 'semester',
  name: '学期与课表',
  icon: 'CalendarDays',
  order: 20,
  permissions: ['semester:read', 'course:read', 'task:read', 'task:write'],
  component: SemesterPage,
};

export default moduleDef;
