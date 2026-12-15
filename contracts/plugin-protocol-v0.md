# 第三方插件协议 v0（预留，v1.0a 不开放加载）

> 目标：用户后续可按本协议用 AI 辅助写出自己的功能插件，挂到应用里。
> v1.0a 只实现：manifest 校验 + iframe 宿主壳 + mock 示例；外部插件加载开关默认关闭。

## manifest（plugin.json）

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| id | string | 是 | 全局唯一，反向域名风格 |
| name | string | 是 | 显示名 |
| version | string | 是 | semver |
| apiVersion | '0.1' | 是 | 协议版本 |
| icon | string | 否 | 图标（内置资源名或 data URI） |
| entry | string | 是 | 入口 HTML（相对插件包路径） |
| defaultSize | {w,h} | 否 | 默认卡片尺寸 |
| configSchema | object | 否 | JSON Schema，宿主生成配置表单 |
| permissions | string[] | 是 | 见权限表 |
| networkAllowed | false | 是 | v0 固定 false（插件不得联网） |
| author | string | 否 | 作者 |

## 权限（白名单）

| 权限 | 数据 API |
|---|---|
| task:read | getTasks(filter) |
| task:write | createTask(input)、updateTask(id, patch) |
| semester:read | getSemesters()、getCourses() |
| course:read | getCourses() |
| stats:read | getStats(range) |
| settings:write | setSetting(key, value)（仅插件命名空间） |

## 宿主与插件消息（postMessage）

- 宿主到插件：{type:'init', payload:{theme, locale, size}}；{type:'theme', payload:{tokens}}；{type:'data', payload:{requestId, data}}；{type:'error', payload:{message}}
- 插件到宿主：{type:'ready'}；{type:'request', payload:{requestId, api, args}}；{type:'setSize', payload:{w,h}}；{type:'notify', payload:{level, message}}

## 安全规则

1. iframe 沙箱：sandbox = allow-scripts，不加 allow-same-origin；
2. CSP 禁止外网请求；插件代码不得访问 Tauri API；
3. 所有数据访问经宿主白名单校验，越权请求返回 error；
4. 插件只能声明 manifest 中的权限，宿主 UI 显示权限清单供用户确认；
5. v1.0a 不实现插件安装/下载，仅保留协议与 mock 宿主；
6. 后续开放时补：签名校验、版本兼容、卸载清理。

## 示例（mock）

宿主内置 plugins/mock-hello/manifest.json 与 index.html，演示：读取任务数 → 卡片显示 → 点击创建一条示例任务（需 task:write 权限）。
