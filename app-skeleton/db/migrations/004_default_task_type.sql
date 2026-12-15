-- migrations/004_default_task_type.sql —— 兜底「默认类型」（T5）
-- 场景：任务页/甘特新建任务要求 type_id 外键指向 task_types；
-- 全新库或被清空的库没有任何类型时，新建路径会因外键/校验失败。
-- 幂等：INSERT OR IGNORE，重复执行不产生重复行（T5.3）。

INSERT OR IGNORE INTO task_types (id, name, color, type_coefficient)
VALUES ('default-type', '默认类型', '#9ca3af', 1.0);

INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (4, datetime('now'));
