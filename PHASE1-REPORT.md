# 第 1 阶段（48h 止血）验收报告

日期：2026-10-22 ｜ 依据：《48 小时阶段的验收标准》+ phase1-stabilization-48h.md v4 + 本轮《三个门槛》驳回意见
代码 HEAD：`8a0607b`（代码提交；其后仅文档修订提交，见 `git log --oneline`）｜ 验收 tag：`phase2-ready`（注释含产物 sha256）｜ 发布产物指纹见文末

## 一句话结论

**T1/T2/T3/T4/T5 全部通过；三项门槛全过（门槛1 见 E8、门槛2 见 E9、门槛3 见 E10）；阶段判定=通过，满足进入第 2 阶段条件（未做清单非空，见文末）。**

BUG-013 定论（经决定性实验修正）：`[features] custom-protocol` 缺失这一候选**已被排除**（补上后裸产物仍不建库，RESULT_2_ROOTCAUSE_REJECTED）；**真因=裸 `cargo build --release` 产物未内嵌前端资产**（EMBED 0/10 vs 正式产物 10/10，且无 `window.__TAURI__`）。防线落在两处：构建期 `build.rs` 守卫 + `scripts/build-release.ps1` 内嵌校验；运行期 Rust watchdog（8s 未收到 `frontend_ready` → 系统弹窗 + crash log + 退出），**直接双击 exe 的用户同样被保护**。disk I/O error 已定因为 B 类（工具沙箱身份 `CodexSandboxUsers` 仅 (RX) 导致 `SQLITE_IOERR_SHMMAP 5386`，非应用缺陷）。

## 改了什么（git 已提交部分，0d2fc87→46dfd0c 共 8 commits）

| Commit | 内容 |
|---|---|
| 0d2fc87 | T1 BUG-012：log 插件去 LogDir 目标 + panic hook/builder 错误写 crash log |
| 7c91178 | T2 根级 .gitignore（66MB 运行时/二进制不入库） |
| f5055f1 | EVIDENCE.md E0–E3 条目 |
| 6088262 | OCR runtime-manifest.json（70 文件 SHA256）+ verify-ocr-runtime.ps1 |
| 4078874 | T3/T4：db_backup WAL checkpoint + db_restore 标记文件方案 |
| 48f3207 / bbf245e | Rust 单测：restore 校验 / checkpoint 本质 |
| 18fa9dd | apply_pending_restore 先闸后删（坏标记不得毁库） |
| 24c007d | T5 迁移 004 默认任务类型（INSERT OR IGNORE 幂等） |
| 46dfd0c | quick_check_file 显式 conn.close（os error 32 修复） |

代码改动面（`git diff --stat 7c91178..46dfd0c`）：**7 files changed, 856 insertions(+), 73 deletions(-)**
（commands.rs +303 / lib.rs +59 / DataSection.tsx ±9 / 004 SQL +9 / runtime-manifest.json +359 / verify-ocr-runtime.ps1 / .gitignore）

收尾提交（e67ee64）：EVIDENCE.md E4–E6 条目、PHASE1-REPORT.md、artifacts/phase1 复测留档、
T5 测试回归修复（task-repo.test.ts / backup.test.ts / actions.test.ts，共 5 处断言 + 1 处 setup 前提）。

修正提交（第一轮，用户 5 项修正）：复跑四项留痕（E7）、BUG-013 根因候选与断言 c 对照实测、
防线三件（AppShell.tsx L163-168 启动心跳 / scripts/check-db-heartbeat.py / 启动应用.cmd :wait_healthy 自检）、
T4.4 应用内取证、REPORT 口径修正。

收尾提交（本轮，三个门槛，见 `git log -1`）：
- 构建期防线：`app-skeleton/src-tauri/build.rs` L7-19（`[BUILD_UNSAFE]` 告警 + 标记）、`scripts/build-release.ps1`（新建，tauri CLI 唯一入口 + 内嵌校验）
- 运行期防线：`commands.rs` L536-566（`frontend_ready` + 8s watchdog + MessageBoxW）、`lib.rs` L165-166/L194、`AppShell.tsx` L170-175
- 取证通道：`tauri.conf.json` L13 `withGlobalTauri: true`
- 文档：EVIDENCE.md 追加 E8/E9/E10（并修正 E7 已作废的「根因确认」）、本报告判定表/未做清单/指纹重写

## 验收判定

| 任务 | 判定 | 证据 |
|---|---|---|
| Gate 0 基线 | ✅ | E0：vitest 42 文件/483 用例、tsc 0 错、cargo check 过、baseline-sw.db 留档（心跳改动后复测同绿：TSC_EXIT=0 / 483 passed，E7 附） |
| T1 BUG-012 | ✅ | E3：1.1/1.2 反证 0 命中；**1.3 复跑（E7）：sw.db 创建 + default-type + #root DOM 非空（四次实测 16.6k–22.9k 字符）**；1.4 只读 logs 窗口出现（E3 首验 + E6 新产物复验）；**1.5 复跑（E7）：0x800700AA → panic app.rs:1444:11 → crash.log** |
| T2 git | ✅ | E1：六项全过（size-pack<80MB、check-ignore 三条命中等） |
| T3 db_backup | ✅ | E4：3.1 反证过；3.2 单测对照组双断言；**3.3 实机（E10）：只读目录 → `BACKUP_COPY: 拒绝访问。 (os error 5)`，未返回 true，库状态前后一致** |
| T4 db_restore | ✅ | E4：4.2 重测通过 + **E7 复跑（TASKS_UNTOUCHED 24 / .failed 留证 / 无 os error 32）**；4.3 ✓；**4.4 应用内取证（E7）：恢复前 UI 写 0→1、标记恢复 baseline（23/schema4）、恢复后立刻 UI 写 23→24，无 locked**；**4.1 实机（E10）：喂 .txt → `INVALID_SQLITE_FILE: 文件头不是 SQLite 格式`，tasks/settings 前后 25/32 不变**；**4.5 实机（E10）：`pre-restore-1792679567.db` 315,392 B 存在 + quick_check=ok + tasks=24，标记已消费** |
| T5 迁移 004 | ✅ | E5：5.1 无库启动建库+默认类型；5.3 幂等（三次启动恒=1）；5.4 baseline v3→v4 原数据零丢失（全表对比）；5.2 等效写入+UI 下拉选值入库（E7 复用 T4.4 通道）；5.5 未做（*） |
| BUG-013 构建缺陷 | ✅（实验定论 + 双位置防线） | E8：决定性实验=补 `custom-protocol` 后裸产物仍不建库 → **根因候选已排除**；真因=资产未内嵌（EMBED 0/10 vs 10/10）；1.1 双击语义 PASS（sw.db 建 + 心跳 14:41:29Z）；1.2 坏产物 watchdog 弹「启动失败」+ crash 行；1.3 裸构建告警 `[BUILD_UNSAFE]` + 标记；1.4 `build-release.ps1` embed 10/10 |
| 门槛2 disk I/O error | ✅（B 已规避） | E9：5386 `SQLITE_IOERR_SHMMAP`；A/B=应用运行中沙箱内 FAIL / 沙箱外 OK / 应用停止双侧 OK；ACL 证据 `CodexSandboxUsers:(I)(RX)`；应用内写入 24→25 正常；无面向用户功能受影响 |
| 门禁 P.1–P.6 | ✅ | EVIDENCE≥5 条（E0–E10 共 11 条）；P.3 md 增量仅 EVIDENCE/REPORT；P.4 无新依赖（build.rs 仅 std + tauri-build）；P.6 tsc 0/vitest 483/cargo 0；P.5 吞错逐个注释（lib.rs L67 write_crash_log、AppShell 心跳 catch、watchdog 线程、build.rs 标记写入均有说明） |

## 负向用例执行记录（5 条实机 + 2 条复跑）

1. **T1.4 只读 logs**：icacls deny 写入 → 双击启动 → 窗口出现、无 panic（E3 首验 + E6 新产物复验）
2. **T1.5 注入 panic**：exit 101 + crash.log 含位置消息（E3）；**E7 复跑：0x800700AA 竞争 → panic app.rs:1444:11 → crash.log 落盘**
3. **T4.2 坏标记启动拦截**：64 字节截断库喂入 → quick_check 拦截、当前库零接触、`.failed-*` 留证（E4 重测 + **E7 复跑：TASKS_UNTOUCHED 24、无 os error 32**）
4. **T5.3 幂等**：三次启动 default-type 恒=1（E5）
5. **T5.4 老库升级数据零丢失**：baseline 全表对比，唯一 diff=预期新增（E5）
6. **BUG-013 裸产物对照（E7）**：裸 `cargo build --release` 产物启动 15s 进程存活但 sw.db 不创建 → 断言「release 产物启动后 sw.db 必须被创建，否则视为坏产物」对照组成立
7. **自检脚本负向（E7）**：sw.db 移走 → `NO_DB` exit 1（防线在无 DB 时必须报错而非放行）
8. **构建守卫负向（E8）**：隔离 target 内裸 `cargo build --release` → `[BUILD_UNSAFE]` 告警 + `BUILD_UNSAFE` 标记落盘
9. **运行期 watchdog 负向（E8）**：无内嵌资产的 watchdog 产物直接启动 → 13s 内弹出「寸页流年 · OnePage 启动失败」+ crash 行 `frontend-watchdog`，非白屏非静默
10. **T3.3 只读目录（E10）**：ACL deny 后独立写 `PermissionError [Errno 13]` → `db_backup` 返回 `BACKUP_COPY: 拒绝访问。 (os error 5)`，库状态前后 (25,32,ok)
11. **T4.1 喂 .txt（E10）**：`db_restore` 返回 `INVALID_SQLITE_FILE`，库状态前后 (25,32,ok)

## 新发现问题（执行中确认）

- **BUG-013（P0 级工程问题，已闭环）**：裸 `cargo build --release` 产出的 exe 内嵌前端资产 0/N（EMBED 0/10），启动时回退 `build.devUrl`（localhost:1420），无 dev server 时用户侧白屏、sw.db 永不创建。**根因（经决定性实验修正）**：不是 Cargo.toml 缺 `[features] custom-protocol`——补上该 feature 后裸产物仍不建库（`c7e4b2ba…`，15s `sw.db created: False`，RESULT_2_ROOTCAUSE_REJECTED，E8）；真因是**裸 cargo 构建没有走 tauri CLI 的 vite build + 资产嵌入流程**，二进制内不存在前端资产（0/10，且无 `window.__TAURI__`）。**防线**：① 构建期 `build.rs` L7-19 检测 release profile → `[BUILD_UNSAFE]` 告警 + 落标记；② `scripts/build-release.ps1` 为唯一受支持入口（tauri CLI + 内嵌校验 10/10，失败 throw）；③ 运行期 Rust watchdog（`commands.rs` L536-566）：前端挂载未在 8s 内 invoke `frontend_ready` → `write_crash_log` + 系统 MessageBox + `app.exit(1)`——**直接双击 exe 的用户也被保护**。④ 1.1 实测改以 `ShellExecuteW(verb=open)` 复现双击语义（同 cwd、无参数），sw.db 建 + 心跳写入。
- **disk I/O error 已定因（门槛2，B 类）**：仅当「应用运行中（活动 `-shm`）+ 写入方为工具沙箱身份」时失败，扩展码 `5386 = SQLITE_IOERR_SHMMAP`；ACL 显示 `CodexSandboxUsers` 对 db/wal/shm 仅 `(RX)`，真实用户 `(F)`；应用停止后两侧都成功，应用运行中沙箱外成功、沙箱内失败。**无面向用户功能受影响**（应用内写入 24→25 实测通过；备份/恢复全在应用进程内）。受影响仅为「外部进程直写运行中的库」这一取证手法。
- 强杀进程后立即重启可触发 WebView2 0x800700AA 启动竞争（crash log 均正确落盘；根因为 EBWebView 用户数据目录残留锁，清理方式=只杀主进程 + 删除 EBWebView 目录）→ 第 2 阶段。

## 未做清单（不得为空）

1. ~~T3.3 备份到只读目录、T4.1 喂 .txt、T4.5 pre-restore 副本可打开——未实机~~ → **已于 E10 实机闭环（三条全过）**
2. T3.2「应用内改一条→立即备份→查备份含该条」实机链路未跑（单测 checkpoint_merges_wal_before_copy 覆盖本质）
3. T5.5 迁移失败负向未构造（需改动迁移 SQL，P.4 门禁限制）——列入第 2 阶段
4. 备份副本 PRAGMA integrity_check（降级表允许延后）
5. 新用户账户启动冒烟（交付物 6）未执行——本阶段无第二账户创建授权，列入第 2 阶段
6. NSIS 安装包重打包（含 OCR runtime）、日志文件 target、每日自动备份 7 份——维持审计未做清单
7. BUG-013 防线残留缺口：① watchdog 只保护「重建后的产物」，已分发的旧坏产物（58329b3d）无 watchdog 仍会白屏；② 8s 阈值未在低配/冷启动慢盘压测（误报仅多一次弹窗）；③ MessageBox 仅 Windows 分支；④ `build-release.ps1` 失败分支未构造实测；⑤ `withGlobalTauri: true` 的攻击面未做安全评审——E8 未验证节
8. 0x800700AA 启动竞争根因已定位（EBWebView 用户数据目录残留锁）但未在产品内自动化清理——第 2 阶段
9. 20:12:33 的 0x800700AA panic 条目无法归因到已知启动动作（疑工具链重试先行实例），未深查
10. 留档操作失误：Gate 0 原始输出文件被复测轮覆盖（透明标注于 artifacts/phase1/*.txt，权威数据在 E0）；清理时无差别强杀 msedgewebview2 误伤其他应用（已记录教训）
11. 门槛2 残留：旧结论「应用停止后外部写仍失败」被判作废（当时未记录 `-shm` 状态）；沙箱 allow 机制未读工具实现；未做非 WAL 模式 A/B；仅 Windows 实测——E9 未验证节
12. 门槛3 残留：T4.5 的 pre-restore 校验走外部只读连接而非应用命令；备份副本只跑 quick_check 未跑 integrity_check；只读目录以 ACL 模拟而非真实写保护介质——E10 未验证节

## 产物指纹

- **正式产物 student-workbench.exe**：2026-10-22 22:28:53 ｜ 24,711,168 字节（内嵌校验 10/10）
- SHA256：`9D444A917A5C653CFF648ACC0F1D352CDFEEA2F39AD2AC25FDFB259BF25FB67E`
- 构建命令：`powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1`（内部 `tauri.cmd build --no-bundle`；构建后 `BUILD_UNSAFE` 标记已清除）
- **坏产物对照**（裸 `cargo build --release`）：`58329b3d9b9ec444e780339d0f4b0c15002fdeecf5188b0a5a44d483997c0b5f` ｜ 24,201,728 字节 ｜ EMBED 0/10 ｜ 启动 15s sw.db 不创建
- **根因排除实验产物**（补 `custom-protocol` 后的裸构建）：`c7e4b2bacffacda48d75a7999bf74d2a1df492f27ad590231c2a754a95d93487` ｜ 24,201,728 字节 ｜ 仍不建库 → RESULT_2
- **watchdog 负向产物**（裸构建 + watchdog 代码）：`503daa26c4725d340fa9b64f37a1ac2f84dce2ebac73aea476226bd5a8c7ffa0` ｜ 24,217,600 字节 ｜ 直接启动弹「启动失败」
- baseline-sw.db SHA256：`B7F565B6A6EA95CC0DD8822FEAB2CEB08A3D89292EADB5BB3B2422CAC5D82885`（artifacts/phase1/）
- OCR 运行时：`powershell -ExecutionPolicy Bypass -File scripts/verify-ocr-runtime.ps1`（E2：70/70 PASS）

## 最终核对命令

```
git log --oneline ; git status --porcelain ; git count-objects -vH ; git diff --stat HEAD~1
git tag -n99 phase2-ready          # 注释含产物 sha256
powershell -ExecutionPolicy Bypass -File scripts/build-release.ps1   # embed 10/10 + sha256
pnpm exec vitest run          # 42 文件 / 483 用例
pnpm exec tsc --noEmit        # TSC_EXIT=0
cargo check（src-tauri）      # EXIT=0
python scripts/check-db-heartbeat.py   # HEARTBEAT_OK（应用运行中）或 NO_DB exit 1（未启动）
```

## 收尾五件套

1. **改动文件:行**（见下方 diff stat；防线细节见 E8 首节）
   - `build.rs` L7-19｜`commands.rs` L536-566｜`lib.rs` L165-166、L194｜`AppShell.tsx` L170-175｜`tauri.conf.json` L13｜`scripts/build-release.ps1`（新建 50 行）
2. **命令+输出+时间**
   - 22:41:29 `ShellExecuteW` 双击语义 → `sw.db created: True` / 心跳 `14:41:29.782Z` / `GATE_1_1: PASS`
   - 22:41-22:42 watchdog 负向 → 窗口「寸页流年 · OnePage 启动失败」+ crash `frontend-watchdog`
   - 22:43-22:44 T3.3 `BACKUP_COPY: 拒绝访问。 (os error 5)`｜T4.1 `INVALID_SQLITE_FILE: 文件头不是 SQLite 格式`｜库状态前后 (25,32,ok)
   - 22:44-22:46 门槛2 A/B：沙箱内 5386 / 沙箱外 OK / 应用停止双侧 OK
   - 22:47 `pre-restore-1792679567.db` 315,392 B / quick_check=ok / tasks=24
   - 22:48 `tsc --noEmit` → TSC_EXIT=0；`vitest run` → **42 files / 483 tests passed**；`cargo check` → CARGO_EXIT=0
   - 22:49 commit `8a0607b`；tag `phase2-ready`（注释含 sha256）
3. **未做清单**：见上节 12 条（非空）
4. **EVIDENCE 条目**：E0–E10 共 11 条（本轮新增 E8/E9/E10）
5. **`git diff --stat 19b285a HEAD`**（本轮全部改动，含 3 个提交）
```
 EVIDENCE.md                            | 204 ++++++++++++++++++++++++++++++++-
 PHASE1-REPORT.md                       |  89 ++++++++++----
 app-skeleton/src-tauri/build.rs        |  18 +++
 app-skeleton/src-tauri/src/commands.rs |  73 ++++++++++++
 app-skeleton/src-tauri/src/lib.rs      |   3 +
 app-skeleton/src-tauri/tauri.conf.json |   1 +
 app-skeleton/src/app/AppShell.tsx      |   7 ++
 scripts/build-release.ps1              |  50 ++++++++
 8 files changed, 421 insertions(+), 24 deletions(-)
```
