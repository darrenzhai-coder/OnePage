-- migrations/003_exams.sql —— 考试安排表（学期模块双源统一：课表/考试从 localStorage 迁入 SQLite）
-- 与 contracts/types.ts 的 ExamEntry（modules/semester/exams.ts）对齐；
-- 作息配置与「当前学期」指针走 settings 表（key: semester.schedule / semester.activeId），不单独建表。

CREATE TABLE IF NOT EXISTS exams (
  id TEXT PRIMARY KEY,
  semester_id TEXT NOT NULL REFERENCES semesters(id),
  course_name TEXT NOT NULL,
  title TEXT,
  date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  location TEXT
);

CREATE INDEX IF NOT EXISTS idx_exams_semester ON exams(semester_id);

INSERT OR IGNORE INTO schema_version (version, applied_at) VALUES (3, datetime('now'));
