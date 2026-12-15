-- ============================================================================
-- src/lib/db/schema.sql —— 权威 DDL 的只读镜像（A1 / hhy）
--
-- 【不要直接编辑本文件】
--   权威源：contracts/db-schema.sql（主控冻结，契约变更后由主控更新）
--   执行源：db/migrations/001_init.sql（Rust 侧 include_str! 引入，迁移真正执行的版本）
--   本文件：仅为「A1 目录自包含、便于阅读与比对」而存在。
--
-- 同步方式（改完契约后重新生成，避免三份漂移）：
--   Copy-Item db/migrations/001_init.sql src/lib/db/schema.sql
--   校验一致性：把三份的 SHA256 对比，见 SELF_TEST.md 的 DDL 一致性小节。
-- ============================================================================

-- migrations/001_init.sql —— 首次建库（与 contracts/db-schema.sql 同步）
-- contracts/db-schema.sql — 数据库权威 DDL v1.0（SQLite）
-- 约定：日期 TEXT(YYYY-MM-DD)，时间戳 TEXT(YYYY-MM-DDTHH:mm:ss)，布尔 INTEGER(0/1)，数组/JSON TEXT。

CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL, applied_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS task_types (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL,
  direction TEXT, investment TEXT, type_coefficient REAL NOT NULL DEFAULT 1.0
);

CREATE TABLE IF NOT EXISTS semesters (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, academic_year TEXT NOT NULL,
  sem_index INTEGER NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  total_weeks INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active', archived_at TEXT
);

CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY, semester_id TEXT NOT NULL REFERENCES semesters(id),
  name TEXT NOT NULL, teacher TEXT, location TEXT,
  weekday INTEGER NOT NULL, start_section INTEGER NOT NULL, end_section INTEGER NOT NULL,
  odd_even TEXT NOT NULL DEFAULT 'all', color TEXT NOT NULL, credits REAL,
  course_status TEXT NOT NULL DEFAULT 'taking', default_direction TEXT, default_investment TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, form TEXT NOT NULL DEFAULT 'deadline',
  start_date TEXT, end_date TEXT, due_date TEXT, plan_minutes INTEGER, duration_source TEXT,
  type_id TEXT NOT NULL REFERENCES task_types(id), direction TEXT, investment TEXT,
  weight REAL NOT NULL DEFAULT 1.0, skill_tags TEXT NOT NULL DEFAULT '[]',
  settled INTEGER NOT NULL DEFAULT 0, semester_id TEXT, cross_semester INTEGER NOT NULL DEFAULT 0,
  source_semester_id TEXT, original_due_date TEXT, carryover TEXT NOT NULL DEFAULT 'normal',
  carryover_target_semester_id TEXT, carryover_reason TEXT,
  status TEXT NOT NULL DEFAULT 'not-started', priority TEXT NOT NULL DEFAULT 'medium',
  progress INTEGER NOT NULL DEFAULT 0, subtasks_json TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]', repeat_rule TEXT, series_id TEXT, reminder_minutes INTEGER,
  notes TEXT, attachment_id TEXT, ingest_source TEXT, parser_version TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS task_dependencies (
  task_id TEXT NOT NULL REFERENCES tasks(id), depends_on_id TEXT NOT NULL REFERENCES tasks(id),
  PRIMARY KEY (task_id, depends_on_id)
);

CREATE TABLE IF NOT EXISTS task_relations (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id),
  relation_type TEXT NOT NULL, relation_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY, direction TEXT NOT NULL, title TEXT NOT NULL,
  target_date TEXT, weight REAL NOT NULL DEFAULT 1.0, status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS milestones (
  id TEXT PRIMARY KEY, goal_id TEXT NOT NULL REFERENCES goals(id),
  title TEXT NOT NULL, date TEXT, done INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS experience_cards (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, title TEXT NOT NULL,
  start_date TEXT, end_date TEXT, role TEXT, background TEXT, work TEXT, result TEXT,
  skill_tags TEXT NOT NULL DEFAULT '[]', attachment_id TEXT, direction TEXT, source_task_id TEXT
);

CREATE TABLE IF NOT EXISTS ingest_drafts (
  id TEXT PRIMARY KEY, source TEXT NOT NULL, raw_text TEXT NOT NULL,
  parser_version TEXT NOT NULL, candidate_json TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS local_counters (
  date TEXT NOT NULL, session_id TEXT NOT NULL, feature_id TEXT NOT NULL,
  event_type TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, session_id, feature_id, event_type)
);

CREATE TABLE IF NOT EXISTS module_configs (
  module_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0, config_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tasks_due ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type_id);
CREATE INDEX IF NOT EXISTS idx_tasks_semester ON tasks(semester_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_relations_task ON task_relations(task_id);
CREATE INDEX IF NOT EXISTS idx_counters_feature ON local_counters(feature_id, date);

-- 记录迁移版本（供 schema_version 冒烟查询）
INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (1, datetime('now'));

-- === 002_urgency_snapshots.sql（F19.3，与 db/migrations 同步）===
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
