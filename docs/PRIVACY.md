# 隐私声明 · OnePage 0.2.0

**一句话：本地优先。除你主动配置的 AI 服务外，本软件不向任何服务器发送数据。**

## 1. 数据存放位置（全部在本机）

| 数据 | 路径 | 说明 |
|---|---|---|
| 任务 / 课表 / 考试 / 设置 / 快照 | `%APPDATA%\com.team.studentworkbench\sw.db` | SQLite 单库，WAL 模式 |
| 数据库日志 | 同目录 `sw.db-wal` / `sw.db-shm` | 随库存在，便于崩溃恢复 |
| 备份副本 | `%USERPROFILE%\Documents\StudentWorkbenchBackup\` | `db_backup` 与恢复前预备份 |
| WebView 缓存 | `%LOCALAPPDATA%\com.team.studentworkbench\EBWebView` | 渲染层缓存，可安全删除 |
| 崩溃日志 | `%TEMP%\onepage-crash.log` | 仅本地，供排障 |
| AI API Key | Windows 凭据管理器，service = `StudentWorkbench` | 不落明文文件 |

## 2. 网络行为

- **默认零外发**：应用启动、日常使用（任务、课表、考试、统计、甘特图、OCR）均不联网。
- **OCR 本地执行**：调用随安装包分发的 `tesseract.exe`，截图不会上传。
- **AI 功能（你主动触发才联网）**：请求发送到你在设置中填写的服务地址（默认 `https://api.deepseek.com/v1`）。
  发送内容 = 你的提问 + 你选择的上下文（如任务标题/课表文本）；不发送数据库文件、不发送身份信息。
  Key 由你在本机填写，仅用于向该服务商鉴权；本软件不代收、不中转、不上报。
- **更新检测**：本版不提供自动更新（见 `docs/RELEASE-NOTES-0.2.0.md`），也不会发起任何版本检查请求。

## 3. 不收集的内容

- 不收集账号、手机号、设备指纹、崩溃统计、使用埋点。
- 无遥测、无广告 SDK、无第三方分析服务。

## 4. 用户控制

- 卸载时可选保留或删除全部用户数据（`docs/EULA.md` §2）。
- 手动删除数据：退出应用后删除 `%APPDATA%\com.team.studentworkbench` 与
  `%LOCALAPPDATA%\com.team.studentworkbench` 即可。
- 撤销 AI Key：设置页清空，或在「凭据管理器 → Windows 凭据 → StudentWorkbench」中删除。

## 5. 儿童与敏感信息

- 本软件面向大学生个人使用；请勿在任务内容中填写身份证号、银行卡号等敏感信息。
- 若你在任务/备注中写入他人信息，责任由你承担。

## 6. 变更

- 本声明随版本更新；重大变更会在发布说明中单独列出。

版本：0.2.0 ｜ 生效日期：2026-10-23
