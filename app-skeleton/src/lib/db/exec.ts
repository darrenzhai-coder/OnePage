// SQL 执行器抽象（A1 / hhy）
// 目的：把「怎么连数据库」与「怎么写 SQL」分开，好处有两个：
//   1) repository 只依赖本接口，可在 Node 里用内存实现跑单测（无需 Tauri 运行时）；
//   2) 将来若从 tauri-plugin-sql 换成别的驱动，只改本文件。
// 注意：所有 SQL 只允许出现在 src/lib/db/ 内（契约第 3 节）。

export interface ExecuteResult {
  rowsAffected: number;
  lastInsertId?: number;
}

export interface SqlExecutor {
  select<T>(sql: string, params?: readonly unknown[]): Promise<T>;
  execute(sql: string, params?: readonly unknown[]): Promise<ExecuteResult>;
}

/**
 * tauri-plugin-sql 的 Database 结构子集。
 * 不直接 import 该包，避免本文件在 Node 单测环境里引入 Tauri 依赖。
 */
export interface PluginSqlDatabase {
  select<T>(sql: string, params?: readonly unknown[]): Promise<T>;
  execute(sql: string, params?: readonly unknown[]): Promise<ExecuteResult>;
}

export function toExecutor(db: PluginSqlDatabase): SqlExecutor {
  return {
    select: <T,>(sql: string, params?: readonly unknown[]) => db.select<T>(sql, params),
    execute: (sql: string, params?: readonly unknown[]) => db.execute(sql, params),
  };
}

/**
 * 参数占位符。tauri-plugin-sql 官方示例使用 $1..$n 形式的编号占位符，
 * 统一在这里生成，避免各处手写错号。
 */
export function placeholders(count: number, start = 1): string {
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) out.push(`$${start + i}`);
  return out.join(', ');
}

export function buildInClause(
  values: readonly unknown[],
  startIndex = 1,
): { sql: string; nextIndex: number } {
  if (values.length === 0) return { sql: '(NULL)', nextIndex: startIndex };
  const list = values.map((_, i) => `$${startIndex + i}`).join(', ');
  return { sql: `(${list})`, nextIndex: startIndex + values.length };
}

export interface TxOutcome<T> {
  value: T;
  /** 每条 execute 语句的真实影响行数（与执行顺序一致） */
  rowsAffected: number[];
}

/**
 * 事务包装（方案 A：Rust 单连接真事务）。
 * 背景：tauri-plugin-sql 的 Database 是 sqlx 连接池（默认 10 连接，每次 execute
 * 随机取连接），前端拼 BEGIN IMMEDIATE…COMMIT 会因连接漂移把写事务泄漏在池连接上、
 * 写锁悬挂，之后所有写入都报 code 5 database is locked。
 * 因此 Tauri 环境下改为「录制写语句 → invoke db_tx，由 Rust 侧独立单连接执行」；
 * Node 单测环境（内存库单连接）直接顺序执行。
 * 约束：fn 内只允许 execute（写）；select 请提到事务外，录制模式会直接抛错。
 */
export async function runInTransaction<T>(
  exec: SqlExecutor,
  fn: (tx: SqlExecutor) => Promise<T>,
): Promise<TxOutcome<T>> {
  const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (inTauri) {
    const statements: { sql: string; params: unknown[] }[] = [];
    const recorder: SqlExecutor = {
      select: <T,>(_sql: string, _params?: readonly unknown[]): Promise<T> =>
        Promise.reject(new DbError('TX_SELECT_UNSUPPORTED', '事务内不支持 SELECT，请先读取再提交事务')),
      execute: (sql: string, params: readonly unknown[] = []) => {
        statements.push({ sql, params: [...params] });
        return Promise.resolve({ rowsAffected: 0 });
      },
    };
    // fn 内若抛错（如校验失败），语句不会落库，直接向上抛
    const value = await fn(recorder);
    const { invoke } = await import('@tauri-apps/api/core');
    const rowsAffected = await invoke<number[]>('db_tx', { statements });
    return { value, rowsAffected };
  }
  // Node/测试环境：内存实现为单连接，直接顺序执行
  const rowsAffected: number[] = [];
  const counting: SqlExecutor = {
    select: <T,>(sql: string, params?: readonly unknown[]) => exec.select<T>(sql, params),
    execute: async (sql: string, params?: readonly unknown[]) => {
      const r = await exec.execute(sql, params);
      rowsAffected.push(r.rowsAffected);
      return r;
    },
  };
  await exec.execute('BEGIN IMMEDIATE');
  try {
    const value = await fn(counting);
    await exec.execute('COMMIT');
    return { value, rowsAffected };
  } catch (err) {
    try {
      await exec.execute('ROLLBACK');
    } catch {
      // 回滚失败时保留原始错误，避免掩盖真实原因
    }
    throw err;
  }
}

/** 统一把底层错误包成用户可读提示（任务书第 2 节编码规范） */
export class DbError extends Error {
  readonly code: string;
  readonly cause?: unknown;
  constructor(code: string, message: string, cause?: unknown) {
    super(message);
    this.name = 'DbError';
    this.code = code;
    this.cause = cause;
  }
}

export function wrapDbError(action: string, err: unknown): DbError {
  const raw = err instanceof Error ? err.message : String(err);
  return new DbError('DB_ERROR', `${action}失败：${raw}`, err);
}
