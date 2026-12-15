// 模块自动注册（契约 module-entry.md）：
// 扫描 src/modules/*/index.{ts,tsx} 的 default 导出；开发模式下对重复 id / 缺组件直接报错。

import type { ModuleDefinition } from '@contracts/types';

const modules = import.meta.glob<{ default: ModuleDefinition }>('../modules/*/index.{ts,tsx}', {
  eager: true,
});

function collect(): ModuleDefinition[] {
  const list: ModuleDefinition[] = [];
  const seen = new Map<string, string>();

  for (const [path, mod] of Object.entries(modules)) {
    const def = mod?.default;
    if (!def || !def.id || !def.component) {
      if (import.meta.env.DEV) {
        // 契约：component 缺失时开发模式直接报错
        throw new Error(`[module-registry] 模块导出非法：${path}（缺 id 或 component）`);
      }
      continue;
    }
    // 示例模块仅供开发参照，生产构建不注册（不进导航）
    if (def.id === 'example' && import.meta.env.PROD) {
      continue;
    }
    if (seen.has(def.id)) {
      if (import.meta.env.DEV) {
        throw new Error(
          `[module-registry] 模块 id 重复：「${def.id}」（${seen.get(def.id)} 与 ${path}）`,
        );
      }
      continue;
    }
    seen.set(def.id, path);
    list.push(def);
  }
  return list.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export const moduleRegistry: ModuleDefinition[] = collect();
