# RELEASE-CONTRACT · 命名与标识冻结契约

> 本文件是发布基线的一部分。凡涉及下列字段的改动，必须在 PR/提交说明中引用本文件对应条目，
> 并给出「旧值 → 新值 + 迁移方案 + 实测证据」。

## 1. 冻结项 · identifier = `com.team.studentworkbench`

**不得修改。** 该值不是展示用标签，而是本应用的「数据主键」：它在下列 7 处产生持久化副作用，
改动等价于更换数据主键，会造成**已装用户的数据在新目录下不可见**（等同于用户视角的数据丢失）。

| # | 依赖位置 | 具体路径/机制 | 改 identifier 的后果 |
|---|---|---|---|
| ① | 数据库目录 | `%APPDATA%\com.team.studentworkbench\sw.db`（`app_config_dir`） | 新版本读新目录 → 空库；旧 sw.db 仍在旧目录，用户看不到自己的任务/课表/考试 |
| ② | WebView2 用户数据目录 | `%LOCALAPPDATA%\com.team.studentworkbench\EBWebView` | 需重新初始化 WebView2；旧目录残留锁文件还可能触发 0x800700AA 启动失败 |
| ③ | 日志目录 | `app_log_dir` = `%LOCALAPPDATA%\com.team.studentworkbench\logs` | 历史日志断裂，排障时找不到上一版本记录 |
| ④ | NSIS 升级识别 | 安装器以 identifier 作为产品注册键 | 旧版本不会被识别为「同一产品」，升级变成并装，出现两套程序、两个数据目录 |
| ⑤ | 单实例互斥 | Tauri 单实例插件以 identifier 生成互斥名 | 新旧版本互不互斥 → 双开双写同一份数据（或各写各的，数据分叉） |
| ⑥ | 通知 AUMID | Windows 通知以 identifier 注册应用标识 | 已授权通知失效，需用户重新授权；历史通知归属丢失 |
| ⑦ | 开机自启 | 注册表 `HKCU\...\Run` 下以 identifier 命名的值 | 自启项指向旧产品，更新后不自启或重复自启 |

**结论：identifier 保持 `com.team.studentworkbench` 不变。** 任何「统一命名」需求只在展示层收敛（见 §2）。

## 2. 收敛项 · 展示层必须统一

| 字段 | 统一值 | 落点 | 校验方式 |
|---|---|---|---|
| productName | `OnePage` | `app-skeleton/src-tauri/tauri.conf.json` | `grep '"productName"'` → `"OnePage"` |
| 窗口标题 | `寸页流年 · OnePage` | `tauri.conf.json` → `app.windows[0].title` | 运行后窗口标题实测 |
| 安装包文件名 | `OnePage_<version>_x64-setup.exe` | Tauri NSIS 默认命名 `{productName}_{version}_{arch}-setup.exe` | 构建产物文件名 + sha256 |
| 开始菜单名 | `OnePage` | NSIS 由 productName 生成 | 开始菜单截图 |
| 卸载列表名 | `OnePage` | NSIS 由 productName 生成 | 「应用和功能」截图 |

版本：`0.2.0`，三处同步 —— `tauri.conf.json` / `app-skeleton/package.json` / `app-skeleton/src-tauri/Cargo.toml`。

## 3. 保持项 · mainBinaryName = `student-workbench`

**显式写入 `tauri.conf.json` 的 `mainBinaryName`，值保持 `student-workbench`。**

理由（改动收益低、风险中等）：
- `启动应用.cmd` 有 4 处硬编码该文件名（第 6、7、9、43 行：release 路径、debug 路径、两处 tasklist 匹配）；
- scripts/build-release.ps1 的产物搬运、交付清单、排障文档均按该名；
- sidecar 命名 `binaries/tesseract-x86_64-pc-windows-msvc.exe` 与之同目录约定；
- 用户可见的位置（窗口标题、开始菜单、安装包、卸载列表）已由 productName 覆盖，改名无感知收益。

## 4. 连带必检 · 硬编码与 identifier 的一致性（否则静默失效）

| 文件:行 | 内容 | 与 identifier 关系 | 结论 |
|---|---|---|---|
| `scripts/check-db-heartbeat.py:13` | `APP_DIR = os.path.join(os.environ["APPDATA"], "com.team.studentworkbench")` | 必须等于 identifier | 一致；若 identifier 变更而未同步，启动自检会判定「坏产物」并退出 |
| `scripts/seed-demo.ps1:37` | `-DbPath "$env:APPDATA\com.team.studentworkbench\sw.db"` | 必须等于 identifier | 一致；否则演示数据写进不存在的库 |
| `app-skeleton/src-tauri/src/commands.rs:599` | `const SECRET_SERVICE: &str = "StudentWorkbench";` | 凭据管理器 service 名，**故意不等于 identifier** | 保持；它绑定用户已存的 AI Key，改名会导致旧 Key 读不到（表现为「AI 功能突然要重新填 Key」） |

## 5. 版本与迁移映射

### 5.1 app 版本 → schema_version

| app 版本 | schema_version（迁移） | 说明 |
|---|---|---|
| 0.1.0 | 4 | 阶段 1 基线（迁移 001-004） |
| 0.2.0 | 4 | 本契约生效版本，无新增迁移；升级不触碰数据 |

### 5.2 schema_version → app 版本（反向映射，P3-7）

用于回答「拿到一个 `sw.db`，它属于哪个 app 版本」。`_sqlx_migrations` 的最大 `version` 即 schema_version。

| schema_version | 迁移脚本 | 首次随哪个 app 版本发布 | 证据（`git log --diff-filter=A`） |
|---|---|---|---|
| 1 | `001_init.sql` | 0.1.0 | 随初始提交 `7c91178` 入库 |
| 2 | `002_urgency_snapshots.sql` | 0.1.0 | 随初始提交 `7c91178` 入库 |
| 3 | `003_exams.sql` | 0.1.0 | 随初始提交 `7c91178` 入库 |
| 4 | `004_default_task_type.sql` | 0.1.0 | `24c007d`（2026-10-22，阶段 1 的 T5 修复） |

> **口径说明（P3-7 验收与本表不一致处）**：P3-7 验收文字要求「至少含 v3→0.1.x、v4→0.2.x 两行」。
> 但仓库事实是 **v3 与 v4 都在 0.1.0 就已经存在**：003 随初始提交入库，004 是阶段 1 的 T5 修复
> （`24c007d`，提交早于 0.2.0 命名收敛 `0f2ec6e`），0.2.0 没有新增迁移。
> 因此上表按**事实**记录，不按验收文字的假设记录；`0.2.0 ↔ schema 4` 的结论不变，
> 变的只是「v4 的引入版本」这一归属。若后续新增迁移 005，则应为 `v5 → 0.3.x`。

> 后续版本在此表追加；schema_version 只增不减，回滚到低版本 app 时不保证可读高版本库。

## 6. 变更流程

1. 改 identifier / mainBinaryName / productName 前，先在本文件登记「旧值 → 新值」；
2. identifier 变更必须同时交付：旧目录探测与用户确认导入（禁止静默迁移）、三处硬编码同步、
   凭据 service 回退读取、新旧版本共存处理、一次「旧库 N 条 → 新库 N 条」实测；
3. 缺任一项即视为未通过，发布说明中必须写明「identifier 未修改」。
