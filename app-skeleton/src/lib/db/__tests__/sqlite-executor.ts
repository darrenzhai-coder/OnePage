// 自测专用执行器：用 Node 内置 SQLite（node:sqlite）跑真实 DDL 与真实 SQL。
//
// 为什么不 mock SQL：A1 的验收项（迁移幂等、事务、范围查询、备份一致性）全部
// 依赖真实数据库语义，mock 一遍等于没测。这样自测结论才对整合者有意义。
//
// 注意：本文件仅在 Node 下运行（自测 / vitest / CI），不进前端产物。
// 用 createRequire 而不是 import：vite/vitest 的模块解析不认识较新的 node:sqlite，
// 静态 import 会报 `Failed to load url sqlite`；走 require 对打包器是不透明的，运行时才解析。

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import path from 'node:path';

import type { SqlExecutor, ExecuteResult } from '../exec.ts';
import { DEMO_TASK_TYPES } from '../../../../fixtures/demo-data.ts';

interface StatementLike {
  all(params?: Record<string, unknown>): unknown[];
  get(params?: Record<string, unknown>): unknown;
  run(params?: Record<string, unknown>): { changes: number; lastInsertRowid: number | bigint };
}

interface DatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): StatementLike;
  close(): void;
}

const nodeRequire = createRequire(import.meta.url);

function loadSqlite(): { DatabaseSync: new (path: string) => DatabaseLike } {
  const mod = nodeRequire('node:sqlite') as { DatabaseSync: new (p: string) => DatabaseLike };
  return mod;
}

// 类型别名，供本文件其余部分使用（避免把 node:sqlite 的 d.ts 泄漏到模块图里）
type DatabaseSync = DatabaseLike;

/**
 * tauri-plugin-sql 用 $1..$n 命名占位符，node:sqlite 用对象绑定，
 * 键名即 '$1'。params 数组按顺序映射过去即可。
 */
function bindParams(params?: readonly unknown[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!params) return out;
  params.forEach((v, i) => {
    // node:sqlite 只接受 null/number/string/bigint/Uint8Array
    if (v === undefined) out[`$${i + 1}`] = null;
    else if (typeof v === 'boolean') out[`$${i + 1}`] = v ? 1 : 0;
    else out[`$${i + 1}`] = v;
  });
  return out;
}

export function createSqliteExecutor(dbPath = ':memory:'): {
  exec: SqlExecutor;
  raw: DatabaseSync;
  close: () => void;
} {
  const { DatabaseSync: DbCtor } = loadSqlite();
  const raw = new DbCtor(dbPath);
  raw.exec('PRAGMA foreign_keys = ON');

  const exec: SqlExecutor = {
    async select<T>(sql: string, params?: readonly unknown[]): Promise<T> {
      const stmt = raw.prepare(sql);
      return stmt.all(bindParams(params)) as T;
    },
    async execute(sql: string, params?: readonly unknown[]): Promise<ExecuteResult> {
      const stmt = raw.prepare(sql);
      const r = stmt.run(bindParams(params));
      return {
        rowsAffected: r.changes,
        lastInsertId: typeof r.lastInsertRowid === 'bigint' ? Number(r.lastInsertRowid) : r.lastInsertRowid,
      };
    },
  };

  return { exec, raw, close: () => raw.close() };
}

/** 找到工程根（含 db/migrations 的那一级） */
export function projectRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // src/lib/db/__tests__ -> 上四级到 app-skeleton
  return path.resolve(here, '../../../..');
}

/** 生产迁移清单：src-tauri/src/lib.rs 中 include_str! 登记的文件名（唯一权威来源） */
function productionMigrationFiles(root: string): string[] {
  const libRs = readFileSync(path.join(root, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  return [...libRs.matchAll(/include_str!\("\.\.\/\.\.\/db\/migrations\/([^"]+\.sql)"\)/g)].map(
    (m) => m[1],
  );
}

/** 读取骨架里的迁移 SQL（与 Rust include_str! 用的是同一份文件） */
export function readMigrationSql(): string {
  const root = projectRoot();
  const migrationsDir = path.join(root, 'db', 'migrations');
  if (existsSync(migrationsDir)) {
    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    if (files.length > 0) {
      // P3：测试必须复用生产迁移清单（lib.rs migrations() 的 include_str! 登记），
      // 双向校验——目录有而生产未登记 / 生产登记而文件缺失，都立即失败，
      // 杜绝「测试通过、生产未迁移」；执行顺序 = 生产 version 顺序。
      const registered = productionMigrationFiles(root);
      const missing = files.filter((f) => !registered.includes(f));
      if (missing.length > 0) {
        throw new Error(
          `迁移未在生产登记（src-tauri/src/lib.rs migrations()）：${missing.join(', ')}`,
        );
      }
      const orphan = registered.filter((f) => !files.includes(f));
      if (orphan.length > 0) {
        throw new Error(`生产登记了不存在的迁移文件：${orphan.join(', ')}`);
      }
      return registered.map((f) => readFileSync(path.join(migrationsDir, f), 'utf8')).join('\n');
    }
  }
  // 单独交付 A1（未带 db/ 目录）时回退到同目录镜像 schema.sql
  const candidates = [
    path.join(root, 'src', 'lib', 'db', 'schema.sql'),
    path.join(root, 'src', 'lib', 'db', 'migrations', '001_init.sql'),
  ];
  for (const file of candidates) {
    if (existsSync(file)) return readFileSync(file, 'utf8');
  }
  throw new Error(`找不到迁移 SQL，尝试过：\n${candidates.join('\n')}`);
}

/** 建库：执行真实迁移脚本 */
export interface TestDb {
  exec: SqlExecutor;
  raw: DatabaseSync;
  close: () => void;
}

export function createMigratedDb(file?: string): TestDb {
  const { exec, raw, close } = createSqliteExecutor(file ?? ':memory:');
  raw.exec(readMigrationSql());
  return { exec, raw, close };
}

/**
 * 迁移幂等验证：把迁移脚本再跑一遍（脚本全部是 IF NOT EXISTS + INSERT OR IGNORE）。
 * 返回是否抛错。
 */
export function rerunMigration(raw: DatabaseSync): { ok: boolean; error?: string } {
  try {
    raw.exec(readMigrationSql());
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 简单计时，用于 1000 条查询的性能验收 */
export async function timeIt<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number }> {
  const t0 = performance.now();
  const value = await fn();
  return { value, ms: performance.now() - t0 };
}

/**
 * 预置一个任务类型。tasks.type_id 有外键约束，测试里建任务前必须先有类型。
 * @param id 默认 'tt'，与各测试用例里的 typeId 对应
 */
export function seedTaskType(raw: DatabaseSync, id = 'tt', name = '默认类型'): void {
  raw.exec(
    `INSERT OR IGNORE INTO task_types (id, name, color, type_coefficient) VALUES ('${id}', '${name}', '#4b5563', 1.0)`,
  );
}

/** 预置演示用的全部任务类型（性能测试的 buildLargeDataset 会引用这些 id） */
export function seedDemoTaskTypes(raw: DatabaseSync): void {
  for (const t of DEMO_TASK_TYPES) {
    raw.exec(
      `INSERT OR IGNORE INTO task_types (id, name, color, type_coefficient) VALUES ('${t.id}', '${t.name}', '${t.color}', ${t.typeCoefficient})`,
    );
  }
}
