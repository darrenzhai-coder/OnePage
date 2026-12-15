# 接口契约 v1（冻结版）

> 项目：大学生任务工作台（Tauri 2 + React + TS + SQLite）
> 状态：v1.0 冻结（对应规格说明书 v0.5.1）；适用于 v1.0a（4 人离线并行开发）。
> 冻结后任何人不得私改；改动走「变更申请」。

## 文件索引

| 文件 | 内容 | 谁维护 |
|---|---|---|
| contracts/types.ts | 共享 TypeScript 类型（唯一真相源） | 主控（冻结） |
| contracts/db-schema.sql | 数据库权威 DDL | hhy（契约变更后同步） |
| contracts/migrations/001_init.sql | 首次建库脚本（骨架引用） | hhy |
| contracts/ipc-commands.md | Rust 命令清单与错误约定 | zfk |
| contracts/module-entry.md | 页面模块入口 ModuleDefinition 规范 | 主控（冻结） |
| contracts/css-tokens.md | 主题 CSS 变量与自定义 CSS 安全规则 | zfk + 主控 |
| contracts/tokens.css | 主题变量默认实现（骨架复制） | zfk |
| contracts/plugin-protocol-v0.md | 第三方插件 manifest 与数据桥协议 | 主控（冻结） |

## 冻结与变更规则

1. 本目录由主控维护，其他人只能读、不能改。
2. 需要改共享类型/表结构/命令时，提交「变更申请」：改什么、为什么、影响谁、兼容方案。
3. 批准后由主控统一修改并升版本（v1.0 到 v1.1），群里发变更通告。
4. 未批准的私改会在整合时被拒绝（整合者以 contracts 为准做 diff）。

## 使用约定

- 前端通过路径别名 @contracts/types 引用共享类型（tsconfig 与 vite 已配置）。
- 数据库 SQL 只允许出现在 src/lib/db/（hhy 独占）；其他模块只调用 repository。
- 原生命令只由 zfk 在 src-tauri/ 实现；其他人按 ipc-commands.md 调用，不碰 Rust。
- 页面模块只通过 src/modules/模块名/index.ts 注册，外壳用 import.meta.glob 自动发现。
- 主题只用 contracts/tokens.css 中的变量名；自定义 CSS 只允许覆盖这些变量与选择器。