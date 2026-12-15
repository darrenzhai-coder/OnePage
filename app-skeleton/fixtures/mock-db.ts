// fixtures/mock-db.ts —— mock 数据入口（A1 / hhy）
//
// 任务书 A1 交付清单里点名的文件名是 `fixtures/mock-db.ts`，而实际数据定义在
// `fixtures/demo-data.ts`（同时被 seed、压测、单测复用）。这里做一个薄入口，
// 两者都指向同一份数据，避免出现「按清单找不到文件」或「两份 mock 数据漂移」。
//
// 用法：
//   import { mockDb, buildMockDataset } from '@/../fixtures/mock-db';
//   VITE_USE_MOCK=1 启动应用时无需手动调用，甘特首次加载会调用 seedDemoData 灌库。

export {
  DEMO_SEMESTER,
  DEMO_SEMESTER_ID,
  DEMO_TASK_TYPES,
  DEMO_COURSES,
  DEMO_TASKS,
  DEMO_DEPENDENCIES,
  mkTask,
  buildMockDataset,
  buildLargeDataset,
} from './demo-data.ts';

import { buildMockDataset } from './demo-data.ts';

/**
 * 一套完整的假数据（不落库），供「纯 UI 开发 / 组件预览 / Storybook 式调试」使用。
 * 与 DB 里的结构一致：semesters / taskTypes / courses / tasks / dependencies。
 */
export const mockDb = buildMockDataset();
