# 骨架冒烟清单（每人环境验收必做）

在 app-skeleton 下执行 pnpm tauri dev，窗口出现后逐项检查：

- [ ] 窗口正常显示，无白屏；
- [ ] 左侧导航出现「模块示例」；
- [ ] 侧栏 ping 显示 pong（前端与 Rust 命令连通）；
- [ ] 点击「读取 schema 版本」显示 1（SQLite 迁移生效）；
- [ ] 关闭窗口进程正常退出；
- [ ] 控制台无红色报错（Rust 与 DevTools 都看）。

进阶（按角色）：

- zfk：托盘图标、系统通知、全局热键注册、OCR sidecar 占位命令（预期返回 OCR_NOT_IMPLEMENTED）；
- hhy：数据库文件位置、schema_version 表存在；
- jcy：dialog 打开文件、剪贴板读取（插件已注册）；
- szh：pnpm build 成功、pnpm tauri build 能出包（图标补齐后）。

冒烟失败处理：保留完整报错与截图，发到群里，注明操作系统版本与命令；不要私自改共享文件。