-- F19.3 紧迫度快照（v1.0）
-- 每次计算落一条：任务 ID、公式版本、计算时间、U/c/w/t，另存可用工时与分级，便于复盘。
-- 保留 30 天，由前端计算后写入并顺带清理过期行。

CREATE TABLE IF NOT EXISTS urgency_snapshots (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  formula_version TEXT NOT NULL,
  calculated_at TEXT NOT NULL,
  u REAL,
  c REAL,
  w REAL NOT NULL,
  t REAL NOT NULL,
  level TEXT NOT NULL,
  available_minutes INTEGER NOT NULL,
  plan_minutes INTEGER,
  estimated INTEGER NOT NULL DEFAULT 0,
  overdue INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_urgency_snapshots_task_at
  ON urgency_snapshots(task_id, calculated_at DESC);
CREATE INDEX IF NOT EXISTS idx_urgency_snapshots_at
  ON urgency_snapshots(calculated_at);

-- 记录迁移版本（与 001 的冒烟查询保持一致）
INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (2, datetime('now'));
