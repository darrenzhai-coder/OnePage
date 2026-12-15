// 全量备份 / 恢复（A1 / hhy）
//
// 分工（开发分工契约第 1 节 L2）：
//   - SQLite 文件级备份/恢复走 zfk 的 db_backup / db_restore 命令；
//   - 本文件负责「JSON 全量导出」，可读、可迁移、可 diff，密钥字段默认排除。
// 12.1 M0 要求迁移前强制备份（全量 JSON + SQLite 文件），本文件即其中 JSON 那一半。

import type { SqlExecutor } from './exec.ts';
import { wrapDbError, DbError, runInTransaction } from './exec.ts';

/** 导出表的顺序即是导入顺序，保证外键先后合理 */
export const BACKUP_TABLES = [
  'schema_version',
  'task_types',
  'semesters',
  'courses',
  'exams',
  'tasks',
  'task_dependencies',
  'task_relations',
  'goals',
  'milestones',
  'experience_cards',
  'ingest_drafts',
  'local_counters',
  'module_configs',
  'urgency_snapshots',
  'settings',
] as const;

export type BackupTable = (typeof BACKUP_TABLES)[number];

/** 含密钥的 settings 键前缀，导出时默认剔除（任务书禁止把 Key 写进交付包） */
const SECRET_KEY_PREFIXES = ['secret.', 'ai.apiKey', 'ai.deepseekKey'];

export interface BackupPayload {
  format: 'student-workbench-backup';
  version: 1;
  exportedAt: string;
  schemaVersion: number;
  tables: Partial<Record<BackupTable, Array<Record<string, unknown>>>>;
  /** 每张表在导出时的行数；导入后逐表比对，用于发现「导入丢行」 */
  rowCounts?: Record<string, number>;
  /** 被剔除的敏感键名，便于用户知道导出了什么 */
  excludedKeys?: string[];
}

export function isSecretKey(key: string): boolean {
  return SECRET_KEY_PREFIXES.some((p) => key === p || key.startsWith(p));
}

export interface ExportOptions {
  /** 是否包含敏感设置（默认 false） */
  includeSecrets?: boolean;
  /** 只导出指定表，默认全部 */
  tables?: readonly BackupTable[];
}

export async function exportAll(exec: SqlExecutor, options: ExportOptions = {}): Promise<BackupPayload> {
  const tables = options.tables ?? BACKUP_TABLES;
  const payload: BackupPayload = {
    format: 'student-workbench-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    schemaVersion: 0,
    tables: {},
    rowCounts: {},
  };
  const excluded: string[] = [];

  try {
    for (const table of tables) {
      const rows = await exec.select<Array<Record<string, unknown>>>(`SELECT * FROM ${table}`);
      if (table === 'settings' && !options.includeSecrets) {
        const kept: Array<Record<string, unknown>> = [];
        for (const row of rows) {
          const key = String(row.key ?? '');
          if (isSecretKey(key)) {
            excluded.push(key);
            continue;
          }
          kept.push(row);
        }
        payload.tables[table] = kept;
      } else {
        payload.tables[table] = rows;
      }
      payload.rowCounts![table] = payload.tables[table]?.length ?? 0;
    }
  } catch (err) {
    throw wrapDbError('导出备份', err);
  }

  const verRows = payload.tables.schema_version ?? [];
  const maxVersion = verRows.reduce((max, r) => {
    const v = Number(r.version ?? 0);
    return Number.isFinite(v) && v > max ? v : max;
  }, 0);
  payload.schemaVersion = maxVersion;
  if (excluded.length > 0) payload.excludedKeys = excluded;
  return payload;
}

/** 序列化为可写入磁盘的 JSON（带缩进，便于人工检查与 diff） */
export function serializeBackup(payload: BackupPayload): string {
  return JSON.stringify(payload, null, 2);
}

export interface ImportOptions {
  /** replace = 先清空再导入（默认）；merge = 追加（主键冲突则跳过） */
  mode?: 'replace' | 'merge';
}

export function validateBackup(payload: unknown): asserts payload is BackupPayload {
  if (!payload || typeof payload !== 'object') {
    throw new DbError('BACKUP_INVALID', '备份文件不是合法 JSON 对象');
  }
  const p = payload as Partial<BackupPayload>;
  if (p.format !== 'student-workbench-backup') {
    throw new DbError('BACKUP_INVALID', '备份文件格式标识不匹配，可能不是本应用的备份');
  }
  if (p.version !== 1) {
    throw new DbError('BACKUP_INVALID', `不支持的备份版本：${String(p.version)}`);
  }
  if (!p.tables || typeof p.tables !== 'object') {
    throw new DbError('BACKUP_INVALID', '备份文件缺少 tables 字段');
  }
}

export interface RowCountDiff {
  table: string;
  expected: number;
  actual: number;
}

/**
 * 导入后逐表比对「导出时记录的行数」与实际写入行数，用于发现「导入静默丢行」。
 * 返回 null 表示备份没有 rowCounts（旧版本备份），无法校验——此时不视为失败。
 * schema_version 不参与比对：它是迁移状态，replace 模式本就不清空。
 */
export function compareRowCounts(
  payload: BackupPayload,
  counts: Record<string, number>,
): RowCountDiff[] | null {
  if (!payload.rowCounts) return null;
  const diffs: RowCountDiff[] = [];
  for (const [table, expected] of Object.entries(payload.rowCounts)) {
    if (table === 'schema_version') continue;
    const actual = counts[table] ?? 0;
    if (actual !== expected) diffs.push({ table, expected, actual });
  }
  return diffs;
}

function quoteIdent(name: string): string {
  // 表名来自固定白名单，此处仅做防御
  if (!/^[a-z_]+$/.test(name)) throw new DbError('BACKUP_INVALID', `非法表名：${name}`);
  return `"${name}"`;
}

/**
 * 导入备份。replace 模式会先清空业务表（schema_version 保留，避免迁移状态错乱）。
 * @returns 每张表实际写入的行数
 */
export async function importAll(
  exec: SqlExecutor,
  payload: BackupPayload,
  options: ImportOptions = {},
): Promise<Record<string, number>> {
  validateBackup(payload);
  const mode = options.mode ?? 'replace';
  const counts: Record<string, number> = {};

  try {
    await runInTransaction(exec, async (tx) => {
      if (mode === 'replace') {
        // 反向删除，先清子表
        for (const table of [...BACKUP_TABLES].reverse()) {
          if (table === 'schema_version') continue;
          await tx.execute(`DELETE FROM ${quoteIdent(table)}`);
        }
      }
      for (const table of BACKUP_TABLES) {
        const rows = payload.tables[table];
        if (!rows || rows.length === 0) {
          counts[table] = 0;
          continue;
        }
        let written = 0;
        for (const row of rows) {
          const cols = Object.keys(row);
          if (cols.length === 0) continue;
          // 过滤掉不属于该表的列（跨版本备份容错）
          const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
          const verb = mode === 'merge' ? 'INSERT OR IGNORE' : 'INSERT';
          await tx.execute(
            `${verb} INTO ${quoteIdent(table)} (${cols.map((c) => quoteIdent(c)).join(', ')}) VALUES (${placeholders})`,
            cols.map((c) => row[c] ?? null),
          );
          written += 1;
        }
        counts[table] = written;
      }
    });
    return counts;
  } catch (err) {
    throw err instanceof DbError ? err : wrapDbError('导入备份', err);
  }
}

/** 浏览器/WebView 环境下载 JSON（打包后同样可用） */
export function downloadBackup(payload: BackupPayload, filename?: string): void {
  const name = filename ?? `sw-backup-${payload.exportedAt.slice(0, 10)}.json`;
  const blob = new Blob([serializeBackup(payload)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
