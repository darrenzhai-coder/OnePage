# 页面模块入口契约 v1（ModuleDefinition）

> 每个页面模块在 src/modules/模块名/index.ts（或 .tsx）默认导出 ModuleDefinition。
> 外壳用 import.meta.glob 自动发现，任何人不得修改中央注册文件。

## 类型（见 contracts/types.ts）

    export interface ModuleDefinition {
      id: string;          // 全局唯一，kebab-case，如 gantt
      name: string;        // 导航显示名
      icon?: string;       // lucide 图标名，可选
      order?: number;      // 导航排序，越小越靠前
      route?: string;      // 可选，缺省为 / 加 id
      permissions?: ModulePermission[];
      component: React.ComponentType;
    }

## 示例（src/modules/example/index.tsx）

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

## 规则

1. 模块只能 import：@contracts/types、src/shared、自己目录、hhy 的 src/lib/db（通过 repository）。
2. 禁止模块互相 import 内部实现；跨模块协作走共享类型、事件或外壳插槽。
3. 模块自己的样式、组件、测试都放在自己目录内。
4. 目录名等于模块 id；不得出现同名模块。
5. 新增 npm 依赖需周会申请，批准后由整合者统一加入 package.json。

## 自动注册（外壳实现，zfk）

外壳使用 import.meta.glob('../modules/*/index.{ts,tsx}', { eager: true }) 扫描，逐个读取 default 导出并注册路由与导航；id 重复或 component 缺失时开发模式直接报错。
