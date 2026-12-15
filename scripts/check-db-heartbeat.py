# check-db-heartbeat.py — BUG-013 前端可加载性自检
# 判定：settings 表存在 app.lastBootAt 键 = 前端已加载且 DB 已就绪（AppShell 挂载时写入）。
# 注意：应用运行中外部进程直读 WAL 库会报 disk I/O error（shm 跨进程限制），
#       因此先拷贝 sw.db + sw.db-wal + sw.db-shm 三件到临时文件再查（实测稳定的取证方式）。
# 用法：python scripts/check-db-heartbeat.py
# 退出码：0 = 心跳存在；1 = 无心跳（前端未加载/坏产物）或库不可读
import os
import shutil
import sqlite3
import sys
import tempfile

APP_DIR = os.path.join(os.environ["APPDATA"], "com.team.studentworkbench")
DB = os.path.join(APP_DIR, "sw.db")

if not os.path.exists(DB):
    print("NO_DB: %s 不存在（DB 未创建——前端从未连库）" % DB)
    sys.exit(1)

tmp = os.path.join(tempfile.gettempdir(), "onepage-heartbeat-probe.db")
for suffix in ["", "-wal", "-shm"]:
    src = DB + suffix
    dst = tmp + suffix
    if os.path.exists(src):
        shutil.copyfile(src, dst)
    elif os.path.exists(dst):
        os.remove(dst)

try:
    conn = sqlite3.connect(tmp, timeout=8)
    cur = conn.cursor()
    cur.execute("select value from settings where key='app.lastBootAt'")
    row = cur.fetchone()
    conn.close()
except Exception as exc:  # noqa: BLE001 — 自检脚本需把任何异常转为退出码而非崩溃
    print("PROBE_ERROR: %s" % exc)
    sys.exit(1)

if row is None:
    print("NO_HEARTBEAT: settings 无 app.lastBootAt（前端未挂载——疑似坏产物白屏）")
    sys.exit(1)

print("HEARTBEAT_OK: app.lastBootAt = %s" % row[0])
sys.exit(0)
