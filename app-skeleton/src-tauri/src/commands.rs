use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::Manager;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppDirs {
    pub data_dir: String,
    pub backup_dir: String,
    pub resource_dir: String,
    pub temp_dir: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrWord {
    pub text: String,
    pub left: i32,
    pub top: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrResult {
    pub text: String,
    pub confidence: f64,
    pub engine: String,
    pub elapsed_ms: u128,
    /// 原图尺寸：前端用它过滤/拆分彩色块（手机课表卡片粘连时按列宽/行高切开）
    pub image_width: u32,
    pub image_height: u32,
    /// 词级坐标：课表网格解析需要知道每个词在图上的位置
    pub words: Vec<OcrWord>,
}

#[tauri::command]
pub fn ping() -> String {
    "pong".into()
}

fn db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    // 与 tauri-plugin-sql（wrapper.rs path_mapper）及 db_tx 同一目录：app_config_dir。
    // 注意：Windows 上 data 与 config 目录同为 %APPDATA%\<id>（历史巧合未炸），
    // 但 macOS/Linux 上不同，必须统一为 app_config_dir。
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("sw.db"))
}

// WAL 模式下主库文件可能不含最新页（在 -wal 里）。备份/预备份前必须先合并，
// 否则拷贝出的单文件不自包含（恢复到别的机器丢最近数据）。
//
// R1（验收实测：备份比源库少一行）：原实现用 `.execute()` 执行
// `PRAGMA wal_checkpoint(TRUNCATE)`。该 PRAGMA 返回一行 (busy, log, checkpointed)，
// execute 把结果行丢掉；存在活跃读连接时 busy=1 且**不报错**，checkpoint 实际没完成，
// 随后的 fs::copy 拷到旧快照，UI 仍显示「备份完成」。
// 现在必须读取 busy：busy!=0 时降级 PASSIVE 重试 3 次（间隔 200ms），仍 busy 即失败，
// 宁可让用户看到 BACKUP_CHECKPOINT_BUSY，也不许产出假成功的备份。
async fn checkpoint_wal_at(dir: &std::path::Path) -> Result<(), String> {
    use sqlx::{ConnectOptions, Connection};
    use std::str::FromStr;
    let url = format!("sqlite:{}", dir.join("sw.db").to_string_lossy());
    let opts = sqlx::sqlite::SqliteConnectOptions::from_str(&url)
        .map_err(|e| format!("CHECKPOINT_URL: {e}"))?
        .create_if_missing(false)
        .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
        .busy_timeout(std::time::Duration::from_secs(5));
    let mut conn = opts
        .connect()
        .await
        .map_err(|e| format!("CHECKPOINT_CONNECT: {e}"))?;
    let mut last = (1i64, 0i64, 0i64);
    for attempt in 0..4 {
        // 第 1 次用 TRUNCATE（会主动等待读者，成功则 -wal 归零，副本最干净）；
        // 重试用 PASSIVE（不等待读者，只做能做的部分，用于确认是否仍 busy）。
        let sql = if attempt == 0 {
            "PRAGMA wal_checkpoint(TRUNCATE)"
        } else {
            "PRAGMA wal_checkpoint(PASSIVE)"
        };
        let row: (i64, i64, i64) = sqlx::query_as(sql)
            .fetch_one(&mut conn)
            .await
            .map_err(|e| format!("CHECKPOINT_EXEC: {e}"))?;
        last = row;
        if row.0 == 0 {
            let _ = conn.close().await; // 关闭失败不影响 checkpoint 结果（连接 drop 仍会释放）
            return Ok(());
        }
        if attempt < 3 {
            // P3：异步等待，不再阻塞 async runtime 工作线程
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
        }
    }
    let _ = conn.close().await;
    Err(format!(
        "BACKUP_CHECKPOINT_BUSY: WAL 仍有活跃读，4 次 checkpoint 均 busy（busy={} log={} checkpointed={}）",
        last.0, last.1, last.2
    ))
}


// P1：VACUUM INTO 一致性快照。单条命令在源库读事务内生成完整副本，包含 WAL 中
// 已提交数据，规避「checkpoint + fs::copy」与并发写竞争产生的不一致副本；
// SQLite 要求目标文件不存在，物理上杜绝覆盖。
async fn vacuum_into(src: &std::path::Path, target: &std::path::Path) -> Result<(), String> {
    use sqlx::{ConnectOptions, Connection};
    use std::str::FromStr;
    let url = format!("sqlite:{}", src.to_string_lossy());
    let opts = sqlx::sqlite::SqliteConnectOptions::from_str(&url)
        .map_err(|e| format!("BACKUP_URL: {e}"))?
        .create_if_missing(false)
        .busy_timeout(std::time::Duration::from_secs(5));
    let mut conn = opts
        .connect()
        .await
        .map_err(|e| format!("BACKUP_CONNECT: {e}"))?;
    let result = sqlx::query("VACUUM INTO ?")
        .bind(target.to_string_lossy().to_string())
        .execute(&mut conn)
        .await
        .map_err(|e| format!("BACKUP_COPY: VACUUM INTO 失败 {e}"));
    let _ = conn.close().await;
    result.map(|_| ())
}

#[tauri::command]
pub fn app_dirs(app: tauri::AppHandle) -> Result<AppDirs, String> {
    let data = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&data).map_err(|e| e.to_string())?;
    let backup = app
        .path()
        .document_dir()
        .map_err(|e| e.to_string())?
        .join("StudentWorkbenchBackup");
    fs::create_dir_all(&backup).map_err(|e| e.to_string())?;
    let resource = app.path().resource_dir().map_err(|e| e.to_string())?;
    let temp = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    Ok(AppDirs {
        data_dir: data.to_string_lossy().into_owned(),
        backup_dir: backup.to_string_lossy().into_owned(),
        resource_dir: resource.to_string_lossy().into_owned(),
        temp_dir: temp.to_string_lossy().into_owned(),
    })
}

async fn count_rows_in(conn: &mut sqlx::SqliteConnection, table: &str) -> Result<i64, String> {
    let sql = format!("SELECT count(*) FROM {table}");
    let (n,): (i64,) = sqlx::query_as(&sql)
        .fetch_one(&mut *conn)
        .await
        .map_err(|e| format!("BACKUP_VERIFY: 统计 {table} 失败 {e}"))?;
    Ok(n)
}

// R1(b)：备份完成后对副本自检。副本必须以**只读**方式独立打开（不携带 -wal/-shm），
// 若必须依赖 -wal 才能读全，说明 checkpoint 实际没完成——单文件自包含前提不成立。
// 行数逐表与源库比对，任何不一致即 BACKUP_VERIFY_MISMATCH（调用方删除副本）。
async fn verify_backup_file(src: &std::path::Path, copy: &std::path::Path) -> Result<(), String> {
    use sqlx::{ConnectOptions, Connection};
    use std::str::FromStr;

    let open_ro = |p: &std::path::Path| -> Result<sqlx::sqlite::SqliteConnectOptions, String> {
        let url = format!("sqlite:{}", p.to_string_lossy());
        sqlx::sqlite::SqliteConnectOptions::from_str(&url)
            .map_err(|e| format!("BACKUP_VERIFY: url {e}"))
            .map(|o| o.read_only(true))
    };

    let mut cconn = open_ro(copy)?
        .connect()
        .await
        .map_err(|e| format!("BACKUP_VERIFY_MISMATCH: 副本无法独立打开 {e}"))?;
    let qc: Result<(String,), String> = sqlx::query_as("PRAGMA quick_check")
        .fetch_one(&mut cconn)
        .await
        .map_err(|e| format!("BACKUP_VERIFY_MISMATCH: 副本 quick_check 失败 {e}"));
    let qc = match qc {
        Ok(r) => r,
        Err(e) => {
            let _ = cconn.close().await;
            return Err(e);
        }
    };
    if qc.0 != "ok" {
        let _ = cconn.close().await;
        return Err(format!("BACKUP_VERIFY_MISMATCH: 副本 quick_check={}", qc.0));
    }

    let mut sconn = open_ro(src)?
        .connect()
        .await
        .map_err(|e| format!("BACKUP_VERIFY: 源库只读打开失败 {e}"))?;
    // P1：校验覆盖全部用户表（原仅 tasks/settings/courses/semesters 四表，
    // exams、任务依赖、目标等表漏检）。表名取自源库 sqlite_master，非外部输入。
    let tables: Vec<(String,)> = sqlx::query_as(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .fetch_all(&mut sconn)
    .await
    .map_err(|e| format!("BACKUP_VERIFY: 读取源库表清单失败 {e}"))?;
    for (table,) in tables {
        let s = count_rows_in(&mut sconn, &table).await?;
        let c = count_rows_in(&mut cconn, &table).await?;
        if s != c {
            let _ = cconn.close().await;
            let _ = sconn.close().await;
            return Err(format!(
                "BACKUP_VERIFY_MISMATCH: {table} 源库={s} 副本={c}（checkpoint 未完成或并发写入）"
            ));
        }
    }
    let _ = cconn.close().await;
    let _ = sconn.close().await;
    Ok(())
}

#[tauri::command]
pub async fn db_backup(app: tauri::AppHandle, path: String) -> Result<bool, String> {
    let src = db_path(&app)?;
    let target = std::path::Path::new(&path);
    // P0 路径安全：禁止覆盖任何已存在文件（原 fs::copy 无提示覆盖任意路径），
    // 禁止把备份指向正在使用的库自身。保存对话框之外的后端防线。
    if target == src {
        return Err("BACKUP_COPY: 备份目标不能是正在使用的数据库文件".into());
    }
    if target.exists() {
        return Err(format!(
            "BACKUP_EXISTS: 目标文件已存在，拒绝覆盖（{path}），请另选文件名"
        ));
    }
    // P1：VACUUM INTO 一致性快照，含 WAL 已提交数据（T3.2：备份须包含刚写入的数据）
    vacuum_into(&src, target).await?;
    // R1(b)：假成功比失败更坏——校验不通过就删掉副本并报错
    if let Err(e) = verify_backup_file(&src, target).await {
        return Err(match fs::remove_file(target) {
            Ok(_) => e,
            Err(re) => format!("{e}；且删除不一致副本失败: {re}（请手动删除 {path}）"),
        });
    }
    Ok(true)
}

/* ---------------- P3-1 每日自动备份（保留最近 7 份） ----------------
 * 启动时执行：同一天只备份一次，文件名 auto-YYYY-MM-DD.db（日期取本机时区）。
 * 失败不阻断启动（备份失败不该让用户打不开应用），但必须可见：调用方写 crash log。
 * 保留策略按文件名字典序（ISO 日期天然有序）保留最新 7 份；删除失败向上报错。
 */
async fn today_local() -> Result<String, String> {
    use sqlx::{ConnectOptions, Connection};
    use std::str::FromStr;
    let mut conn = sqlx::sqlite::SqliteConnectOptions::from_str("sqlite::memory:")
        .map_err(|e| format!("AUTO_BACKUP_DATE: {e}"))?
        .connect()
        .await
        .map_err(|e| format!("AUTO_BACKUP_DATE: {e}"))?;
    let r: Result<(String,), sqlx::Error> =
        sqlx::query_as("SELECT strftime('%Y-%m-%d','now','localtime')")
            .fetch_one(&mut conn)
            .await;
    let _ = conn.close().await;
    r.map(|(d,)| d).map_err(|e| format!("AUTO_BACKUP_DATE: {e}"))
}

fn prune_auto(dir: &std::path::Path, keep: usize) -> Result<usize, String> {
    let mut names: Vec<String> = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| format!("AUTO_BACKUP_PRUNE: 读取备份目录失败 {e}"))? {
        let entry = entry.map_err(|e| format!("AUTO_BACKUP_PRUNE: {e}"))?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with("auto-") && name.ends_with(".db") {
            names.push(name);
        }
    }
    names.sort();
    names.reverse();
    let mut removed = 0usize;
    for name in names.into_iter().skip(keep) {
        fs::remove_file(dir.join(&name))
            .map_err(|e| format!("AUTO_BACKUP_PRUNE: 删除 {name} 失败 {e}"))?;
        removed += 1;
    }
    Ok(removed)
}

pub(crate) async fn auto_backup_daily(app: &tauri::AppHandle) -> Result<(), String> {
    let src = db_path(app)?;
    // 首次启动还没有库：无事可做（迁移会在前端首次连接时建库）
    if !src.exists() {
        return Ok(());
    }
    let dir = app
        .path()
        .document_dir()
        .map_err(|e| format!("AUTO_BACKUP_DIR: {e}"))?
        .join("StudentWorkbenchBackup");
    fs::create_dir_all(&dir).map_err(|e| format!("AUTO_BACKUP_DIR: {e}"))?;
    let today = today_local().await?;
    let target = dir.join(format!("auto-{today}.db"));
    if !target.exists() {
        vacuum_into(&src, &target)
            .await
            .map_err(|e| format!("AUTO_BACKUP_COPY: {e}"))?;
        if let Err(e) = verify_backup_file(&src, &target).await {
            return Err(match fs::remove_file(&target) {
                Ok(_) => e,
                Err(re) => format!("{e}；且删除不一致副本失败: {re}"),
            });
        }
    }
    prune_auto(&dir, 7)?;
    Ok(())
}

/* ---------------- 恢复：标记文件 + 启动前替换 ----------------
 * 运行中的库不能直接覆盖（连接池持有句柄、WAL 残留、写完即坏）。
 * db_restore 只做校验 + 预备份 + 把备份拷到 <config>/sw.db.restore，然后重启；
 * 下次启动 setup 第一行 apply_pending_restore 在任何连接建立前完成替换。
 */
pub(crate) const RESTORE_MARKER: &str = "sw.db.restore";

fn check_sqlite_head(path: &std::path::Path) -> Result<(), String> {
    // 前 16 字节必须是 SQLite 魔数；文件不足 16 字节同样拒绝（read_exact 返回 Eof 错误）
    use std::io::Read;
    let mut head = [0u8; 16];
    fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut head))
        .map_err(|e| format!("INVALID_SQLITE_FILE: 读取失败 {e}"))?;
    if &head != b"SQLite format 3\0" {
        return Err("INVALID_SQLITE_FILE: 文件头不是 SQLite 格式".into());
    }
    Ok(())
}

async fn quick_check_file(path: &std::path::Path) -> Result<(), String> {
    // 只读打开候选文件做结构校验；连接失败/quick_check 非 ok 统一归 CORRUPT。
    // 失败路径：候选文件保留在原处，当前库零接触（T4.1/T4.2 负向用例）。
    use sqlx::{ConnectOptions, Connection};
    use std::str::FromStr;
    let url = format!("sqlite:{}", path.to_string_lossy());
    let opts = sqlx::sqlite::SqliteConnectOptions::from_str(&url)
        .map_err(|e| format!("CORRUPT_SQLITE_FILE: url {e}"))?
        .read_only(true);
    let mut conn = opts
        .connect()
        .await
        .map_err(|e| format!("CORRUPT_SQLITE_FILE: {e}"))?;
    let result: Result<(String,), String> = sqlx::query_as("PRAGMA quick_check")
        .fetch_one(&mut conn)
        .await
        .map_err(|e| format!("CORRUPT_SQLITE_FILE: quick_check {e}"));
    // 显式关闭并等待句柄释放：sqlx 的 drop 只是「安排关闭」，Windows 上句柄释放
    // 有延迟，紧随其后 rename 该文件会报 os error 32（文件被占用）——T4.2 实测暴露。
    // 失败路径同样要 close（malformed 正是在 Err 分支返回）。
    conn.close()
        .await
        .map_err(|e| format!("CORRUPT_SQLITE_FILE: close {e}"))?;
    let row = result?;
    if row.0 != "ok" {
        return Err(format!("CORRUPT_SQLITE_FILE: quick_check={}", row.0));
    }
    Ok(())
}

#[tauri::command]
pub async fn db_restore(app: tauri::AppHandle, path: String) -> Result<bool, String> {
    // 1) 16 字节头校验（先于一切写操作）
    check_sqlite_head(std::path::Path::new(&path))?;

    // 2) 结构校验（截断/坏页在此被拦）
    quick_check_file(std::path::Path::new(&path)).await?;

    // 3) 预备份当前库（VACUUM INTO 一致性快照），失败则中止——不允许无退路替换
    let src = db_path(&app)?;
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let backup_dir = app
        .path()
        .document_dir()
        .map_err(|e| e.to_string())?
        .join("StudentWorkbenchBackup");
    fs::create_dir_all(&backup_dir).map_err(|e| format!("PRE_RESTORE_BACKUP: {e}"))?;
    let pre = backup_dir.join(format!("pre-restore-{secs}.db"));
    vacuum_into(&src, &pre)
        .await
        .map_err(|e| format!("PRE_RESTORE_BACKUP: {e}"))?;

    // 4) 写恢复标记（候选文件拷到 config 目录，保证与 sw.db 同卷可原子改名）
    let marker = src.with_file_name(RESTORE_MARKER);
    fs::copy(&path, &marker).map_err(|e| format!("RESTORE_MARKER_WRITE: {e}"))?;

    // 5) 不在此处重启（P3-2）：恢复就绪后由前端「立即重启」调用 app_restart。
    //    用户若直接关掉应用，setup 第一行的 apply_pending_restore 仍会在下次启动完成替换。
    Ok(true)
}

// P3-2：前端「立即重启」按钮的落点。restart() 返回 `!`，可直接满足 Result 返回类型。
// 说明：进程在 IPC 线程上被要求退出，新进程由 tauri::process::restart 重新拉起，
// 因此调用方拿不到 resolve（前端不要 await 它的返回值）。
#[tauri::command]
pub fn app_restart(app: tauri::AppHandle) -> Result<(), String> {
    app.restart()
}

// 启动时调用（setup 第一行，任何 DB 连接建立之前）：
// 存在 sw.db.restore 则删除旧库三件（显式暴露失败，禁止 let _ = 吞错）后改名替换；
// 任一步失败 → 标记改名 .failed-{secs} 留证并返回 Err，由调用方写 crash log，沿用现有库。
pub(crate) fn apply_pending_restore(app: &tauri::AppHandle) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    let marker = dir.join(RESTORE_MARKER);
    if !marker.exists() {
        return Ok(());
    }
    let db = dir.join("sw.db");
    let wal = dir.join("sw.db-wal");
    let shm = dir.join("sw.db-shm");

    let abort = |reason: String| -> String {
        let secs = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let failed = dir.join(format!("{RESTORE_MARKER}.failed-{secs}"));
        match fs::rename(&marker, &failed) {
            Ok(_) => format!(
                "RESTORE_ABORT: {reason}；标记已改名 {}，沿用现有库",
                failed.display()
            ),
            Err(re) => format!("RESTORE_ABORT: {reason}；标记改名失败: {re}"),
        }
    };

    // 替换前最后一道闸：标记若在命令层校验后被破坏/掉包，不得静默毁库（T4.2 启动侧）。
    // 必须在删除旧库之前校验——顺序反了会导致「坏标记 + 旧库已删」的真毁库。
    if let Err(e) = tauri::async_runtime::block_on(quick_check_file(&marker)) {
        return Err(abort(format!("标记文件结构校验失败: {e}")));
    }

    // P0 安全序：旧库绝不先删——先同卷改名保留，标记替换成功后才清理；
    // 任一步失败把已移走的旧库文件改回，保证「恢复失败也不丢现有数据」。
    let pairs = [
        (db.clone(), dir.join("sw.db.pre-restore")),
        (wal.clone(), dir.join("sw.db-wal.pre-restore")),
        (shm.clone(), dir.join("sw.db-shm.pre-restore")),
    ];
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    for (from, to) in pairs {
        if from.exists() {
            if let Err(e) = fs::rename(&from, &to) {
                for (f, t) in moved.iter().rev() {
                    let _ = fs::rename(t, f);
                }
                return Err(abort(format!("旧库改名保留失败 {}: {e}", from.display())));
            }
            moved.push((from, to));
        }
    }

    if let Err(e) = fs::rename(&marker, &db) {
        for (f, t) in moved.iter().rev() {
            let _ = fs::rename(t, f);
        }
        return Err(abort(format!("标记改名 sw.db 失败: {e}（旧库已改回）")));
    }

    // 替换成功：清理旧库副本；清理失败仅残留 .pre-restore 文件，不影响恢复结果
    for (_, t) in moved {
        let _ = fs::remove_file(t);
    }
    Ok(())
}

/* ---------------- 单连接真事务（database is locked 根治） ----------------
 * 背景：tauri-plugin-sql 的 Database 是 sqlx 连接池（默认 10 连接，每次 execute
 * 随机取连接）。前端用多条独立 execute 拼 BEGIN IMMEDIATE … COMMIT，会因连接漂移
 * 把写事务泄漏在池连接上、写锁悬挂，之后所有写入都报 code 5 database is locked。
 * 这里改为：前端录制一批写语句（不允许 SELECT），由本命令在独立单连接内
 * BEGIN IMMEDIATE → 逐条执行 → COMMIT，任一出错即 ROLLBACK。
 * 返回每条语句的 rows_affected（与 statements 顺序一致）。
 */

#[derive(Deserialize)]
pub struct TxStatement {
    pub sql: String,
    #[serde(default)]
    pub params: Vec<serde_json::Value>,
}

fn bind_param<'q>(
    q: sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>>,
    v: &serde_json::Value,
) -> sqlx::query::Query<'q, sqlx::Sqlite, sqlx::sqlite::SqliteArguments<'q>> {
    match v {
        serde_json::Value::Null => q.bind(Option::<i64>::None),
        serde_json::Value::Bool(b) => q.bind(*b as i64),
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                q.bind(i)
            } else {
                q.bind(n.as_f64().unwrap_or(0.0))
            }
        }
        serde_json::Value::String(s) => q.bind(s.clone()),
        // 数组/对象序列化为 JSON 文本（与前端 JSON.stringify 习惯一致）
        other => q.bind(other.to_string()),
    }
}

/* P0：db_tx 语句白名单。注释承诺「仅写语句」，这里真正落实：
 * - 仅允许 INSERT/UPDATE/DELETE 开头（拒绝 SELECT/PRAGMA/ATTACH/DROP/COMMIT 等）；
 * - 禁止分号拼接多语句（字符串字面量内的分号除外，如任务标题 "a;b"）。
 */
fn validate_tx_statement(sql: &str) -> Result<(), String> {
    let trimmed = sql.trim();
    let head = trimmed
        .split(|c: char| c.is_whitespace() || c == '(')
        .next()
        .unwrap_or("")
        .to_ascii_uppercase();
    if !matches!(head.as_str(), "INSERT" | "UPDATE" | "DELETE") {
        return Err(format!("DB_TX_FORBIDDEN: 仅允许 INSERT/UPDATE/DELETE 写语句: {sql}"));
    }
    let mut in_single = false;
    let mut in_double = false;
    let mut chars = trimmed.char_indices().peekable();
    let mut semicolons: Vec<usize> = Vec::new();
    while let Some((i, c)) = chars.next() {
        if in_single {
            if c == '\'' {
                // SQL 单引号转义为双写 ''
                if chars.peek().map(|(_, nc)| *nc) == Some('\'') {
                    chars.next();
                } else {
                    in_single = false;
                }
            }
        } else if in_double {
            if c == '"' {
                in_double = false;
            }
        } else {
            match c {
                '\'' => in_single = true,
                '"' => in_double = true,
                ';' => semicolons.push(i),
                _ => {}
            }
        }
    }
    // 仅允许末尾分号（其后再无其他语句内容）
    for i in semicolons {
        if trimmed[i + 1..].trim().chars().any(|c| c != ';') {
            return Err(format!("DB_TX_FORBIDDEN: 禁止多语句: {sql}"));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn db_tx(
    app: tauri::AppHandle,
    statements: Vec<TxStatement>,
) -> Result<Vec<u64>, String> {
    use sqlx::ConnectOptions;
    use std::str::FromStr;

    // 白名单校验在 BEGIN 之前整批完成：任一语句非法则整批拒绝，不产生任何写
    for st in &statements {
        validate_tx_statement(&st.sql)?;
    }

    // 与 tauri-plugin-sql 同一文件：app_config_dir()/sw.db（wrapper.rs path_mapper）
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let url = format!("sqlite:{}", dir.join("sw.db").to_string_lossy());

    let opts = sqlx::sqlite::SqliteConnectOptions::from_str(&url)
        .map_err(|e| format!("DB_TX_URL: {e}"))?
        .create_if_missing(true)
        .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
        .busy_timeout(std::time::Duration::from_secs(5));
    let mut conn = opts
        .connect()
        .await
        .map_err(|e| format!("DB_TX_CONNECT: {e}"))?;

    sqlx::query("BEGIN IMMEDIATE")
        .execute(&mut conn)
        .await
        .map_err(|e| format!("DB_TX_BEGIN: {e}"))?;

    let mut affected: Vec<u64> = Vec::with_capacity(statements.len());
    let mut failed: Option<String> = None;
    for st in &statements {
        let mut q = sqlx::query(&st.sql);
        for p in &st.params {
            q = bind_param(q, p);
        }
        match q.execute(&mut conn).await {
            Ok(r) => affected.push(r.rows_affected()),
            Err(e) => {
                failed = Some(format!("DB_TX_EXEC({}): {e}", st.sql));
                break;
            }
        }
    }

    match failed {
        Some(msg) => {
            let _ = sqlx::query("ROLLBACK").execute(&mut conn).await;
            Err(msg)
        }
        None => {
            sqlx::query("COMMIT")
                .execute(&mut conn)
                .await
                .map_err(|e| format!("DB_TX_COMMIT: {e}"))?;
            Ok(affected)
        }
    }
}

// tessdata 目录：开发期取 src-tauri/resources/tessdata；打包后取 resource_dir/tessdata。
// 注意：Windows 上 resource_dir 返回带 \\?\ 扩展前缀的路径，而 tesseract（leptonica 的 fopen）
// 无法识别该前缀，必须剥掉（仅覆盖本地盘符场景；UNC 路径需另行转换，本应用不涉及）。
fn tessdata_dir(app: &tauri::AppHandle) -> Result<String, String> {
    let dir = if cfg!(dev) {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/tessdata")
    } else {
        app.path().resource_dir().map_err(|e| e.to_string())?.join("tessdata")
    };
    let s = dir.to_string_lossy().into_owned();
    Ok(s.strip_prefix(r"\\?\").map(str::to_owned).unwrap_or(s))
}

// 调用 tesseract sidecar，返回 TSV stdout（ocr_image 与 ocr_region 共用）
// psm 为空用 tesseract 默认分页模式；逐格识别失败时会用 psm=6/11 重试。
async fn run_tesseract(
    app: &tauri::AppHandle,
    image_path: &str,
    psm: Option<u32>,
) -> Result<String, String> {
    use tauri_plugin_shell::ShellExt;
    let sidecar = app
        .shell()
        .sidecar("tesseract")
        .map_err(|e| format!("OCR_BINARY_MISSING: sidecar 未就绪（见 src-tauri/binaries/README）：{e}"))?;
    let tessdata = tessdata_dir(app)?;
    let mut args: Vec<String> = vec![
        image_path.to_string(),
        "stdout".to_string(),
        "-l".to_string(),
        "chi_sim+eng".to_string(),
        "--tessdata-dir".to_string(),
        tessdata,
    ];
    if let Some(mode) = psm {
        args.push("--psm".to_string());
        args.push(mode.to_string());
    }
    args.push("tsv".to_string());
    // P3：sidecar 进程 60s 超时——原实现无上限，模型/图片异常时前端永远等待
    let output = tokio::time::timeout(
        std::time::Duration::from_secs(60),
        sidecar.args(args).output(),
    )
    .await
    .map_err(|_| "OCR_TIMEOUT: tesseract 超过 60s 未返回，请缩小图片或重试".to_string())?
    .map_err(|e| format!("OCR_EXEC_FAILED: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "OCR_FAILED({}): {}",
            output.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&output.stderr)
        ));
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

// OCR：优先 Windows 自带 OCR（中文 Windows 零模型、对课表小字更稳），失败回退 Tesseract sidecar
#[tauri::command]
pub async fn ocr_image(app: tauri::AppHandle, image_path: String) -> Result<OcrResult, String> {
    let start = std::time::Instant::now();
    // P3：同步图片尺寸读取移入 spawn_blocking，不阻塞 async runtime
    let path_for_dim = image_path.clone();
    let (image_width, image_height) = tauri::async_runtime::spawn_blocking(move || {
        image::image_dimensions(&path_for_dim).unwrap_or((0, 0))
    })
    .await
    .unwrap_or((0, 0));

    // 1) Windows 系统 OCR：识别结果带词坐标，后续网格/聚行逻辑可直接复用
    if let Ok(bytes) = std::fs::read(&image_path) {
        let attempt = tauri::async_runtime::spawn_blocking(move || {
            crate::win_ocr::recognize_image_bytes(&bytes)
        })
        .await;
        if let Ok(Ok((text, win_words))) = attempt {
            if text.trim().chars().count() >= 2 {
                let words = win_words
                    .into_iter()
                    .map(|word| OcrWord {
                        text: word.text,
                        left: word.left,
                        top: word.top,
                        width: word.width,
                        height: word.height,
                    })
                    .collect();
                return Ok(OcrResult {
                    text,
                    confidence: 0.9,
                    engine: "windows-ocr".into(),
                    elapsed_ms: start.elapsed().as_millis(),
                    image_width,
                    image_height,
                    words,
                });
            }
        }
    }

    // 2) 兜底：Tesseract sidecar（binaries/README：tesseract-x86_64-pc-windows-msvc.exe + chi_sim）
    let stdout = run_tesseract(&app, &image_path, None).await?;
    // P3：TSV 解析（CPU 密集）移入 spawn_blocking
    let (text, confidence, words) = tauri::async_runtime::spawn_blocking(move || {
        parse_tesseract_tsv(&stdout)
    })
    .await
    .map_err(|e| format!("OCR_PARSE_FAILED: {e}"))?;
    Ok(OcrResult {
        text,
        confidence,
        engine: "tesseract-5".into(),
        elapsed_ms: start.elapsed().as_millis(),
        image_width,
        image_height,
        words,
    })
}

/// 手机课表 App 左侧的节次数字轴（1..N）。系统 OCR 读不出这些小数字，
/// 但像素投影能稳定拿到每一节的 y 位置；前端用它推断课程块起止节次。
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SectionMark {
    pub section: u32,
    pub top: u32,
    pub height: u32,
}

#[tauri::command]
pub fn ocr_section_axis(image_path: String) -> Result<Vec<SectionMark>, String> {
    use image::GenericImageView;
    let img = image::open(&image_path).map_err(|e| format!("OPEN_IMAGE_FAILED: {e}"))?;
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return Ok(vec![]);
    }
    let axis_w = 64u32.min(w);
    let rgb = img.to_rgb8();
    let raw = rgb.as_raw();

    let mut segments: Vec<(u32, u32)> = Vec::new();
    let mut start: Option<u32> = None;
    for y in 0..h {
        let mut dark = 0u32;
        for x in 0..axis_w {
            let i = ((y * w + x) * 3) as usize;
            let r = raw[i] as u32;
            let g = raw[i + 1] as u32;
            let b = raw[i + 2] as u32;
            if (r * 299 + g * 587 + b * 114) / 1000 < 120 {
                dark += 1;
            }
        }
        if dark >= 2 {
            if start.is_none() {
                start = Some(y);
            }
        } else if let Some(s) = start {
            segments.push((s, y - 1));
            start = None;
        }
    }
    if let Some(s) = start {
        segments.push((s, h - 1));
    }

    // 排除顶部状态栏/标题（<6%）与底部导航（>99%）；只保留 12..60px 的短行段
    let top_limit = (h as f64 * 0.06) as u32;
    let bottom_limit = (h as f64 * 0.99) as u32;
    let mut rows: Vec<(u32, u32)> = segments
        .into_iter()
        .filter(|(s, e)| {
            let height = e - s + 1;
            *s >= top_limit && *s <= bottom_limit && (12..=60).contains(&height)
        })
        .collect();
    if rows.len() < 5 {
        return Ok(vec![]);
    }

    // 数字行高约 29px，「午一/午二」这种中文休息行约 35px：用中位高度过滤
    let mut heights: Vec<u32> = rows.iter().map(|(s, e)| e - s + 1).collect();
    heights.sort_unstable();
    let median = heights[heights.len() / 2];
    let max_height = ((median as f64) * 1.15).max((median + 1) as f64) as u32;
    rows.retain(|(s, e)| e - s + 1 <= max_height);

    // 手机课表每节左侧常是「节次编号 + 时间」两行（相隔约 40-50px），
    // 它们属于同一节，合并成 1 个 mark；不同节之间约 150-240px，不会被合并。
    // 桌面教务截图的 HH:MM 时间行间隔通常 >60px，不会被误合并。
    let mut merged: Vec<(u32, u32)> = Vec::new();
    for (s, e) in rows {
        if let Some(last) = merged.last_mut() {
            if s.saturating_sub(last.1) < 60 {
                last.1 = e;
                continue;
            }
        }
        merged.push((s, e));
    }

    Ok(merged
        .into_iter()
        .enumerate()
        .map(|(index, (top, bottom))| SectionMark {
            section: (index + 1) as u32,
            top,
            height: bottom - top + 1,
        })
        .collect())
}

/// 逐格 OCR 的结果：文本 + 置信度 + 引擎。前端据此决定是否继续多档重试。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrRegionResult {
    pub text: String,
    pub confidence: f64,
    pub engine: String,
}

/// Otsu 全局阈值：每格底色/对比度不同，固定阈值在浅色彩色块上容易把字一起漂白。
fn otsu_threshold(gray: &[u8]) -> u8 {
    let mut hist = [0usize; 256];
    for &value in gray {
        hist[value as usize] += 1;
    }
    let total = gray.len();
    if total == 0 {
        return 150;
    }
    let sum_all: usize = (0..256).map(|i| i * hist[i]).sum();
    let mut sum_back = 0usize;
    let mut weight_back = 0usize;
    let mut best_variance = 0f64;
    let mut best = 150u8;
    for t in 0..256 {
        weight_back += hist[t];
        if weight_back == 0 {
            continue;
        }
        let weight_fore = total - weight_back;
        if weight_fore == 0 {
            break;
        }
        sum_back += t * hist[t];
        let mean_back = sum_back as f64 / weight_back as f64;
        let mean_fore = (sum_all - sum_back) as f64 / weight_fore as f64;
        let variance = weight_back as f64 * weight_fore as f64 * (mean_back - mean_fore).powi(2);
        if variance > best_variance {
            best_variance = variance;
            best = t as u8;
        }
    }
    best
}

/// 按 bbox 裁切图片后单独 OCR（课表逐格识别用）。
/// psm：分页模式（tesseract --psm）。None=默认 3；名称识别失败时前端会用 6/11 重试。
/// threshold：二值化灰度阈值。None 时用 Otsu 自适应（每格底色不同）；浅底/低对比截图失败时前端会用 130/180 重试。
#[tauri::command]
pub async fn ocr_region(
    app: tauri::AppHandle,
    image_path: String,
    x: u32,
    y: u32,
    width: u32,
    height: u32,
    psm: Option<u32>,
    threshold: Option<u8>,
) -> Result<OcrRegionResult, String> {
    use image::GenericImageView;
    let img = image::open(&image_path).map_err(|e| format!("OPEN_IMAGE_FAILED: {e}"))?;
    let (img_w, img_h) = img.dimensions();
    let cx = x.min(img_w.saturating_sub(1));
    let cy = y.min(img_h.saturating_sub(1));
    let cw = width.min(img_w - cx).max(1);
    let ch = height.min(img_h - cy).max(1);
    // 彩色块边界常有 2~4px 描边/阴影，直接 OCR 会被当成笔画；先内缩 2px 再去二值化
    let inset = if cw > 12 && ch > 12 { 2u32 } else { 0 };
    let ix = cx + inset;
    let iy = cy + inset;
    let iw = cw.saturating_sub(inset * 2).max(1);
    let ih = ch.saturating_sub(inset * 2).max(1);
    let cropped = img.crop_imm(ix, iy, iw, ih).to_rgb8();

    // 1) Windows 系统 OCR：保留彩色、放大 3x（不做硬二值化，避免破坏文字抗锯齿）。
    //    只在首档尝试；前端重试档（带 psm/threshold）直接走 Tesseract 兜底。
    if psm.is_none() && threshold.is_none() {
        let color_scale = 3u32;
        let color = image::DynamicImage::ImageRgb8(image::imageops::resize(
            &cropped,
            iw * color_scale,
            ih * color_scale,
            image::imageops::FilterType::CatmullRom,
        ));
        let mut png: Vec<u8> = Vec::new();
        if color
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .is_ok()
        {
            let attempt = tauri::async_runtime::spawn_blocking(move || {
                crate::win_ocr::recognize_image_bytes(&png)
            })
            .await;
            if let Ok(Ok((text, _words))) = attempt {
                if text.trim().chars().count() >= 2 {
                    return Ok(OcrRegionResult {
                        text,
                        confidence: 0.9,
                        engine: "windows-ocr".into(),
                    });
                }
            }
        }
    }

    // 2) 兜底：逐格二值化 + Tesseract。彩色块背景会干扰 tesseract；放大 3x + 灰度阈值后，课程名/地点完整得多
    let scale = 3u32;
    let mut scaled = image::imageops::resize(
        &cropped,
        iw * scale,
        ih * scale,
        image::imageops::FilterType::CatmullRom,
    );
    // 先收集灰度，Otsu 需要整格直方图；未指定阈值时按每格自适应
    let gray_values: Vec<u8> = scaled
        .pixels()
        .map(|pixel| {
            let [r, g, b] = pixel.0;
            ((r as u32 * 299 + g as u32 * 587 + b as u32 * 114) / 1000) as u8
        })
        .collect();
    let thr = match threshold {
        Some(value) => value.clamp(60, 240),
        None => otsu_threshold(&gray_values).clamp(60, 240),
    };
    for (pixel, gray) in scaled.pixels_mut().zip(gray_values.iter()) {
        let value = if *gray >= thr { 255u8 } else { 0u8 };
        *pixel = image::Rgb([value, value, value]);
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let tmp = std::env::temp_dir().join(format!("onepage-ocr-{}-{stamp}.png", std::process::id()));
    scaled
        .save(&tmp)
        .map_err(|e| format!("SAVE_CROP_FAILED: {e}"))?;
    let stdout = run_tesseract(&app, tmp.to_string_lossy().as_ref(), psm).await;
    let _ = std::fs::remove_file(&tmp);
    let (text, confidence, _words) = parse_tesseract_tsv(&stdout?);
    Ok(OcrRegionResult {
        text,
        confidence,
        engine: "tesseract-5".into(),
    })
}

/// 课表格子：截图里「彩色课程块」的矩形范围（原图像素坐标）。
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CourseBlock {
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

/// 找出截图里的彩色课程块（课表格子的底色块）。
///
/// 为什么不靠「教研楼」等文字锚点：地点文字常被拆成独立词、甚至整段丢失，
/// 锚点法会整格漏掉（周一「信号与系统」就是这样漏的）。底色块是几何事实，不会漏。
///
/// 做法：逐像素「有色」掩码 → 4 邻接连通域 → 过滤宽度/高度/实心度。
/// 必须用原分辨率：相邻格子之间只有 2~6px 白缝，先下采样再判色会把相邻格子连成一块。
/// 表头细条（高度不足 120px）会被过滤掉。
pub fn detect_colored_blocks(img: &image::DynamicImage) -> Vec<CourseBlock> {
    const MIN_W: usize = 100;
    const MIN_H: usize = 120;
    const MIN_DENSITY: f64 = 0.45;

    let rgb = img.to_rgb8();
    let (w, h) = rgb.dimensions();
    let dw = w as usize;
    let dh = h as usize;
    let raw = rgb.as_raw();

    // 背景色按「行」估计：手机课表顶部状态栏/标题区的底色可能比课程区更浅，
    // 用全局背景色会把整条标题栏误判成前景，并吞掉顶部课程卡片。
    // 每行取「出现最多的颜色」（量化后）作为该行背景，既适配标题区与课程区的色差，
    // 也不受左右背景渐变影响。
    let mut row_hist = vec![0u32; 4096];
    let mut mask = vec![false; dw * dh];
    for y in 0..dh {
        row_hist.fill(0);
        for x in 0..dw {
            let i = (y * dw + x) * 3;
            let bin = (((raw[i] >> 4) as usize) << 8)
                | (((raw[i + 1] >> 4) as usize) << 4)
                | ((raw[i + 2] >> 4) as usize);
            row_hist[bin] += 1;
        }
        let (bg_bin, _) = row_hist
            .iter()
            .enumerate()
            .max_by_key(|(_, count)| **count)
            .unwrap_or((0, &0));
        let bg_r = (((bg_bin >> 8) & 0xF) * 16 + 8) as i32;
        let bg_g = (((bg_bin >> 4) & 0xF) * 16 + 8) as i32;
        let bg_b = ((bg_bin & 0xF) * 16 + 8) as i32;
        for x in 0..dw {
            let i = (y * dw + x) * 3;
            let dr = raw[i] as i32 - bg_r;
            let dg = raw[i + 1] as i32 - bg_g;
            let db = raw[i + 2] as i32 - bg_b;
            // 距离阈值 18：旧图浅粉卡片与白底约 22，新图浅蓝底与高饱和卡片 >50，
            // 背景自身的 JPEG 噪声通常 <10。
            mask[y * dw + x] = dr * dr + dg * dg + db * db >= 18 * 18;
        }
    }


    // 列方向白缝：截图里相邻星期列之间只有 2~4px 白缝，个别行上有杂色像素会把两列连起来。
    // 整列都很空（占比 < 2%）的 x 一定是「列间白缝」或「整列为空」，先清零，连通域就不会跨列。
    let mut col_count = vec![0usize; dw];
    for y in 0..dh {
        for x in 0..dw {
            if mask[y * dw + x] {
                col_count[x] += 1;
            }
        }
    }
    for x in 0..dw {
        if (col_count[x] as f64) / (dh as f64) < 0.02 {
            for y in 0..dh {
                mask[y * dw + x] = false;
            }
        }
    }

    let mut seen = vec![false; dw * dh];
    let mut out: Vec<CourseBlock> = Vec::new();
    let mut stack: Vec<usize> = Vec::new();
    for start in 0..mask.len() {
        if !mask[start] || seen[start] {
            continue;
        }
        seen[start] = true;
        stack.push(start);
        let (mut minx, mut miny, mut maxx, mut maxy) = (usize::MAX, usize::MAX, 0usize, 0usize);
        let mut count = 0usize;
        while let Some(idx) = stack.pop() {
            count += 1;
            let x = idx % dw;
            let y = idx / dw;
            minx = minx.min(x);
            miny = miny.min(y);
            maxx = maxx.max(x);
            maxy = maxy.max(y);
            if x > 0 {
                let n = idx - 1;
                if mask[n] && !seen[n] {
                    seen[n] = true;
                    stack.push(n);
                }
            }
            if x + 1 < dw {
                let n = idx + 1;
                if mask[n] && !seen[n] {
                    seen[n] = true;
                    stack.push(n);
                }
            }
            if y > 0 {
                let n = idx - dw;
                if mask[n] && !seen[n] {
                    seen[n] = true;
                    stack.push(n);
                }
            }
            if y + 1 < dh {
                let n = idx + dw;
                if mask[n] && !seen[n] {
                    seen[n] = true;
                    stack.push(n);
                }
            }
        }
        let cw = maxx - minx + 1;
        let ch = maxy - miny + 1;
        let density = count as f64 / (cw * ch) as f64;
        if cw >= MIN_W && ch >= MIN_H && density >= MIN_DENSITY {
            out.push(CourseBlock {
                x: minx as u32,
                y: miny as u32,
                width: cw as u32,
                height: ch as u32,
            });
        }
    }
    out.sort_by(|a, b| a.y.cmp(&b.y).then(a.x.cmp(&b.x)));
    out
}

/// 检测截图里的彩色课程块（前端逐块 OCR + 星期/节次由前端按坐标推断）。
#[tauri::command]
pub async fn detect_course_blocks(image_path: String) -> Result<Vec<CourseBlock>, String> {
    // P3：图片解码 + 连通域扫描（CPU 密集）移入 spawn_blocking
    tauri::async_runtime::spawn_blocking(move || {
        let img = image::open(&image_path).map_err(|e| format!("OPEN_IMAGE_FAILED: {e}"))?;
        Ok(detect_colored_blocks(&img))
    })
    .await
    .map_err(|e| format!("DETECT_BLOCKS_FAILED: {e}"))?
}

// TSV 输出：第 12 列为词文本，第 11 列为置信度；过滤空词与 -1 置信度。
// 重要：按 top 坐标把词聚成「视觉行」，行内按 left 排序，再用换行连接。
// 之前直接 join(" ") 会把整张课表压成一行，后面的规则解析只能当一条通知处理。
fn parse_tesseract_tsv(tsv: &str) -> (String, f64, Vec<OcrWord>) {
    let mut words: Vec<(i32, i32, i32, i32, String)> = Vec::new(); // (top, left, width, height, text)
    let mut confs: Vec<f64> = Vec::new();
    for (i, line) in tsv.lines().enumerate() {
        if i == 0 {
            continue; // 表头
        }
        let cols: Vec<&str> = line.split('\t').collect();
        if cols.len() < 12 {
            continue;
        }
        let word = cols[11].trim();
        if word.is_empty() {
            continue;
        }
        if let Ok(conf) = cols[10].parse::<f64>() {
            if conf >= 0.0 {
                confs.push(conf);
            }
        }
        let left = cols[6].parse::<i32>().unwrap_or(0);
        let top = cols[7].parse::<i32>().unwrap_or(0);
        let width = cols[8].parse::<i32>().unwrap_or(0);
        let height = cols[9].parse::<i32>().unwrap_or(0);
        words.push((top, left, width, height, word.to_string()));
    }
    let confidence = if confs.is_empty() {
        0.0
    } else {
        confs.iter().sum::<f64>() / confs.len() as f64 / 100.0
    };

    let out_words: Vec<OcrWord> = words
        .iter()
        .map(|(top, left, width, height, text)| OcrWord {
            text: text.clone(),
            left: *left,
            top: *top,
            width: *width,
            height: *height,
        })
        .collect();

    words.sort_by(|a, b| {
        let ca = a.0 + a.3 / 2;
        let cb = b.0 + b.3 / 2;
        ca.cmp(&cb).then(a.1.cmp(&b.1))
    });
    // 行内元素：(left, top, height, text)
    let mut lines: Vec<Vec<(i32, i32, i32, String)>> = Vec::new();
    let mut centers: Vec<f64> = Vec::new();
    for (top, left, _w, height, text) in words {
        // 按「词框垂直中心」而不是 top 聚行：同一行常被拆成高度不同的框
        // （真实截图里「学」51px、「大」22px，top 差 19px），旧的「top 差 ≤8px」
        // 会把它们拆成两行，拼出「学2大物理1H)」这种错序。
        let center = (top + height / 2) as f64;
        let mut best: Option<usize> = None;
        let mut best_diff = f64::MAX;
        for (index, row_center) in centers.iter().enumerate() {
            let diff = (center - row_center).abs();
            if diff < best_diff {
                best_diff = diff;
                best = Some(index);
            }
        }
        if let Some(index) = best {
            let rep_height = lines[index][0].2;
            // 容差取两个框较小高度的一半（至少 16px，抵消缩放/抗锯齿误差），
            // 这样高框不会吞掉下一行，矮框也能和同行的碎框并在一起。
            let allowed = rep_height.min(height).max(16) as f64 / 2.0;
            if best_diff <= allowed {
                lines[index].push((left, top, height, text));
                let sum: f64 = lines[index]
                    .iter()
                    .map(|(_, t, h, _)| (*t + *h / 2) as f64)
                    .sum();
                centers[index] = sum / lines[index].len() as f64;
                continue;
            }
        }
        lines.push(vec![(left, top, height, text)]);
        centers.push(center);
    }

    let mut rows: Vec<(f64, Vec<(i32, i32, i32, String)>)> =
        centers.into_iter().zip(lines.into_iter()).collect();
    rows.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let text = rows
        .into_iter()
        .map(|(_, mut line)| {
            line.sort_by_key(|item| item.0);
            // 括号型后缀（如 chi_sim 把「(H)」误识成「1H)」）稳定排到行尾，
            // 避免它按 left 插在课程名中间，拼出「大1H)学物理2」。
            let is_paren_suffix = |t: &str| {
                (t.ends_with(')') || t.ends_with('）'))
                    && !t.starts_with('(')
                    && !t.starts_with('（')
            };
            let (mut normal, suffix): (Vec<_>, Vec<_>) =
                line.into_iter().partition(|item| !is_paren_suffix(&item.3));
            normal.extend(suffix);
            normal
                .into_iter()
                .map(|item| item.3)
                .collect::<Vec<_>>()
                .join(" ")
        })
        .collect::<Vec<_>>()
        .join("\n");
    (text, confidence, out_words)
}

#[tauri::command]
pub fn set_autostart(app: tauri::AppHandle, enabled: bool) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    let autolaunch = app.autolaunch();
    if enabled {
        autolaunch.enable().map_err(|e| e.to_string())?;
    } else {
        autolaunch.disable().map_err(|e| e.to_string())?;
    }
    Ok(true)
}

// 规格 2.3 口径的快捷键写法（Ctrl+Shift+N）归一化为 global-hotkey 键名（KeyN/Digit1/F1…）
fn normalize_accelerator(acc: &str) -> String {
    acc.split('+')
        .map(|part| {
            let p = part.trim();
            if p.len() == 1 {
                let c = p.chars().next().unwrap().to_ascii_uppercase();
                if c.is_ascii_alphabetic() {
                    return format!("Key{c}");
                }
                if c.is_ascii_digit() {
                    return format!("Digit{c}");
                }
            }
            p.to_string()
        })
        .collect::<Vec<_>>()
        .join("+")
}

#[tauri::command]
pub fn register_shortcut(app: tauri::AppHandle, accelerator: String) -> Result<bool, String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
    if accelerator.trim().is_empty() {
        return Err("INVALID_ACCELERATOR: 空快捷键".into());
    }
    let shortcut: Shortcut = normalize_accelerator(&accelerator)
        .parse()
        .map_err(|e| format!("INVALID_ACCELERATOR: {accelerator}（{e}）"))?;
    // 同一组合重复注册（设置页与 B1 页面各注册一次）视为成功：先注销再注册
    let _ = app.global_shortcut().unregister(shortcut);
    app.global_shortcut()
        .register(shortcut)
        .map_err(|e| format!("SHORTCUT_CONFLICT: {e}"))?;
    Ok(true)
}

#[tauri::command]
pub fn unregister_shortcut(app: tauri::AppHandle, accelerator: String) -> Result<bool, String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut};
    let shortcut: Shortcut = normalize_accelerator(&accelerator)
        .parse()
        .map_err(|e| format!("INVALID_ACCELERATOR: {accelerator}（{e}）"))?;
    app.global_shortcut()
        .unregister(shortcut)
        .map_err(|e| e.to_string())?;
    Ok(true)
}

// 快速录入小窗（B1）：已存在则唤回，否则按 jcy 约定创建
// label=quick-capture、url=index.html?window=quick-capture、520×132、置顶
pub fn show_quick_capture(app: &tauri::AppHandle) -> Result<(), String> {
    use tauri::{Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
    if let Some(win) = app.get_webview_window("quick-capture") {
        win.show().map_err(|e| e.to_string())?;
        win.set_focus().map_err(|e| e.to_string())?;
    } else {
        WebviewWindowBuilder::new(
            app,
            "quick-capture",
            WebviewUrl::App("index.html?window=quick-capture".into()),
        )
        .title("快速录入")
        .inner_size(520.0, 160.0)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .build()
        .map_err(|e| format!("QUICK_CAPTURE_WINDOW_FAILED: {e}"))?;
    }
    app.emit("quick-capture:open", ())
        .map_err(|e| e.to_string())?;
    Ok(())
}

// 注意：必须为 async 命令。Windows 上同步命令里建窗会与事件循环互相等待（表现为空白窗口）
#[tauri::command]
pub async fn open_quick_capture(app: tauri::AppHandle) -> Result<bool, String> {
    show_quick_capture(&app)?;
    Ok(true)
}

// AI Key 等机密：Windows 凭据管理器（keyring windows-native）
const SECRET_SERVICE: &str = "StudentWorkbench";

#[tauri::command]
pub fn secret_save(name: String, value: String) -> Result<bool, String> {
    if name.trim().is_empty() {
        return Err("INVALID_NAME: 机密名称不能为空".into());
    }
    let entry = keyring::Entry::new(SECRET_SERVICE, &name).map_err(|e| e.to_string())?;
    entry.set_password(&value).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn secret_load(name: String) -> Result<Option<String>, String> {
    let entry = keyring::Entry::new(SECRET_SERVICE, &name).map_err(|e| e.to_string())?;
    match entry.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

// 关闭按钮行为（用户设置可调）：tray=最小化到托盘（默认）；exit=直接退出
#[tauri::command]
pub fn set_close_behavior(behavior: String) -> Result<bool, String> {
    use std::sync::atomic::Ordering;
    match behavior.as_str() {
        "tray" => crate::CLOSE_TO_TRAY.store(true, Ordering::Relaxed),
        "exit" => crate::CLOSE_TO_TRAY.store(false, Ordering::Relaxed),
        _ => return Err(format!("INVALID_BEHAVIOR: {behavior}（仅支持 tray/exit）")),
    }
    Ok(true)
}

/* ---------------- BUG-013 运行期防线：前端加载 watchdog ----------------
 * R2：超时 8s → 30s，且不再无条件 app.exit(1)。慢机上前端可能 >8s 才挂载，
 *     硬退出会把「慢」变成「打不开」：30s 后弹 MB_YESNO（是=继续等待 / 否=写日志并退出）。
 * R4：启动先读 exe 同目录的 BUILD_UNSAFE（build.rs 在 release 构建时写入），
 *     存在则立即提示「构建方式错误」，不必空等 30s。
 */

// 前端挂载后必须 invoke 一次；watchdog 在 FRONTEND_READY 置 true 时退出。
static FRONTEND_READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub fn frontend_ready() -> bool {
    FRONTEND_READY.store(true, std::sync::atomic::Ordering::Relaxed);
    true
}

const WATCHDOG_TIMEOUT_SECS: u64 = 30;

fn unsafe_marker_path() -> Option<std::path::PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("BUILD_UNSAFE")))
}

pub fn start_frontend_watchdog(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        // R4：坏构建标记——立即可见提示，不必空等 30s。
        // 失败路径：弹窗失败（无桌面会话）仅影响可见性，crash log 仍写入，行为不静默。
        if let Some(marker) = unsafe_marker_path() {
            if marker.exists() {
                crate::write_crash_log(
                    "frontend-watchdog",
                    "BUILD_UNSAFE 标记存在：产物由裸 cargo build --release 产出，前端资产可能未内嵌",
                );
                show_message(
                    "寸页流年 · OnePage 构建方式错误",
                    "该程序由不支持的构建方式产出（裸 cargo build --release），前端资源可能缺失。\n\n若界面空白，请用 scripts/build-release.ps1（pnpm tauri build --no-bundle）重新构建。\n\n点击「确定」后继续等待前端加载。",
                    MB_OK | MB_ICONERROR | MB_SETFOREGROUND | MB_TOPMOST,
                );
            }
        }

        let mut waited = 0u64;
        loop {
            std::thread::sleep(std::time::Duration::from_secs(1));
            if FRONTEND_READY.load(std::sync::atomic::Ordering::Relaxed) {
                return; // 前端已加载，放行
            }
            waited += 1;
            if waited < WATCHDOG_TIMEOUT_SECS {
                continue;
            }
            crate::write_crash_log(
                "frontend-watchdog",
                "30s 内未收到 frontend_ready：前端未加载（疑似裸 cargo build 产物，前端指向 dev server）",
            );
            // R2：非致命。是=继续等待；否=退出并保留日志。
            let choice = show_message(
                "寸页流年 · OnePage 启动缓慢",
                "前端在 30 秒内仍未加载完成。\n\n「是」= 继续等待（前端就绪后自动进入）\n「否」= 立即退出（日志已写入）\n\n若界面一直空白，请用 scripts/build-release.ps1 重新构建。",
                MB_YESNO | MB_ICONWARNING | MB_SETFOREGROUND | MB_TOPMOST,
            );
            if choice == IDNO {
                app.exit(1);
                return;
            }
            // 用户选择继续等待：不再重复弹窗，只等 ready。
            // 若前端始终不 ready，界面空白是用户显式选择的结果（已写 crash log），非静默失败。
            loop {
                std::thread::sleep(std::time::Duration::from_secs(1));
                if FRONTEND_READY.load(std::sync::atomic::Ordering::Relaxed) {
                    return;
                }
            }
        }
    });
}

#[cfg(target_os = "windows")]
fn show_message(title: &str, msg: &str, flags: u32) -> i32 {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }
    unsafe {
        MessageBoxW(
            ptr::null_mut(),
            wide(msg).as_ptr(),
            wide(title).as_ptr(),
            flags,
        )
    }
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(hwnd: *mut core::ffi::c_void, text: *const u16, caption: *const u16, utype: u32) -> i32;
}

#[cfg(target_os = "windows")]
const MB_OK: u32 = 0x0;
#[cfg(target_os = "windows")]
const MB_YESNO: u32 = 0x4;
#[cfg(target_os = "windows")]
const MB_ICONERROR: u32 = 0x10;
#[cfg(target_os = "windows")]
const MB_ICONWARNING: u32 = 0x30;
#[cfg(target_os = "windows")]
const MB_SETFOREGROUND: u32 = 0x10000;
#[cfg(target_os = "windows")]
const MB_TOPMOST: u32 = 0x40000;
#[cfg(target_os = "windows")]
const IDNO: i32 = 7;
#[cfg(not(target_os = "windows"))]
fn show_message(title: &str, msg: &str, _flags: u32) -> i32 {
    eprintln!("{title}: {msg}");
    6 // 非 Windows：等同「继续等待」，避免无提示退出
}

/* ---------------- 文档导入课表（PDF / Word / Excel / CSV / TXT） ---------------- */

const DOCUMENT_EXTENSIONS: &[&str] = &["pdf", "docx", "xlsx", "xls", "csv", "txt", "md", "text"];
/// 80MB：课程表文档远小于此；限制上限避免误选大文件把内存打满
const MAX_DOCUMENT_BYTES: u64 = 80 * 1024 * 1024;

/// 读取用户通过文件选择器选中的文档，返回原始字节（ArrayBuffer 走 IPC，避免 JSON 数组膨胀）。
#[tauri::command]
pub fn read_document_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    let file_path = std::path::Path::new(&path);
    let extension = file_path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default();
    if !DOCUMENT_EXTENSIONS.contains(&extension.as_str()) {
        return Err(format!(
            "UNSUPPORTED_DOCUMENT_TYPE: .{extension}（支持 pdf/docx/xlsx/xls/csv/txt）"
        ));
    }
    let metadata = fs::metadata(file_path).map_err(|e| format!("READ_DOCUMENT_FAILED: {e}"))?;
    if !metadata.is_file() {
        return Err("READ_DOCUMENT_FAILED: 不是文件".into());
    }
    if metadata.len() > MAX_DOCUMENT_BYTES {
        return Err(format!(
            "DOCUMENT_TOO_LARGE: {}MB（上限 {}MB）",
            metadata.len() / 1024 / 1024,
            MAX_DOCUMENT_BYTES / 1024 / 1024
        ));
    }
    let bytes = fs::read(file_path).map_err(|e| format!("READ_DOCUMENT_FAILED: {e}"))?;
    Ok(tauri::ipc::Response::new(bytes))
}

static TEMP_IMAGE_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn doc_temp_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("TEMP_DIR_FAILED: {e}"))?
        .join("doc-import");
    fs::create_dir_all(&dir).map_err(|e| format!("TEMP_DIR_FAILED: {e}"))?;
    Ok(dir)
}

/// 扫描版 PDF 的页面图片落盘（系统 OCR / 彩色块检测都按文件路径工作）。
#[tauri::command]
pub fn save_temp_image(app: tauri::AppHandle, data: Vec<u8>) -> Result<String, String> {
    if data.is_empty() {
        return Err("SAVE_TEMP_IMAGE_FAILED: 图片数据为空".into());
    }
    let dir = doc_temp_dir(&app)?;
    let millis = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|duration| duration.as_millis())
        .unwrap_or(0);
    let seq = TEMP_IMAGE_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let path = dir.join(format!("page-{millis}-{seq}.jpg"));
    fs::write(&path, &data).map_err(|e| format!("SAVE_TEMP_IMAGE_FAILED: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// 删除本模块自己生成的临时页面图；只允许删除缓存 doc-import 目录内的文件。
#[tauri::command]
pub fn remove_temp_image(app: tauri::AppHandle, path: String) -> Result<bool, String> {
    let dir = doc_temp_dir(&app)?;
    let canonical_dir = fs::canonicalize(&dir).unwrap_or(dir);
    let canonical_path = fs::canonicalize(&path).map_err(|e| format!("REMOVE_TEMP_IMAGE_FAILED: {e}"))?;
    if !canonical_path.starts_with(&canonical_dir) {
        return Err("REMOVE_TEMP_IMAGE_REFUSED: 路径不在文档导入临时目录内".into());
    }
    fs::remove_file(&canonical_path).map_err(|e| format!("REMOVE_TEMP_IMAGE_FAILED: {e}"))?;
    Ok(true)
}

/* ---------------- 验收单测（T4.1/T4.2 判定逻辑） ---------------- */
#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sw-test-{}-{}", std::process::id(), tag));
        fs::create_dir_all(&d).expect("create tmp dir");
        d
    }

    // 测试临时文件清理失败无实际影响（%TEMP% 定期由系统清理），故允许忽略结果
    fn cleanup(dir: &PathBuf) {
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn head_rejects_plain_text() {
        let dir = tmp_dir("head-txt");
        let p = dir.join("not-a-db.txt");
        fs::write(&p, b"hello world, this is plain text").unwrap();
        let err = check_sqlite_head(&p).unwrap_err();
        assert!(err.starts_with("INVALID_SQLITE_FILE"), "unexpected: {err}");
        cleanup(&dir);
    }

    #[test]
    fn head_rejects_short_file() {
        let dir = tmp_dir("head-short");
        let p = dir.join("short.db");
        fs::write(&p, b"SQLite fo").unwrap(); // 9 字节 < 16
        let err = check_sqlite_head(&p).unwrap_err();
        assert!(err.starts_with("INVALID_SQLITE_FILE"), "unexpected: {err}");
        cleanup(&dir);
    }

    #[test]
    fn quick_check_accepts_real_db_rejects_truncated() {
        // 用 tauri 自带的 async runtime（不新增 tokio 依赖）
        tauri::async_runtime::block_on(async {
        let dir = tmp_dir("qc");
        let good = dir.join("good.db");
        {
            use sqlx::ConnectOptions;
            use std::str::FromStr;
            let url = format!("sqlite:{}", good.to_string_lossy());
            let opts = sqlx::sqlite::SqliteConnectOptions::from_str(&url)
                .unwrap()
                .create_if_missing(true);
            let mut conn = opts.connect().await.unwrap();
            sqlx::query("CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT)")
                .execute(&mut conn)
                .await
                .unwrap();
            sqlx::query("INSERT INTO t(v) VALUES ('x')")
                .execute(&mut conn)
                .await
                .unwrap();
        }
        quick_check_file(&good).await.expect("real db should pass");

        // 截断副本：前 64 字节（头完整、页内容缺失）——头校验放过，quick_check 必须拦下
        let bad = dir.join("truncated.db");
        let data = fs::read(&good).unwrap();
        fs::write(&bad, &data[..data.len().min(64)]).unwrap();
        check_sqlite_head(&bad).expect("truncated copy keeps valid head");
        let err = quick_check_file(&bad).await.unwrap_err();
        assert!(err.starts_with("CORRUPT_SQLITE_FILE"), "unexpected: {err}");
        cleanup(&dir);
        })
    }

    // T3.2 判定本质：WAL 未合并时直接 copy 会丢数据；checkpoint 后 copy 自包含
    #[test]
    fn checkpoint_merges_wal_before_copy() {
        tauri::async_runtime::block_on(async {
        use sqlx::ConnectOptions;
        use std::str::FromStr;
        let dir = tmp_dir("wal");
        let db = dir.join("sw.db");
        let url = format!("sqlite:{}", db.to_string_lossy());

        // conn1 保持打开：写入停在 WAL，主文件不含新数据（模拟应用运行中）
        let opts = sqlx::sqlite::SqliteConnectOptions::from_str(&url)
            .unwrap()
            .create_if_missing(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal);
        let mut conn1 = opts.connect().await.unwrap();
        sqlx::query("CREATE TABLE t(id INTEGER PRIMARY KEY, v TEXT)")
            .execute(&mut conn1).await.unwrap();
        sqlx::query("INSERT INTO t(v) VALUES ('wal-row')")
            .execute(&mut conn1).await.unwrap();

        // 对照组：未 checkpoint 直接 copy → 副本查不到该表/该行
        let copy1 = dir.join("copy-without-checkpoint.db");
        fs::copy(&db, &copy1).unwrap();
        {
            let opts2 = sqlx::sqlite::SqliteConnectOptions::from_str(
                &format!("sqlite:{}", copy1.to_string_lossy()),
            )
            .unwrap()
            .read_only(true);
            let mut c = opts2.connect().await.unwrap();
            let r: Result<Vec<(String,)>, _> =
                sqlx::query_as("SELECT v FROM t").fetch_all(&mut c).await;
            let n = r.map(|rows| rows.len()).unwrap_or(0);
            assert_eq!(n, 0, "未 checkpoint 的副本不应包含 WAL 数据（n={n}）");
        }

        // 修复路径：checkpoint 合并后 copy → 副本包含数据
        checkpoint_wal_at(&dir).await.expect("checkpoint");
        let copy2 = dir.join("copy-after-checkpoint.db");
        fs::copy(&db, &copy2).unwrap();
        {
            let opts3 = sqlx::sqlite::SqliteConnectOptions::from_str(
                &format!("sqlite:{}", copy2.to_string_lossy()),
            )
            .unwrap()
            .read_only(true);
            let mut c = opts3.connect().await.unwrap();
            let rows: Vec<(String,)> = sqlx::query_as("SELECT v FROM t")
                .fetch_all(&mut c).await.unwrap();
            assert_eq!(rows.len(), 1, "checkpoint 后副本必须含 WAL 数据");
            assert_eq!(rows[0].0, "wal-row");
        }

        drop(conn1);
        cleanup(&dir);
        })
    }

    /* ---------------- 彩色课程块检测（课表漏格问题的根治） ---------------- */
    #[test]
    fn colored_block_detection_finds_course_cells_and_skips_header() {
        use image::{Rgb, RgbImage};
        // 白底画布：3 个课程格 + 1 个「表头细条」（应被过滤）
        let mut canvas = RgbImage::from_pixel(600, 900, Rgb([255, 255, 255]));
        let paint = |img: &mut RgbImage, x: u32, y: u32, w: u32, h: u32, c: [u8; 3]| {
            for py in y..(y + h) {
                for px in x..(x + w) {
                    img.put_pixel(px, py, Rgb(c));
                }
            }
        };
        paint(&mut canvas, 100, 50, 180, 80, [200, 220, 255]); // 表头细条
        paint(&mut canvas, 100, 300, 180, 300, [210, 230, 255]); // 课程格 1
        paint(&mut canvas, 100, 650, 180, 180, [215, 235, 220]); // 课程格 2
        paint(&mut canvas, 360, 300, 180, 180, [240, 225, 245]); // 课程格 3

        let blocks = detect_colored_blocks(&image::DynamicImage::ImageRgb8(canvas));
        assert_eq!(blocks.len(), 3, "表头细条不该算课程格：{blocks:?}");
        // 按 y、x 排序：课程格 1、课程格 3 在同一行，再往下是课程格 2
        assert!((blocks[0].x as i64 - 100).abs() <= 2 && (blocks[0].y as i64 - 300).abs() <= 2);
        assert!((blocks[1].x as i64 - 360).abs() <= 2 && (blocks[1].y as i64 - 300).abs() <= 2);
        assert_eq!(blocks[2].y, 650);
    }

    #[test]
    fn colored_block_detection_on_real_timetable_fixture() {
        // 真实截图不入库（隐私），存在时才跑：1080x2518 的课表应恰好 12 个课程格
        let p = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../fixtures/ocr-samples/course-table-2.jpg");
        if !p.exists() {
            eprintln!("SKIP: fixture missing at {}", p.display());
            return;
        }
        let img = image::open(&p).expect("open fixture");
        let blocks = detect_colored_blocks(&img);
        assert_eq!(blocks.len(), 12, "应识别出 12 个课程格，实际：{blocks:?}");
        // 12 个格子里最大的高度应接近 3 个节次（勿把整列连成一块）
        let max_h = blocks.iter().map(|b| b.height).max().unwrap();
        assert!(max_h < 700, "课程格不应跨越整列（max_h={max_h}）");
    }

    /// 真实截图里「大学物理2(H)」被拆成高度不同的碎框（「学」51px、「大」22px）。
    /// 行聚类必须把「大/学/物理/2」归回一行并按 left 排序，否则会拼成「学2大物理1H)」。
    #[test]
    fn parse_tsv_keeps_split_boxes_in_visual_order() {
        let header = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";
        let rows = [
            (775i32, 739i32, 26i32, 51i32, "学"),
            (842, 739, 10, 51, "2"),
            (744, 758, 106, 22, "大"),
            (800, 758, 42, 22, "物理"),
            (768, 766, 45, 46, "1H)"),
        ];
        let mut tsv = String::from(header);
        for (i, (left, top, width, height, text)) in rows.iter().enumerate() {
            tsv.push('\n');
            tsv.push_str(&format!(
                "5\t1\t1\t1\t1\t{}\t{}\t{}\t{}\t{}\t95\t{}",
                i + 1,
                left,
                top,
                width,
                height,
                text
            ));
        }
        let (text, _conf, words) = parse_tesseract_tsv(&tsv);
        assert_eq!(words.len(), 5);
        let first = text.lines().next().unwrap_or("");
        // 同一视觉行按 left 排序：大(744) < 学(775) < 物理(800) < 2(842)
        let pos_da = first.find('大').expect("含「大」");
        let pos_xue = first.find('学').expect("含「学」");
        let pos_wu = first.find("物理").expect("含「物理」");
        let pos_two = first.find('2').expect("含「2」");
        assert!(
            pos_da < pos_xue && pos_xue < pos_wu && pos_wu < pos_two,
            "碎框顺序错误：{first}"
        );
        // 括号型后缀「1H)」应排在名称之后（行尾或独立成行），不能插在「大/学」之间
        let paren_pos = first.find("1H)");
        assert!(
            paren_pos.map_or(true, |pos| pos > pos_two),
            "「1H)」不应插在名称中间：{first}"
        );
    }

    /// 诊断：手机版课表 App（卡片式、只有节次数字轴）的彩色块检测结果。
    #[test]
    fn probe_mobile_table_blocks() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("ocr-samples")
            .join("new-table-20261126.jpg");
        if !path.exists() {
            eprintln!("skip: fixture missing at {}", path.display());
            return;
        }
        let img = image::open(&path).expect("open fixture");
        let (w, h) = image::GenericImageView::dimensions(&img);
        let blocks = detect_colored_blocks(&img);
        eprintln!("[blocks] image={w}x{h} count={}", blocks.len());
        for block in &blocks {
            eprintln!(
                "  x={} y={} w={} h={} center=({:.0},{:.0})",
                block.x,
                block.y,
                block.width,
                block.height,
                block.x as f64 + block.width as f64 / 2.0,
                block.y as f64 + block.height as f64 / 2.0
            );
        }
    }

    /// 手机课表左侧节次数字轴：投影应得到 1..11 共 11 段，跳过「午一/午二」与底部导航。
    #[test]
    fn section_axis_on_mobile_table() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("ocr-samples")
            .join("new-table-20261126.jpg");
        if !path.exists() {
            eprintln!("skip: fixture missing at {}", path.display());
            return;
        }
        let marks = ocr_section_axis(path.to_string_lossy().to_string()).expect("section axis");
        eprintln!(
            "[axis] {:?}",
            marks
                .iter()
                .map(|m| (m.section, m.top, m.height))
                .collect::<Vec<_>>()
        );
        assert!(marks.len() >= 10, "节次轴段数过少：{marks:?}");
        assert_eq!(marks[0].section, 1);
        assert!(marks.iter().any(|m| m.section == 11), "缺少第 11 节");
    }

    /// 诊断：把手机课表粘连块按列宽/行高拆开后，逐卡 OCR 能否得到课程名/地点。
    #[test]
    fn probe_mobile_cells() {
        use image::GenericImageView;
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("ocr-samples")
            .join("new-table-20261126.jpg");
        if !path.exists() {
            eprintln!("skip: fixture missing at {}", path.display());
            return;
        }
        let img = image::open(&path).expect("open fixture");
        let (w, h) = img.dimensions();
        let mut blocks = detect_colored_blocks(&img);
        blocks.retain(|b| b.width >= 40 && b.height >= 40);
        blocks.retain(|b| !(b.width as f64 > w as f64 * 0.5 && b.y < (h as f64 * 0.12) as u32));
        blocks.retain(|b| {
            !(b.y > (h as f64 * 0.8) as u32
                && b.width < (w as f64 * 0.2) as u32
                && b.height < (h as f64 * 0.1) as u32)
        });
        if blocks.len() < 2 {
            eprintln!("skip: too few blocks");
            return;
        }
        let mut widths: Vec<u32> = blocks.iter().map(|b| b.width).collect();
        widths.sort_unstable();
        let colw = widths[(widths.len() - 1) / 2];
        let mut heights: Vec<u32> = blocks.iter().map(|b| b.height).collect();
        heights.sort_unstable();
        let rowh = heights[(heights.len() - 1) / 2];

        let mut cells: Vec<(u32, u32, u32, u32)> = Vec::new();
        for block in &blocks {
            let cols = if block.width as f64 > colw as f64 * 1.6 {
                ((block.width as f64 / colw as f64).round() as u32).max(2)
            } else {
                1
            };
            let rows = if block.height as f64 > rowh as f64 * 1.6 {
                ((block.height as f64 / rowh as f64).round() as u32).max(2)
            } else {
                1
            };
            let cw = block.width / cols;
            let ch = block.height / rows;
            for r in 0..rows {
                for c in 0..cols {
                    cells.push((block.x + c * cw, block.y + r * ch, cw, ch));
                }
            }
        }
        eprintln!(
            "[cells] blocks={} cells={} img={w}x{h} colw={colw} rowh={rowh}",
            blocks.len(),
            cells.len()
        );
        for (i, (x, y, cw, ch)) in cells.iter().enumerate() {
            let crop = img.crop_imm(*x, *y, *cw, *ch).to_rgb8();
            let scaled = image::imageops::resize(
                &crop,
                cw * 3,
                ch * 3,
                image::imageops::FilterType::CatmullRom,
            );
            let mut png: Vec<u8> = Vec::new();
            if scaled
                .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
                .is_err()
            {
                continue;
            }
            match crate::win_ocr::recognize_image_bytes(&png) {
                Ok((text, _)) => eprintln!(
                    "[cell {i}] {cw}x{ch}@{x},{y} => {}",
                    text.lines()
                        .filter(|line| !line.trim().is_empty())
                        .collect::<Vec<_>>()
                        .join(" | ")
                ),
                Err(e) => eprintln!("[cell {i}] ERR {e}"),
            }
        }
    }

    /// 诊断：新图（浅蓝背景、七列卡片、@校区地点）的块检测。
    #[test]
    fn probe_new_table_3_blocks() {
        use image::GenericImageView;
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("ocr-samples")
            .join("new-table-3.jpg");
        if !path.exists() {
            eprintln!("skip: fixture missing");
            return;
        }
        let img = image::open(&path).expect("open fixture");
        let (w, h) = img.dimensions();
        let blocks = detect_colored_blocks(&img);
        eprintln!("[blocks3] {w}x{h} count={}", blocks.len());
        for block in &blocks {
            eprintln!(
                "  x={} y={} w={} h={} center=({:.0},{:.0})",
                block.x,
                block.y,
                block.width,
                block.height,
                block.x as f64 + block.width as f64 / 2.0,
                block.y as f64 + block.height as f64 / 2.0
            );
        }
    }

    /// 诊断：新图 10 个卡片的逐卡 OCR 文本（@校区地点格式）。
    #[test]
    fn probe_new_table_3_cells() {
        use image::GenericImageView;
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("ocr-samples")
            .join("new-table-3.jpg");
        if !path.exists() {
            eprintln!("skip: fixture missing");
            return;
        }
        let img = image::open(&path).expect("open fixture");
        let blocks = detect_colored_blocks(&img);
        for (index, block) in blocks.iter().enumerate() {
            let crop = img
                .crop_imm(block.x, block.y, block.width, block.height)
                .to_rgb8();
            let scaled = image::imageops::resize(
                &crop,
                block.width * 3,
                block.height * 3,
                image::imageops::FilterType::CatmullRom,
            );
            let mut png: Vec<u8> = Vec::new();
            if scaled
                .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
                .is_err()
            {
                continue;
            }
            match crate::win_ocr::recognize_image_bytes(&png) {
                Ok((text, _)) => eprintln!(
                    "[card {index}] {}x{}@({},{}) => {}",
                    block.width,
                    block.height,
                    block.x,
                    block.y,
                    text.lines()
                        .filter(|line| !line.trim().is_empty())
                        .collect::<Vec<_>>()
                        .join(" | ")
                ),
                Err(e) => eprintln!("[card {index}] ERR {e}"),
            }
        }
    }

    #[test]
    fn probe_new_table_3_axis() {
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
            .join("ocr-samples")
            .join("new-table-3.jpg");
        if !path.exists() {
            eprintln!("skip: fixture missing");
            return;
        }
        let marks = ocr_section_axis(path.to_string_lossy().to_string()).expect("axis");
        eprintln!(
            "[axis3] {:?}",
            marks
                .iter()
                .map(|m| (m.section, m.top, m.height))
                .collect::<Vec<_>>()
        );
        assert!(marks.len() >= 10, "节次轴段数过少：{marks:?}");
    }
}
#[cfg(test)]
mod tx_whitelist_tests {
    use super::validate_tx_statement;

    #[test]
    fn allows_parameterized_write_statements() {
        assert!(validate_tx_statement("INSERT INTO tasks(id, title) VALUES(?, ?)").is_ok());
        assert!(validate_tx_statement("UPDATE tasks SET title = ? WHERE id = ?").is_ok());
        assert!(validate_tx_statement("DELETE FROM tasks WHERE id = ?").is_ok());
        // 小写与前导空白同样允许
        assert!(validate_tx_statement("  update tasks set progress = 1 where id = 'x'").is_ok());
    }

    #[test]
    fn rejects_non_write_statements() {
        for sql in [
            "SELECT * FROM tasks",
            "DROP TABLE tasks",
            "PRAGMA journal_mode = WAL",
            "ATTACH DATABASE '/tmp/x' AS x",
            "COMMIT",
            "BEGIN IMMEDIATE",
            "WITH x AS (SELECT 1) DELETE FROM tasks",
            "",
            "   ",
        ] {
            assert!(validate_tx_statement(sql).is_err(), "应拒绝: {sql}");
        }
    }

    #[test]
    fn rejects_multi_statement_but_allows_semicolon_in_literals() {
        // 多语句拼接拒绝
        assert!(validate_tx_statement("DELETE FROM tasks; DROP TABLE tasks").is_err());
        assert!(validate_tx_statement("UPDATE tasks SET title='a'; SELECT 1").is_err());
        // 字符串字面量内的分号是合法数据（任务标题含分号）
        assert!(validate_tx_statement("INSERT INTO tasks(id, title) VALUES('1', 'a;b')").is_ok());
        // 转义单引号 '' 后的分号仍在字面量内
        assert!(
            validate_tx_statement("INSERT INTO tasks(id, title) VALUES('1', 'it''s;a')").is_ok()
        );
        // 双引号标识符内的分号不视为语句分隔
        assert!(validate_tx_statement("UPDATE tasks SET title = ? WHERE \"weird;col\" = 1").is_ok());
        // 末尾分号允许（含多个结尾分号）
        assert!(validate_tx_statement("DELETE FROM tasks WHERE id = 'x';").is_ok());
        assert!(validate_tx_statement("DELETE FROM tasks WHERE id = 'x'; ;").is_ok());
    }
}
