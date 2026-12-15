#!/usr/bin/env python3
"""db-tool.py —— 迁移/演示数据用的 SQLite 小工具（不改业务代码，不碰运行中的应用）

用途：
  checkpoint <db>                 合并 WAL 到主库（应用必须已关闭）
  info <db>                       输出 schemaVersion + 每表行数（JSON）
  sha256 <file>                   输出 sha256
  migrate <db> <migrationsDir>    按 001..NNN 顺序执行迁移（仅用于空库）
  seed <db> <sqlFile>             执行 seed SQL（幂等 INSERT OR REPLACE）
  verify <db> <manifest.json>     比对 sha256 与行数

约定：所有命令只读写传入的 db 文件；不扫描、不删除其它文件。
"""

import hashlib
import json
import os
import sqlite3
import sys

TABLES = [
    "task_types",
    "semesters",
    "courses",
    "exams",
    "tasks",
    "task_dependencies",
    "task_relations",
    "goals",
    "milestones",
    "experience_cards",
    "ingest_drafts",
    "local_counters",
    "module_configs",
    "urgency_snapshots",
    "settings",
]


def checkpoint(db):
    con = sqlite3.connect(db)
    try:
        busy, log_frames, checkpointed = con.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()
    finally:
        con.close()
    return {"busy": busy, "logFrames": log_frames, "checkpointed": checkpointed}


def info(db):
    con = sqlite3.connect(db)
    try:
        row = con.execute("SELECT max(version) FROM schema_version").fetchone()
        version = row[0] if row and row[0] is not None else 0
        counts = {}
        for table in TABLES:
            try:
                counts[table] = con.execute(f'SELECT count(*) FROM "{table}"').fetchone()[0]
            except sqlite3.OperationalError:
                counts[table] = None
    finally:
        con.close()
    return {"schemaVersion": version, "rowCounts": counts}


def sha256(path):
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def migrate(db, migrations_dir):
    con = sqlite3.connect(db)
    executed = []
    try:
        for name in sorted(os.listdir(migrations_dir)):
            if not name.endswith(".sql"):
                continue
            sql = open(os.path.join(migrations_dir, name), encoding="utf-8").read()
            con.executescript(sql)
            executed.append(name)
        con.commit()
    finally:
        con.close()
    return {"executed": executed}


def seed(db, sql_file):
    con = sqlite3.connect(db)
    try:
        con.executescript(open(sql_file, encoding="utf-8").read())
        con.commit()
    finally:
        con.close()
    return {"seeded": os.path.basename(sql_file)}


def set_setting(db, key, value):
    con = sqlite3.connect(db)
    try:
        con.execute(
            "INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))",
            (key, value),
        )
        con.commit()
    finally:
        con.close()
    return {"key": key, "value": value}


def verify(db, manifest_path):
    manifest = json.load(open(manifest_path, encoding="utf-8-sig"))
    actual_sha = sha256(db)
    result = {
        "dbSha256": actual_sha,
        "expectedSha256": manifest.get("dbSha256"),
        "sha256Match": actual_sha == manifest.get("dbSha256"),
    }
    current = info(db)
    diffs = []
    for table, expected in (manifest.get("rowCounts") or {}).items():
        actual = current["rowCounts"].get(table)
        if actual != expected:
            diffs.append({"table": table, "expected": expected, "actual": actual})
    result["rowCountDiffs"] = diffs
    result["schemaVersion"] = current["schemaVersion"]
    result["ok"] = result["sha256Match"] and not diffs
    return result


def main(argv):
    if len(argv) < 3:
        print(__doc__)
        return 2
    command, db = argv[1], argv[2]
    if command == "checkpoint":
        out = checkpoint(db)
    elif command == "info":
        out = info(db)
    elif command == "sha256":
        out = {"sha256": sha256(db)}
    elif command == "migrate":
        out = migrate(db, argv[3])
    elif command == "seed":
        out = seed(db, argv[3])
    elif command == "set-setting":
        out = set_setting(db, argv[3], argv[4])
    elif command == "verify":
        out = verify(db, argv[3])
    else:
        print(f"unknown command: {command}", file=sys.stderr)
        return 2
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0 if out.get("ok", True) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))