# B1 快速录入 · src/modules/quick-capture

## 职责

任意窗口按 `Ctrl+Shift+N` 唤起小窗 → 一行输入 → 回车落库（目标 ≤30 秒）。
外加「剪贴板文本一键转任务草稿」。

## 关键文件

| 文件 | 作用 |
|---|---|
| `index.tsx` | 模块入口，默认导出 `ModuleDefinition`（id=`quick-capture`, order=10） |
| `QuickCapturePage.tsx` | 主窗页面：热键卡片 + 录入面板 + 接入状态 |
| `QuickCapturePanel.tsx` | 录入面板；`compact` 模式即独立小窗内容 |
| `QuickCaptureWindow.tsx` | 独立小窗挂载点，识别 `?window=quick-capture` |
| `parse-quick-input.ts` | 解析内核（纯函数）：日期/时间/标题清洗 |
| `hotkey.ts` | 热键封装：组合键规范化、错误翻译、改键、持久化 |
| `clipboard.ts` | 剪贴板读取（Tauri 插件 / 浏览器降级） |
| `task-repo-port.ts` / `mock-task-repo.ts` | 我需要的仓库端口 + 假实现 |

## 接入方式

1. 外壳用 `import.meta.glob('../modules/*/index.{ts,tsx}')` 自动发现，**不需要改中央注册文件**。
2. 独立小窗：`open_quick_capture` 打开 `index.html?window=quick-capture`，根节点渲染 `QuickCaptureWindow`。
3. 数据层：把 `mock-task-repo.ts` 换成 hhy 的 `TaskRepo`，UI 不用改（只依赖 `task-repo-port.ts` 的接口）。

## 依赖的外部接口（未到位时已降级）

| 依赖 | 缺了会怎样 | 现状 |
|---|---|---|
| `register_shortcut` / `unregister_shortcut` | 热键注册失败，页面显示「等 zfk 实现 register_shortcut」，**录入框照常可用** | 契约标注 TODO |
| `open_quick_capture` + 第二窗口 capabilities | 没有独立小窗，只能主窗录入 | 契约标注 TODO |
| `clipboard-manager:allow-read-text` | 点「粘贴剪贴板」会提示权限不足 | 插件默认零授权，见申请单 A4 |
| `TaskRepo.create` | 用本地 mock 落库 | 等 hhy 的 A1 |

## 自测

```powershell
pnpm test src/modules/quick-capture
```

覆盖：解析内核 21 项 + 热键封装 14 项。
