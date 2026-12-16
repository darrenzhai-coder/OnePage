// 到期任务系统通知（规格书行 898/955）+ 免打扰拦截（行 950）
//
// 独立后台线程：每 60s 经 tauri-plugin-sql 持有的连接池读 SQLite，
// 对「今天到期、未完成、本次运行未提醒过」的任务弹系统通知。
// 读取 settings 的 notification.enabled / notification.category.task /
// notification.dnd.start / notification.dnd.end；免打扰支持跨零点（如 22:00–07:00）。
// 点击通知：聚焦主窗口并按任务 id 打开详情（D2-1）；取不到 id 时退化为跳任务页。

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicI32, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::json;
use sqlx::Row;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_sql::{DbInstances, DbPool};

const DB_KEY: &str = "sqlite:sw.db";
const TICK: Duration = Duration::from_secs(60);

// D2-1（规格书行 898「点击通知能定位任务」）：
// 点击回调只读得回通知的 i32 标识（ActionPerformed::notification().id()），
// 而任务 id 是 UUID 字符串，因此发通知时先在这里登记 「通知 id → 任务 id」 的反查表。
// 用 Mutex<Option<HashMap>> 是因为 HashMap::new() 不是 const fn，无法直接放进 static。
static REMINDER_TASKS: Mutex<Option<HashMap<i32, String>>> = Mutex::new(None);
// 通知标识生成器：从 1 单调递增，仅本次运行内有效（不落库）
static NEXT_NOTIFICATION_ID: AtomicI32 = AtomicI32::new(1);
// 反查表容量上限：超过就清空。最坏后果是少数旧通知点击后退化为「只打开任务页」，
// 不会有内存无界增长（后台线程每 60s 可能新增若干条）。
const REMINDER_MAP_CAP: usize = 512;

fn remember_task(notification_id: i32, task_id: &str) {
    if let Ok(mut guard) = REMINDER_TASKS.lock() {
        let map = guard.get_or_insert_with(HashMap::new);
        if map.len() >= REMINDER_MAP_CAP {
            map.clear();
        }
        map.insert(notification_id, task_id.to_string());
    }
}

fn task_for_notification(notification_id: i32) -> Option<String> {
    REMINDER_TASKS
        .lock()
        .ok()
        .and_then(|g| g.as_ref().and_then(|m| m.get(&notification_id).cloned()))
}

/// 由 lib.rs setup 调用：注册点击回调并拉起后台巡检线程
pub fn start(app: &AppHandle) {
    // 点击系统通知 → 聚焦主窗 + 按任务 id 定位；取不到 id 时退化为「只打开任务页」
    let handle = app.clone();
    let _ = app.notification().on_action(move |action| {
        crate::focus_main_window(&handle);
        let task_id = action
            .notification()
            .and_then(|n| task_for_notification(n.id()));
        match task_id {
            Some(id) => {
                let _ = handle.emit("notification:open-task", json!({ "taskId": id }));
            }
            None => {
                // 失败路径：拿不到任务 id（例如通知被系统合并、或反查表已清空）时
                // 仍然打开任务页，用户不会觉得点击没反应
                let _ = handle.emit("notification:open-tasks", ());
            }
        }
    });

    let handle = app.clone();
    std::thread::spawn(move || {
        let mut reminded: HashSet<String> = HashSet::new();
        let mut last_day = String::new();
        loop {
            std::thread::sleep(TICK);
            tauri::async_runtime::block_on(tick(&handle, &mut reminded, &mut last_day));
        }
    });
}

async fn tick(app: &AppHandle, reminded: &mut HashSet<String>, last_day: &mut String) {
    // 前端首次 Database.load 后连接池才存在；未就绪时本轮跳过
    let pool = {
        let instances = app.state::<DbInstances>();
        let guard = instances.0.read().await;
        match guard.get(DB_KEY) {
            Some(DbPool::Sqlite(pool)) => pool.clone(),
            _ => return,
        }
    };

    // 本地日期/时刻由 SQLite 按系统时区计算，避免在 Rust 侧处理时区
    let now_row = match sqlx::query("SELECT date('now','localtime') AS d, time('now','localtime') AS t")
        .fetch_one(&pool)
        .await
    {
        Ok(r) => r,
        Err(_) => return,
    };
    let day: String = now_row.get("d");
    let clock: String = now_row.get("t"); // HH:MM:SS
    if day != *last_day {
        reminded.clear();
        *last_day = day.clone();
    }

    // P3：设置读取失败不得按「默认全开」继续弹通知——记录并跳过本轮
    let settings = match sqlx::query("SELECT key, value FROM settings WHERE key LIKE 'notification.%'")
        .fetch_all(&pool)
        .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("[notifier] 读取通知设置失败，本轮跳过: {e}");
            return;
        }
    };
    let get = |k: &str| -> Option<String> {
        settings
            .iter()
            .find(|r| r.get::<String, _>("key") == k)
            .map(|r| r.get::<String, _>("value"))
    };
    // 任一开关显式关闭（'0'）则跳过；键缺失按默认开启
    if get("notification.enabled").as_deref() == Some("0") {
        return;
    }
    if get("notification.category.task").as_deref() == Some("0") {
        return;
    }
    let dnd_start = get("notification.dnd.start").unwrap_or_default();
    let dnd_end = get("notification.dnd.end").unwrap_or_default();
    if in_dnd(&clock, &dnd_start, &dnd_end) {
        return;
    }

    // P3：任务查询失败同样显式记录，不静默当作「今天没有到期任务」
    let tasks = match sqlx::query(
        "SELECT id, title FROM tasks WHERE deleted_at IS NULL AND status <> 'done' AND due_date = ?1",
    )
    .bind(&day)
    .fetch_all(&pool)
    .await
    {
        Ok(rows) => rows,
        Err(e) => {
            eprintln!("[notifier] 查询到期任务失败，本轮跳过: {e}");
            return;
        }
    };

    for t in tasks {
        let id: String = t.get("id");
        if reminded.contains(&id) {
            continue;
        }
        let title: String = t.get("title");
        // 给这条通知分配一个 i32 标识，并把「通知 id → 任务 id」登记进反查表，
        // 这样点击时才能定位到具体任务（D2-1）
        let notification_id = NEXT_NOTIFICATION_ID.fetch_add(1, Ordering::Relaxed);
        remember_task(notification_id, &id);
        // P3：发送成功才标记已提醒；失败下轮重试（原实现发失败也标记，用户永远收不到）
        match app
            .notification()
            .builder()
            .id(notification_id)
            .title("任务截止提醒")
            .body(format!("「{title}」今天到期"))
            .show()
        {
            Ok(_) => {
                reminded.insert(id);
            }
            Err(e) => eprintln!("[notifier] 通知发送失败（下轮重试）task={id}: {e}"),
        }
    }
}

/// P3：仅接受 ASCII `HH:mm` 前缀；非 ASCII 或畸形输入视为未设置。
/// 原实现直接 `&s[..5]`，非 ASCII 字符串会在非字符边界切片 panic。
fn hhmm(s: &str) -> Option<&str> {
    let b = s.as_bytes();
    if b.len() < 5 || !b[..5].is_ascii() {
        return None;
    }
    if !(b[0].is_ascii_digit()
        && b[1].is_ascii_digit()
        && b[2] == b':'
        && b[3].is_ascii_digit()
        && b[4].is_ascii_digit())
    {
        return None;
    }
    Some(&s[..5])
}

/// 免打扰判断：HH:MM 字典序比较；支持跨零点（start > end 表示夜间段）
fn in_dnd(now: &str, start: &str, end: &str) -> bool {
    let (Some(n), Some(s), Some(e)) = (hhmm(now), hhmm(start), hhmm(end)) else {
        return false;
    };
    if s == e {
        return false;
    }
    if s < e {
        n >= s && n <= e
    } else {
        n >= s || n <= e
    }
}

#[cfg(test)]
mod tests {
    use super::{in_dnd, remember_task, task_for_notification};

    // D2-1：通知 id → 任务 id 的反查表必须能存能取（点击定位依赖它）。
    // 用互不相同的 id，避免与并行测试互相干扰。
    #[test]
    fn reminder_map_roundtrip() {
        remember_task(90_001, "task-roundtrip");
        assert_eq!(
            task_for_notification(90_001).as_deref(),
            Some("task-roundtrip")
        );
    }

    #[test]
    fn reminder_map_unknown_id_is_none() {
        // 失败路径：查不到就返回 None，调用方据此退化为「只打开任务页」而不是静默失败
        assert_eq!(task_for_notification(90_002), None);
    }

    #[test]
    fn reminder_map_overwrites_same_id() {
        remember_task(90_003, "first");
        remember_task(90_003, "second");
        assert_eq!(task_for_notification(90_003).as_deref(), Some("second"));
    }

    #[test]
    fn dnd_disabled_when_empty() {
        assert!(!in_dnd("23:30:00", "", ""));
        assert!(!in_dnd("23:30:00", "22:00", ""));
    }

    #[test]
    fn dnd_same_day_range() {
        assert!(in_dnd("12:30:00", "12:00", "14:00"));
        assert!(!in_dnd("15:00:00", "12:00", "14:00"));
    }

    #[test]
    fn dnd_overnight_range() {
        assert!(in_dnd("23:30:00", "22:00", "07:00"));
        assert!(in_dnd("06:59:00", "22:00", "07:00"));
        assert!(!in_dnd("12:00:00", "22:00", "07:00"));
        assert!(!in_dnd("07:30:00", "22:00", "07:00"));
    }

    #[test]
    fn dnd_rejects_non_ascii_and_malformed() {
        // 非 ASCII 输入原实现会切片 panic，现在必须安全返回 false
        assert!(!in_dnd("23:30:00", "晚上十点", "07:00"));
        assert!(!in_dnd("23:30:00", "22：00", "07:00")); // 全角冒号
        assert!(!in_dnd("23:30:00", "2:00", "07:00")); // 单位数小时
        assert!(!in_dnd("23:30:00", "ab:cd", "07:00"));
        assert!(!in_dnd("23:30:00", "22:0", "07:00")); // 长度不足
    }
}
