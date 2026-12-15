# 主题 CSS 变量契约 v1（白灰基调 + CherryStudio 兼容）

> 实现者：zfk。所有人写样式只用本文件变量，不写死颜色。
> 默认主题：白灰（浅色）；深色主题预留同组变量，v1.0a 不实现。

## 变量清单

| 变量 | 用途 | 默认值 |
|---|---|---|
| --app-bg | 应用背景 | #f7f7f8 |
| --app-surface | 卡片/面板 | #ffffff |
| --app-surface-2 | 次级面板 | #f2f2f3 |
| --app-text | 主文字 | #1f2328 |
| --app-text-muted | 次要文字 | #6b7280 |
| --app-border | 边框 | #e5e7eb |
| --app-primary | 主色 | #4b5563 |
| --app-primary-hover | 主色悬停 | #374151 |
| --app-danger | 危险/逾期 | #dc2626 |
| --app-warning | 警告 | #d97706 |
| --app-success | 成功 | #16a34a |
| --app-radius-sm | 小圆角 | 4px |
| --app-radius-md | 中圆角 | 8px |
| --app-radius-lg | 大圆角 | 12px |
| --app-shadow-sm | 小阴影 | 0 1px 2px rgba(0,0,0,0.06) |
| --app-shadow-md | 中阴影 | 0 4px 16px rgba(0,0,0,0.08) |

任务类型颜色使用行内变量 --task-type-color（数据驱动），不写进主题。

## CherryStudio 兼容规则

1. 用户可导入一份 CSS 文本（≤200KB），覆盖上述变量与少量选择器；
2. 安全过滤（必须实现）：拒绝 @import、url(（含 http/https）、expression(、javascript:、behavior:、-moz-binding；发现即拒绝整份文件并提示；
3. 入口：设置 → 外观 → 自定义 CSS（导入、预览、恢复默认）；
4. 存储：settings 表 key = theme.customCss，启动时注入；
5. 恢复默认：清除该设置并刷新样式；
6. 切换主题不重载应用；预览只在设置页内生效。

## 使用约定

- 组件样式统一：color: var(--app-text)、background: var(--app-surface)。
- 禁止写死 #fff、#000、rgb()（任务类型语义色除外）。
- 深色主题后续只改 tokens 值，不改组件代码。
