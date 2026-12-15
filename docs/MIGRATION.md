# 换机 / 演示 / 迁移说明（OnePage）

> 适用版本：0.2.x（Windows x64）
> 本文只讲「数据怎么跟着人走」，不讲云端同步——云端主机是后续阶段，见文末。

## 一、数据当前存在哪

| 内容 | 位置 |
|---|---|
| 任务 / 课表 / 考试 / 设置 | `%APPDATA%\com.team.studentworkbench\sw.db`（SQLite，WAL） |
| 数据库日志 | 同目录 `sw.db-wal` / `sw.db-shm`（不能单独拷走） |
| 每日自动备份（7 份） | `文档\StudentWorkbenchBackup\auto-YYYY-MM-DD.db` |
| 恢复前预备份 | 同上 `pre-restore-*.db` |
| WebView2 缓存 | `%LOCALAPPDATA%\com.team.studentworkbench\EBWebView`（可删，不含业务数据） |
| 崩溃日志 | `%TEMP%\onepage-crash.log` |
| AI API Key | Windows 凭据管理器，service `StudentWorkbench`（**不随任何迁移包**） |

**结论**：应用是单机离线架构；换机器必须显式迁移数据。

---

## 二、路径 A：应用内 JSON（推荐日常使用、跨版本）

适合：换电脑、重装系统、把数据交给另一台机器继续用。

1. 旧机器：`设置 → 数据 → 导出全量 JSON…`，得到 `sw-backup-YYYY-MM-DD.json`。
   - 默认排除 AI Key 等敏感设置；
   - 文件里带 `schemaVersion` 与 `rowCounts`（每表行数）。
2. 新机器：安装并启动一次（让迁移建库）。
3. `设置 → 数据 → 从 JSON 导入…`，选择该文件。
   - **导入前会自动把当前数据写到** `%APPDATA%\com.team.studentworkbench\pre-import-<时间>.json`；
   - 写不成功会中止导入（不会出现「清空了却没有回滚点」）。
4. 看提示：
   - 「与备份记录逐表一致」= 行数校验通过；
   - 「行数不一致」= 会列出表名与期望/实写，用 pre-import 文件回滚；
   - 旧版本备份没有 rowCounts 时提示「未逐表校验」，仍可导入。
5. 刷新页面后生效。

> 注意：导入是 **replace 模式**（先清空业务表再写入），不是合并；两张机器都有数据时，先各自导出，选定一份为准。

---

## 三、路径 B：文件级迁移包（整机迁移 / 演示机预置）

适合：不想开应用操作、需要整库搬运、演示机预置数据。

### 导出（旧机器，应用必须关闭）

```powershell
powershell -ExecutionPolicy Bypass -File scripts/migrate-export.ps1
```

产出 `release-out\migration\OnePage-Migration-<时间>.zip`，内含：

- `sw.db`（已 `wal_checkpoint(TRUNCATE)`，单文件自包含）
- `manifest.json`（schemaVersion、每表行数、dbSha256、源机器/用户）

### 导入（新机器，应用必须关闭）

```powershell
powershell -ExecutionPolicy Bypass -File scripts/migrate-import.ps1 -ZipPath .\OnePage-Migration-xxxx.zip
```

脚本会：

1. 校验迁移包的 sha256 与行数；
2. 把目标机器现有数据目录整体复制到 `<数据目录>.pre-migrate-<时间>`（不删除）；
3. 放置新库，并删除旧的 `-wal` / `-shm`；
4. 落盘后再次校验。

失败时旧数据仍在 `.pre-migrate-*` 目录里，可直接改名回滚。

---

## 四、路径 C：演示包（答辩/演示不依赖本机）

```powershell
powershell -ExecutionPolicy Bypass -File scripts/make-demo-kit.ps1
```

产出 `release-out\demo-kit\OnePage-Demo-Kit-<时间>.zip`，内含：

- 安装包
- `演示数据\sw.db`（**相对今天**生成的 30 任务 / 10 课程 / 1 学期，已标记引导完成）
- `启动说明.md`、`演示检查清单.md`、`manifest.json`

演示机步骤（10 分钟）：

1. 安装 → 先不要启动；
2. 把 `演示数据\sw.db` 复制到 `%APPDATA%\com.team.studentworkbench\sw.db`（旧库先改名备份）；
3. 启动，确认工作台「命中 30 条」；
4. OCR 已随安装包内置（安装后约 88 MB，含 `tesseract.exe` 与 `tessdata`），无需额外放置；
5. 需要 AI：现场填 Key，或准备离线录屏。

本机自检（隔离真实数据，不污染）：

```powershell
powershell -ExecutionPolicy Bypass -File scripts/verify-demo-kit.ps1
powershell -ExecutionPolicy Bypass -File scripts/verify-demo-kit.ps1 -Restore
```

---

## 五、哪些东西不跟着走

| 内容 | 原因 | 到新机器怎么办 |
|---|---|---|
| AI API Key | Windows 凭据管理器按设备/用户绑定 | 设置 → AI 重新填 |
| WebView2 缓存 | 渲染缓存，非业务数据 | 自动重建 |
| 自动备份目录 | 文档目录下的历史备份 | 按需复制 `auto-*.db` |
| `pre-import-*.json` | 导入前快照，仅本机排障用 | 不需要 |

---

## 六、常见失败排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `导入失败：Command plugin:fs\|write_text_file not allowed by ACL` | capabilities 未授予写权限 | 本项目 0.2.x 已加 `fs:allow-write-text-file`（scope 限应用数据目录）；旧包需升级 |
| `forbidden path: ...` | fs scope 只允许应用数据目录 | 把文件放到 `%APPDATA%\com.team.studentworkbench\` 下，或在应用内用文件选择器选 |
| 迁移后少了最近几条 | 导出时应用在运行、WAL 未合并 | 必须关闭应用再 `migrate-export.ps1`；脚本会拒绝运行中导出 |
| `manifest` 读取报 BOM 错 | PowerShell 5.1 的 UTF8 带 BOM | 本仓库脚本已改为无 BOM 写入；外部工具用 `utf-8-sig` 读 |
| 演示首屏弹向导 | 演示库没有 `ui.onboarding.done=1` | 用 `make-demo-kit.ps1` 重新生成（会自动写入） |
| SmartScreen 拦截安装 | 未签名 | 「更多信息 → 仍要运行」 |

---

## 七、后续：云端主机（尚未实现）

用户计划后续租云主机维护数据。当前**没有任何云同步代码**，因此：

- 现在不做账号、同步协议、冲突解决、服务端部署；
- 迁移能力（JSON 迁移包 / 文件级迁移包）是云端阶段的基础：同步失败时仍可用它兜底；
- 云端阶段开工前需要确认：托管方式（自建/Supabase）、是否多用户、数据加密、合规与备份策略。