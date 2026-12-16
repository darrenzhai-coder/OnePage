use tauri::{
    menu::{MenuBuilder, MenuItemBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, WindowEvent,
};
use tauri_plugin_sql::{Migration, MigrationKind};

mod commands;
mod notifier;
mod win_ocr;

// 关闭按钮行为：true=关闭到托盘（默认，F8）；false=直接退出。由 TS 设置页经 set_close_behavior 同步
pub static CLOSE_TO_TRAY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

// 数据库迁移注册：hhy 在 db/migrations 增加 SQL 后，由 zfk 在这里登记（每周批量）。
fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "init",
            sql: include_str!("../../db/migrations/001_init.sql"),
            kind: MigrationKind::Up,
        },
        // F19.3 紧迫度快照（保留 30 天，供版本对比）
        Migration {
            version: 2,
            description: "urgency_snapshots",
            sql: include_str!("../../db/migrations/002_urgency_snapshots.sql"),
            kind: MigrationKind::Up,
        },
        // 学期模块双源统一：考试安排表（课表/考试从 localStorage 迁入 SQLite）
        Migration {
            version: 3,
            description: "exams",
            sql: include_str!("../../db/migrations/003_exams.sql"),
            kind: MigrationKind::Up,
        },
        // 兜底「默认类型」：全新/清空库下新建任务的 type_id 外键有着落（INSERT OR IGNORE 幂等）
        Migration {
            version: 4,
            description: "default_task_type",
            sql: include_str!("../../db/migrations/004_default_task_type.sql"),
            kind: MigrationKind::Up,
        },
        // A3：兜底类型的颜色与「未分类」重合（ΔE=0），改成 #047857 以保证相邻色 ΔE ≥ 20
        Migration {
            version: 5,
            description: "distinct_task_type_colors",
            sql: include_str!("../../db/migrations/005_distinct_task_type_colors.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

fn focus_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.show();
        let _ = win.set_focus();
    }
}

// BUG-012 修复：把 panic / builder 错误写到 %TEMP%\onepage-crash.log，
// 否则用户双击无反应时无任何可诊断痕迹。
// 说明：写 crash log 自身失败（如 TEMP 也不可写）时只能放弃——panic hook 内
// 不允许再 panic（会直接 abort），此处 `let _ =` 是最后一厘米，无更高层可上报。
fn write_crash_log(tag: &str, detail: &str) {
    let log = std::env::temp_dir().join("onepage-crash.log");
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let msg = format!("[unix {secs}] {tag}: {detail}\n");
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&log) {
        use std::io::Write;
        let _ = f.write_all(msg.as_bytes());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    std::panic::set_hook(Box::new(|info| {
        write_crash_log("panic", &info.to_string());
    }));

    let result = tauri::Builder::default()
        // 单实例：二次启动聚焦已有主窗（F8 托盘常驻配套）
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main_window(app);
        }))
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:sw.db", migrations())
                .build(),
        )
        .plugin(tauri_plugin_notification::init())
        // 全局热键：按下时广播事件（前端 B1 快速录入监听）
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        let _ = app.emit("global-shortcut:pressed", shortcut.to_string());
                        // 热键主入口：唤起快速录入小窗（B1）
                        // 事件回调在主线程，建窗需放到工作线程，避免 Windows 上互相等待
                        let handle = app.clone();
                        std::thread::spawn(move || {
                            let _ = commands::show_quick_capture(&handle);
                        });
                    }
                })
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        // BUG-012 修复：去掉默认 LogDir 文件目标——logs 目录不可写时插件初始化 panic，
        // 用户侧表现为「双击没反应」（退出码 101）。仅保留 Stdout + Webview。
        .plugin(
            tauri_plugin_log::Builder::new()
                .clear_targets()
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Stdout,
                ))
                .target(tauri_plugin_log::Target::new(
                    tauri_plugin_log::TargetKind::Webview,
                ))
                .build(),
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        // 托盘：打开主界面 / 暂停提醒 / 退出（F8 托盘常驻）
        .setup(|app| {
            // 恢复替换必须在任何 DB 连接建立之前（tauri-plugin-sql 为惰性连接，
            // 此刻尚无句柄占用 sw.db）。失败不阻断启动：标记已改 .failed 留证，
            // 沿用现有库，错误落 crash log 可诊断。
            if let Err(e) = commands::apply_pending_restore(&app.handle()) {
                write_crash_log("restore-apply-failed", &e);
            }
            // P3-1 每日自动备份（保留 7 份）：异步执行，不阻塞窗口出现；
            // 失败写 crash log 而非静默吞掉（备份失败也允许用户继续用当前库）。
            let backup_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(e) = commands::auto_backup_daily(&backup_handle).await {
                    write_crash_log("auto-backup-failed", &e);
                }
            });
            let open = MenuItemBuilder::with_id("open", "打开主界面").build(app)?;
            let pause = MenuItemBuilder::with_id("pause-remind", "暂停提醒").build(app)?;
            let quit = MenuItemBuilder::with_id("quit", "退出").build(app)?;
            let menu = MenuBuilder::new(app).items(&[&open, &pause, &quit]).build()?;
            TrayIconBuilder::with_id("main")
                .tooltip("寸页流年 · OnePage")
                .icon(
                    // P3：图标缺失作为 setup 错误上抛（写 crash log），不直接 panic
                    app.default_window_icon()
                        .ok_or("default window icon 缺失（构建资源配置异常）")?
                        .clone(),
                )
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => focus_main_window(app),
                    "pause-remind" => {
                        let _ = app.emit("reminder:toggle-pause", ());
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        focus_main_window(tray.app_handle());
                    }
                })
                .build(app)?;
            // 到期任务系统通知后台线程（规格书行 898/955 + 免打扰 950）
            notifier::start(app.handle());
            // BUG-013 运行期防线：8s 内前端未 invoke frontend_ready 则弹窗报错并退出
            commands::start_frontend_watchdog(app.handle().clone());
            Ok(())
        })
        // 关闭窗口：按用户设置最小化到托盘（默认）或直接退出
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main"
                    && CLOSE_TO_TRAY.load(std::sync::atomic::Ordering::Relaxed)
                {
                    let _ = window.hide();
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::ping,
            commands::app_dirs,
            commands::db_backup,
            commands::db_restore,
            commands::app_restart,
            commands::db_tx,
            commands::ocr_image,
            commands::ocr_region,
            commands::ocr_section_axis,
            commands::detect_course_blocks,
            commands::read_document_bytes,
            commands::save_temp_image,
            commands::remove_temp_image,
            commands::set_autostart,
            commands::register_shortcut,
            commands::unregister_shortcut,
            commands::open_quick_capture,
            commands::secret_save,
            commands::secret_load,
            commands::set_close_behavior,
            commands::frontend_ready,
        ])
        .run(tauri::generate_context!());

    // BUG-012 修复：builder/run 返回 Err 时落盘并显式退出，不用 expect 静默吞下上下文
    if let Err(e) = result {
        write_crash_log("builder-error", &e.to_string());
        std::process::exit(1);
    }
}
