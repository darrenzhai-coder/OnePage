# 第 1 阶段｜48 小时止血计划（v4 · 验收标准对齐版）

> 执行依据：[.trae/rules/project_rules.md](../rules/project_rules.md) + 用户《48 小时阶段的验收标准》
> 验收三问：① 炸了能否知道为什么（可诊断）② 炸了能否退回去（可回滚）③ 换台机器能否复现（可复现）
> 任务编号与验收标准对齐：**T1=BUG-012、T2=git、T3=db_backup、T4=db_restore、T5=迁移 004**；OCR verify 为独立门禁交付物。

---

## 〇、与 v3 的差异（用户验收标准驱动的修正）

| 修正 | 内容 |
|---|---|
| 砍任务 | v3 任务 7（ocr-client 注释）**砍掉**，降级为 PHASE1-REPORT 未做清单条目 |
| 更名 | `fetch-ocr-runtime.ps1` → **`scripts/verify-ocr-runtime.ps1`**，-Verify 为主功能 |
| 加固 4.2 | db_restore 校验从「仅 16 字节头」升级为「头 + `PRAGMA quick_check`」双闸（拦截头对内容坏的截断文件） |
| 加固 4.4 | apply_pending_restore 中 wal/shm 删除**禁止 `let _ =` 吞错**，改显式 `match` + `eprintln!` 暴露 |
| 统一落盘 | panic 与 Err 分支统一写 `%TEMP%\onepage-crash.log`（对齐 T1.5 判定口径） |
| P.3 口径 | `git diff --stat -- "*.md"` 增量中**仅允许 EVIDENCE.md / PHASE1-REPORT.md**，其余 md 出现即违规 |
| artifacts | `artifacts/` 加入 .gitignore（本地证据档案，含 baseline-sw.db 不上库）；EVIDENCE.md 摘录关键片段入库 |

---

## 一、执行顺序（编号≠顺序，按依赖排）

```
Gate 0（基线+留档）→ T2（git，最前：产物同源与回滚前提）→ OCR verify（manifest+脚本+首跑留档）
→ T1（lib.rs）→ T3+T4（commands.rs 同文件同主题）→ T5（迁移 004；超时按降级表处理）
→ 验收 T1–T5 + 过程门禁 P.1–P.6 → 六样交付物
```

---

## 二、Gate 0 — 开工前（0.5h，必须先做）

| 动作 | 命令/位置 | 通过阈值 |
|---|---|---|
| 真实测试基线 | `cd app-skeleton; pnpm exec vitest run` 输出存 `artifacts/phase1/baseline-vitest.txt` | 记录实测 `N 文件 / M 用例` 写入 EVIDENCE 首条；**此后禁用 483** |
| tsc/cargo 基线 | `pnpm exec tsc --noEmit`、`cargo check` 输出存 `artifacts/phase1/baseline-tsc.txt` / `baseline-cargo-check.txt` | 记录基线错误数（预期 0，实测为准） |
| 基线库副本 | 复制 `%APPDATA%\com.team.studentworkbench\sw.db` → `artifacts/phase1/baseline-sw.db` | 文件存在（供 T5.4 老库升级与回滚） |
| git 前置 | 先写根 `.gitignore`（见 T2）再 `git init` | `git ls-files \| grep -c "\.dll$"` = **0** |

---

## 三、任务实现方案

### T2 · git（最先执行）

**新建根 `.gitignore`**（在 v3 基础上**增加 `artifacts/`**）：

```gitignore
node_modules/
dist/
target/
*.log
.env
app-skeleton/src-tauri/binaries/*.dll
app-skeleton/src-tauri/binaries/*.exe
app-skeleton/src-tauri/resources/tessdata/
artifacts/
_audit/
_review/
*.blend
submissions/
Thumbs.db
Desktop.ini
```

**新建根 `EVIDENCE.md`**（骨架 + 条目模板：改动文件：行 / 命令+输出片段+时间 / 反证 grep / 未验证）。

执行：`git init` → `git add -A` → 首次 commit。**验收 T2.1–T2.6**（rev-parse=true / log≥1 / status 空 / check-ignore 三路径 / `size-pack`<80MB / `_audit/`、`_review/`、`*.blend` 均被忽略）。

### OCR verify（门禁交付物，先于一切打包）

1. 盘点 `binaries/`（exe+DLL 36 文件）+ `resources/tessdata/`（36 文件），`Get-FileHash` 实测生成 **`app-skeleton/src-tauri/binaries/runtime-manifest.json`**（path/bytes/sha256/required + source 字段：读 `binaries/README` 实填，读不到写「来源未记录」）
2. 新建 **`scripts/verify-ocr-runtime.ps1`**：默认逐文件校验存在性+SHA256，输出 PASS/FAIL 清单，任一 FAIL 退出码 1；`-Fetch` 模式对直链可及文件尝试下载并校验，无直链打印文件名+人工获取指引
3. 首跑输出 Tee 到 `artifacts/phase1/verify-ocr-runtime.txt`
4. 独立 commit（文本文件，入库）

### T1 · BUG-012（`src-tauri/src/lib.rs`）

| 改动 | 内容 |
|---|---|
| A（现 L83） | log 插件 `.clear_targets().target(Stdout).target(Webview)`——去 LogDir 文件目标 |
| B（run() 开头） | panic hook：`eprintln!` + 写 `%TEMP%\onepage-crash.log` |
| C（现 L147-148） | 拆 `let builder = ...`；`.expect` 改 `if let Err(e)`：`eprintln!` + 写**同一** `%TEMP%\onepage-crash.log` + `exit(1)` |

**失败路径**：写文件 `let _ =` 吞错——理由：`eprintln!` 先于文件写入，stdout/文件双通道其一存活即可见；panic/退出路径上无更优通道，且 TEMP 不可写属极端场景、不改变退出码。

**验收**（1.1–1.5 全过）：
- 1.1/1.2 反证：`Select-String -Path src-tauri\src\lib.rs -Pattern 'Builder::new\(\)\.build\(\)|expect\("error while running'` → **0 命中**
- 1.3 `cargo build --release` → 资源管理器双击 exe → 窗口 3 秒内出现
- 1.4 **关键负向**：`%LOCALAPPDATA%\com.team.studentworkbench\logs` 设拒绝写入 → 双击 exe → 窗口仍出现
- 1.5 负向：临时在 run() 首行注入 `panic!("acceptance-test-panic")` → release 构建双击 → `%TEMP%\onepage-crash.log` 含该字符串 → 改回重建
  > 依据：BUG-012 原始报错 `PluginInitialization(...)` 退出码 101 即 Rust panic，插件 init 失败与注入 panic 走同一 hook，等效复现故障模式；`builder.run` 返回 Err 的现实路径几乎不存在，Err 分支为兜底。

### T3 · db_backup（`src-tauri/src/commands.rs`，**db_tx 一行不动**）

| 改动 | 内容 |
|---|---|
| A（现 L29-33） | `db_path` 的 `app_data_dir()` → `app_config_dir()`（与 tauri-plugin-sql 同源） |
| B（现 L56-60） | `db_backup` 改 async，复制前调新增私有 `checkpoint_wal(&app)`（独立单连接 `PRAGMA wal_checkpoint(TRUNCATE)`；连接参数与 db_tx 相同但**不抽公共函数**） |

**失败路径**：checkpoint 失败 → `Err("DB_CHECKPOINT: ...")`，前端 toast 可见；宁可备份失败也不产出不自包含文件。备份目标目录只读 → `fs::copy` 的 Err 上抛（T3.3）。

**验收**：
- 3.1 反证：`Select-String -Path src-tauri\src\commands.rs -Pattern 'app_data_dir'` → 0 命中；`-Pattern 'wal_checkpoint'` → ≥1 命中
- 3.2 正向：应用不退出改 1 条数据 → 立即备份 → 打开备份文件 `SELECT count(*)` 含新数据。**判定途径**（零新依赖）：tauri dev 内 DevTools 控制台 `Database.load('sqlite:<备份路径>')` 后 select；备选 `python -c "import sqlite3;..."`（先 `python --version` 探测）
- 3.3 负向：备份到只读目录 → 前端 toast 明确错误，非静默成功
- 补充（可延至第 2 阶段）：备份副本 `PRAGMA integrity_check` = ok

### T4 · db_restore（`commands.rs` + `lib.rs` + `DataSection.tsx`）

**A `commands.rs`**：`pub(crate) const RESTORE_MARKER: &str = "sw.db.restore";`，`db_restore` 改 async：
1. 读源文件前 16 字节 ≠ `b"SQLite format 3\0"` → `Err("INVALID_SQLITE_FILE: ...")`，不动当前库
2. **新增 quick_check 闸**：sqlx 只读连接打开源文件执行 `PRAGMA quick_check`，非 `ok` → `Err("CORRUPT_SQLITE_FILE: ...")`（拦截 4.2 截断文件）
3. `checkpoint_wal` + 复制当前库到 `document_dir/StudentWorkbenchBackup/pre-restore-{unix_secs}.db`；失败 → `Err("PRE_RESTORE_BACKUP: ...")` **中止**
4. `fs::copy(源, app_config_dir/sw.db.restore)` → `app.restart()`

**B `lib.rs`** setup 闭包第一行 `apply_pending_restore(app)`：
- marker 存在 → 删 `sw.db`/`sw.db.wal`/`sw.db.shm` → `fs::rename(marker, sw.db)`
- wal/shm 删除用 `match`：**失败 `eprintln!` 暴露**（不吞错——残留 WAL 会在 T4.4 写入时暴露为 locked/污染）
- rename 失败 → marker 改名 `sw.db.restore.failed-{secs}`（不丢文件、不死循环）+ `eprintln!`

**C `DataSection.tsx`** onRestore：`ask(...)`（`@tauri-apps/plugin-dialog`，已在依赖）确认「覆盖+自动备份+自动重启」后才 invoke；成功路径进程随即重启，失败 catch toast。

**失败路径**：步骤 1/2/3 任一失败 → 无标记、不重启、当前库无损；步骤 4 复制失败 → Err 可见无半状态。

**验收**：
- 4.1 负向 `.txt`：`INVALID_SQLITE_FILE`；当前库 count 前后一致
- 4.2 负向截断 `.db`（头对内容坏，用 `Set-Content` 截 1KB 构造）：`CORRUPT_SQLITE_FILE` 拦下；不静默毁库
- 4.3 正向：合法备份 → 确认框 → 自动重启 → 数据回到备份时点
- 4.4 **关键**：恢复后**立刻新建一条任务** → 入库成功、不报 `database is locked`
- 4.5 `文档\StudentWorkbenchBackup\pre-restore-*.db` 存在且可按 3.2 途径打开

### T5 · 迁移 004（**可降级**，降级动作见第六节）

**A**：新建 `app-skeleton/db/migrations/004_default_task_type.sql`（固定 id 幂等）：

```sql
INSERT OR IGNORE INTO task_types (id, name, color, type_coefficient)
VALUES ('default-type', '默认类型', '#9ca3af', 1.0);
INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (4, datetime('now'));
```

**B**：`lib.rs` migrations() 追加 version 4。

**C 副本库试迁移（先于真库）**：`src-tauri` 内 `#[cfg(test)]` 测试：sqlx 打开 `artifacts/phase1/baseline-sw.db` 的临时副本 → 执行 `include_str!` 的 004 SQL → 断言 ① 含 `default-type` ② 各业务表行数与迁移前一致 ③ `schema_version` max=4 → 再执行一遍断言幂等。`cargo test` 输出即 5.5 前的正证。

**验收**：
- 5.1 重命名 sw.db → 启动 → count(task_types)≥1 且含默认类型（3.2 同途径查询）
- 5.2 用户视角：任务页新建 → 下拉有值 → 保存入库
- 5.3 幂等：连续启动 2 次 → `WHERE id='default-type'` count=1
- 5.4 **老库升级**：用 `artifacts/phase1/baseline-sw.db` 换回 sw.db 启动 → `schema_version`=4、原数据零丢失（抽查 3 行任务与基线一致）
- 5.5 负向：副本上改坏 004 SQL → Database.load 报可读错误、原库不被破坏 → 改回

---

## 四、过程门禁（P.1–P.6，决定汇报算不算数）

| # | 判定 | 标准 |
|---|---|---|
| P.1 | EVIDENCE.md 条目数 | ≥5，每条四要素（改动/命令/输出/未验证） |
| P.2 | `git diff --stat <initial>..HEAD` 与声称改动面 | 一致；改动文件清单：lib.rs / commands.rs / DataSection.tsx + 新建 .gitignore / EVIDENCE.md / runtime-manifest.json / verify-ocr-runtime.ps1 / 004 SQL / PHASE1-REPORT.md，**超出必须解释** |
| P.3 | `git diff --stat -- "*.md"` | **仅允许 EVIDENCE.md、PHASE1-REPORT.md**；其余 md 出现即违规 |
| P.4 | `git diff package.json src-tauri/Cargo.toml` | 无新增依赖 |
| P.5 | 新增 `let _ =` / `catch {}` / `??` 逐个检查 | 每个都有解释（见各任务失败路径栏），无未解释吞错 |
| P.6 | tsc / cargo check / vitest | 0 错 / 0 错 / **不低于 Gate 0 实测基线** |

**一票否决**（任一条阶段判失败）：① T1–T4 任一未过 ② 声称完成但 EVIDENCE.md 无条目 ③ 用「应该/理论上/通常」描述已实现行为 ④ 负向用例一个没跑 ⑤ 报产物无 HEAD+时间+sha256。

---

## 五、48h 结束六样交付物

```
1. git 仓库 + 首个 commit（.gitignore 含 artifacts/，仓库 size-pack < 80MB）
2. EVIDENCE.md ≥5 条完整条目
3. artifacts/phase1/：baseline-vitest.txt / baseline-tsc.txt / baseline-cargo-check.txt /
   tsc.txt / vitest.txt / cargo-check.txt / verify-ocr-runtime.txt / baseline-sw.db
4. PHASE1-REPORT.md（1 页：改了什么 + diff --stat + 未做清单）
   未做清单预定候选：ocr-client.ts:3 注释腐烂（登记）；NSIS 重打包与 OCR 落地（第 2 阶段）；
   每日自动备份保留 7 份（第 3 阶段）；log 文件 target；integrity_check（若延）；
   N1/N3 系统权限修改的回滚确认记录
5. 负向用例执行记录 ≥4 条（1.4 / 3.3 / 4.1 / 4.2 / 5.5 优先）
6. 新用户账户启动冒烟截图或 10 秒录屏：
   `net user onepage-test <密码> /add` → 切换登录 → 双击 release exe → 窗口出现 → 截图
   （验证后 `net user onepage-test /delete` 清理，回滚动作写入 EVIDENCE）
```

---

## 六、超时降级表（48h 是预算不是标准）

| 优先级 | 任务 | 降级动作 |
|---|---|---|
| 必须 | T2 git / T1 BUG-012 / T3+T4 数据安全 | 不可砍 |
| 可降 | T5 迁移 004 | 甘特新建路径有自动建类型兜底；**写进 PHASE1-REPORT 未做清单 + 发布说明草稿**，不进第 2 阶段时仍须补齐 |
| 可砍 | db_tx 重构 | 本计划本就不含 |
| 可延 | 备份 integrity_check | 延至第 2 阶段，登记未做清单 |

到点做不完 → 阶段判失败 → 重估剩余 → T5 降级、T1–T4 补齐后再进第 2 阶段。

---

## 七、验收会议备查（自查用）

```powershell
git log --oneline; git status --porcelain; git count-objects -vH   # 15 秒
pnpm exec vitest run                                                # 2 分钟
powershell -File scripts/verify-ocr-runtime.ps1                     # 1 分钟
```

两问必答：「logs 只读后双击窗口出来了吗」（T1.4）、「恢复后立刻再写一条报没报 locked」（T4.4）——答不上=阶段没过。
