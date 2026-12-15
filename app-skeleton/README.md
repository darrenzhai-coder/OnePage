# 骨架工程说明（app-skeleton）

> 这是 v1.0a 的统一骨架，由主控维护；4 人各自解压使用，不要改共享契约。

## 快速开始

1. 把 app-skeleton 整个目录复制为你的本地工程（或直接在此工作，离线交付时只打包你拥有的目录）；
2. 运行环境检查脚本（见 ../scripts/check-env.ps1）；
3. pnpm install；
4. pnpm tauri dev（首次会编译 Rust，约 3~10 分钟）；
5. 窗口出现后，左侧应看到「模块示例」，点击「读取 schema 版本」应显示 1；侧栏 ping 显示 pong。

## 骨架已验证/未验证

- 已验证（生成时）：目录结构、契约类型、迁移 SQL、命令接口签名；
- 未验证：依赖安装与 Rust 编译（需在你的开发机执行）；若报错，把完整错误发群里，由 zfk/主控 24 小时内修。

## 目录说明

- src/app/registry.ts：模块自动注册（不要改）；
- src/modules/example：模块模板，复制后改名即可；
- src/lib/db/index.ts：数据层入口（hhy 会替换为完整 repository）；
- src-tauri：Rust 薄壳（zfk 独占）；
- db/migrations：数据库迁移 SQL（hhy 维护，zfk 注册）；
- ../contracts：接口契约（冻结）。

## 常用命令

- pnpm dev：只起前端（无原生能力，浏览器调试用）；
- pnpm tauri dev：完整桌面开发；
- pnpm build：类型检查 + 前端构建；
- pnpm tauri build：生成 NSIS 安装包（需图标齐全）。