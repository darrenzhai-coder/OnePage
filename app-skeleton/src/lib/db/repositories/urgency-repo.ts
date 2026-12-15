// F19.3 紧迫度快照 repository（v1.0）
// 每算一次落一条，保留 30 天；供「同一任务新旧公式/权重结果对比」复盘。

import type { SqlExecutor } from '../exec.ts';
import { wrapDbError, placeholders } from '../exec.ts';
import { newId } from '../ids.ts';
import { nowISODateTime } from '../dates.ts';
import type { UrgencyLevel } from '../../schedule/urgency.ts';

export interface UrgencySnapshotInput {
  taskId: string;
  formulaVersion: string;
  /** 不传则用当前时间 */
  calculatedAt?: string;
  u: number | null;
  c: number | null;
  w: number;
  t: number;
  level: UrgencyLevel;
  availableMinutes: number;
  planMinutes?: number;
  estimated: boolean;
  overdue: boolean;
  blocked: boolean;
}

export interface UrgencySnapshot extends Required<Omit<UrgencySnapshotInput, 'planMinutes' | 'calculatedAt'>> {
  id: string;
  calculatedAt: string;
  planMinutes?: number;
}

export interface UrgencySnapshotRepo {
  insertMany(rows: readonly UrgencySnapshotInput[]): Promise<void>;
  latest(taskId: string): Promise<UrgencySnapshot | null>;
  list(taskId: string, limit?: number): Promise<UrgencySnapshot[]>;
  /** 删除 cutoff 之前的快照（默认保留 30 天） */
  prune(keepDays?: number): Promise<number>;
}

interface SnapshotRow {
  id: string;
  task_id: string;
  formula_version: string;
  calculated_at: string;
  u: number | null;
  c: number | null;
  w: number;
  t: number;
  level: string;
  available_minutes: number;
  plan_minutes: number | null;
  estimated: number;
  overdue: number;
  blocked: number;
}

function rowToSnapshot(r: SnapshotRow): UrgencySnapshot {
  return {
    id: r.id,
    taskId: r.task_id,
    formulaVersion: r.formula_version,
    calculatedAt: r.calculated_at,
    u: r.u,
    c: r.c,
    w: r.w,
    t: r.t,
    level: r.level as UrgencyLevel,
    availableMinutes: r.available_minutes,
    planMinutes: r.plan_minutes ?? undefined,
    estimated: r.estimated === 1,
    overdue: r.overdue === 1,
    blocked: r.blocked === 1,
  };
}

export function createUrgencySnapshotRepo(exec: SqlExecutor): UrgencySnapshotRepo {
  async function insertMany(rows: readonly UrgencySnapshotInput[]): Promise<void> {
    if (rows.length === 0) return;
    try {
      const columns = 14;
      const placeholdersPerRow = `(${placeholders(columns)})`;
      const values: unknown[] = [];
      for (const row of rows) {
        values.push(
          newId(),
          row.taskId,
          row.formulaVersion,
          row.calculatedAt ?? nowISODateTime(),
          row.u,
          row.c,
          row.w,
          row.t,
          row.level,
          Math.round(row.availableMinutes),
          row.planMinutes === undefined ? null : Math.round(row.planMinutes),
          row.estimated ? 1 : 0,
          row.overdue ? 1 : 0,
          row.blocked ? 1 : 0,
        );
      }
      // 逐条插入：tauri-plugin-sql 的编号占位符在超大 values 下容易超参，快照量很小
      for (let i = 0; i < rows.length; i += 1) {
        const start = i * columns;
        const rowValues = values.slice(start, start + columns);
        await exec.execute(
          `INSERT INTO urgency_snapshots
            (id, task_id, formula_version, calculated_at, u, c, w, t, level,
             available_minutes, plan_minutes, estimated, overdue, blocked)
           VALUES ${placeholdersPerRow}`,
          rowValues,
        );
      }
    } catch (err) {
      throw wrapDbError('写入紧迫度快照', err);
    }
  }

  async function latest(taskId: string): Promise<UrgencySnapshot | null> {
    try {
      const rows = await exec.select<SnapshotRow[]>(
        'SELECT * FROM urgency_snapshots WHERE task_id = $1 ORDER BY calculated_at DESC, id DESC LIMIT 1',
        [taskId],
      );
      return rows.length > 0 ? rowToSnapshot(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('读取紧迫度快照', err);
    }
  }

  async function list(taskId: string, limit = 30): Promise<UrgencySnapshot[]> {
    try {
      const rows = await exec.select<SnapshotRow[]>(
        'SELECT * FROM urgency_snapshots WHERE task_id = $1 ORDER BY calculated_at DESC, id DESC LIMIT $2',
        [taskId, limit],
      );
      return rows.map(rowToSnapshot);
    } catch (err) {
      throw wrapDbError('读取紧迫度快照', err);
    }
  }

  async function prune(keepDays = 30): Promise<number> {
    try {
      const cutoff = new Date(Date.now() - keepDays * 86_400_000);
      const p = (n: number) => String(n).padStart(2, '0');
      const iso = `${cutoff.getFullYear()}-${p(cutoff.getMonth() + 1)}-${p(cutoff.getDate())}T${p(cutoff.getHours())}:${p(cutoff.getMinutes())}:${p(cutoff.getSeconds())}`;
      const result = await exec.execute('DELETE FROM urgency_snapshots WHERE calculated_at < $1', [iso]);
      return result.rowsAffected;
    } catch (err) {
      throw wrapDbError('清理过期紧迫度快照', err);
    }
  }

  return { insertMany, latest, list, prune };
}
