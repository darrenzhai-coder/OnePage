# IPC 命令契约 v1（Tauri 2 Rust 与前端之间）

> 实现者：zfk（唯一）。其他成员只调用，不修改 src-tauri。
> 调用方式：前端 import { invoke } from '@tauri-apps/api/core';
> 错误约定：命令返回 Result<T, String>；前端统一 toast 提示原文错误码。

## 命令清单

| 命令 | 入参 | 出参 | 说明 | v1.0a 状态 |
|---|---|---|---|---|
| ping | 无 | string | 骨架连通性冒烟 | 已实现 |
| app_dirs | 无 | AppDirs | 统一路径（禁止手拼路径） | 已实现 |
| db_backup | path: string | boolean | 备份 SQLite 到指定路径 | 已实现（复制文件） |
| db_restore | path: string | boolean | 从备份恢复（应用重启生效） | 已实现（复制文件） |
| ocr_image | imagePath: string | OcrResult | Tesseract sidecar 识别 | TODO（zfk 实现） |
| set_autostart | enabled: boolean | boolean | 开机自启 | TODO（插件封装） |
| register_shortcut | accelerator: string | boolean | 注册全局热键（快速录入） | TODO（插件封装） |
| unregister_shortcut | accelerator: string | boolean | 取消全局热键 | TODO |
| open_quick_capture | 无 | boolean | 打开快速录入窗 | TODO |
| secret_save | name: string, value: string | boolean | 保存 AI Key（Windows 凭据管理器） | TODO |
| secret_load | name: string | string 或 null | 读取 AI Key | TODO |

## 类型约定

- AppDirs：{ dataDir, backupDir, resourceDir, tempDir }（绝对路径字符串）
- OcrResult：{ text, confidence, engine, elapsedMs }
- 日期统一 YYYY-MM-DD；时间戳统一 YYYY-MM-DDTHH:mm:ss

## 新增命令流程

1. 需求方在周会提交「命令申请单」：命令名、入参、出参、用途、调用方；
2. zfk 评估能否用已有插件替代，能替代的不加 Rust 命令；
3. 实现后更新本文件并升契约版本（v1.x），群里通告；
4. 未登记的命令不得在业务代码中调用。

## SQLite 迁移

- hhy 维护 db/migrations/NNN_名称.sql（幂等、带注释）；
- zfk 在 src-tauri/src/lib.rs 的 migrations() 中注册新文件（每周批量）；
- 前端通过 tauri-plugin-sql 的 Database.load('sqlite:sw.db') 访问；查询封装在 src/lib/db。
