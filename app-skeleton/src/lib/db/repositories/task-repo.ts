// TaskRepo（A1 / hhy）—— 任务读写唯一入口
// 其他模块（甘特/任务/录入/课表/AI/统计）只调用这里的函数，不直接写 SQL。
// 关键接口与开发者任务书 A1 第 89 行一致：
//   listByRange / create / update / softDelete / restore / dependencies

import type {
  Task,
  TaskInput,
  TaskPatch,
  TaskFilter,
  Subtask,
} from '../../../../../contracts/types.ts';
import type { SqlExecutor } from '../exec.ts';
import { placeholders, buildInClause, DbError, wrapDbError, runInTransaction } from '../exec.ts';
import { newId } from '../ids.ts';
import { nowISODateTime } from '../dates.ts';
import { rowToTask, taskInputToColumns, patchToSet } from '../row-mapper.ts';
import type { TaskRow } from '../row-mapper.ts';
import { validateTaskInput } from '../validate.ts';
import type { ValidationIssue } from '../validate.ts';
import { resolveProgress } from '../progress.ts';
import { findCycleIfAdded, DependencyCycleError } from '../graph.ts';
import type { DependencyEdge } from '../graph.ts';

export class ValidationError extends DbError {
  readonly issues: ValidationIssue[];
  constructor(issues: ValidationIssue[]) {
    super('VALIDATION_FAILED', issues.map((i) => i.message).join('；'));
    this.name = 'ValidationError';
    this.issues = issues;
  }
}

export class NotFoundError extends DbError {
  constructor(entity: string, id: string) {
    super('NOT_FOUND', `${entity} 不存在或已删除：${id}`);
    this.name = 'NotFoundError';
  }
}

export interface ListRangeOptions {
  includeDeleted?: boolean;
  typeIds?: string[];
  statuses?: string[];
}

export interface TaskRepo {
  get(id: string): Promise<Task | null>;
  /** 甘特按可视时间范围取数（F1.5：先取范围再渲染，不每帧全量查询） */
  listByRange(start: string, end: string, options?: ListRangeOptions): Promise<Task[]>;
  list(filter?: TaskFilter): Promise<Task[]>;
  count(filter?: TaskFilter): Promise<number>;
  listDeleted(): Promise<Task[]>;
  create(input: TaskInput): Promise<Task>;
  createMany(inputs: TaskInput[]): Promise<Task[]>;
  update(id: string, patch: TaskPatch): Promise<Task>;
  bulkUpdate(ids: string[], patch: TaskPatch): Promise<number>;
  setSubtasks(id: string, subtasks: Subtask[]): Promise<Task>;
  toggleDone(id: string, done: boolean): Promise<Task>;
  softDelete(id: string): Promise<void>;
  bulkSoftDelete(ids: string[]): Promise<number>;
  restore(id: string): Promise<void>;
  purge(id: string): Promise<void>;
  /** 清理回收站中超过保留期的任务（F2.2：保留 30 天） */
  purgeExpired(retentionDays?: number): Promise<number>;
  duplicate(id: string): Promise<Task>;

  allDependencyEdges(): Promise<DependencyEdge[]>;
  /** 该任务依赖了谁（前置任务） */
  dependencies(taskId: string): Promise<Task[]>;
  /** 谁依赖了该任务（后置任务，甘特箭头用） */
  dependents(taskId: string): Promise<Task[]>;
  addDependency(taskId: string, dependsOnId: string): Promise<void>;
  removeDependency(taskId: string, dependsOnId: string): Promise<void>;
  /** 是否被未完成的前置任务阻塞（F2.2 阻塞提示） */
  isBlocked(taskId: string): Promise<boolean>;
}

const TASK_COLUMNS = '*';

export function createTaskRepo(exec: SqlExecutor): TaskRepo {
  async function get(id: string): Promise<Task | null> {
    try {
      const rows = await exec.select<TaskRow[]>(
        `SELECT ${TASK_COLUMNS} FROM tasks WHERE id = $1 LIMIT 1`,
        [id],
      );
      return rows.length > 0 ? rowToTask(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('读取任务', err);
    }
  }

  async function mustGet(id: string): Promise<Task> {
    const task = await get(id);
    if (!task) throw new NotFoundError('任务', id);
    return task;
  }

  async function listByRange(
    start: string,
    end: string,
    options: ListRangeOptions = {},
  ): Promise<Task[]> {
    // 与可视范围相交即取：左端 <= 范围右端 且 右端 >= 范围左端
    const where: string[] = [];
    const params: unknown[] = [start, end];
    if (!options.includeDeleted) where.push('deleted_at IS NULL');
    where.push('COALESCE(start_date, due_date, end_date) <= $2');
    where.push('COALESCE(due_date, end_date, start_date) >= $1');

    if (options.typeIds && options.typeIds.length > 0) {
      const inc = buildInClause(options.typeIds, params.length + 1);
      where.push(`type_id IN ${inc.sql}`);
      params.push(...options.typeIds);
    }
    if (options.statuses && options.statuses.length > 0) {
      const inc = buildInClause(options.statuses, params.length + 1);
      where.push(`status IN ${inc.sql}`);
      params.push(...options.statuses);
    }

    try {
      const rows = await exec.select<TaskRow[]>(
        `SELECT ${TASK_COLUMNS} FROM tasks
         WHERE ${where.join(' AND ')}
         ORDER BY COALESCE(due_date, end_date, start_date) ASC, priority ASC, id ASC`,
        params,
      );
      return rows.map(rowToTask);
    } catch (err) {
      throw wrapDbError('按范围查询任务', err);
    }
  }

  function buildFilterWhere(filter: TaskFilter = {}): { where: string; params: unknown[] } {
    const where: string[] = [];
    const params: unknown[] = [];
    if (!filter.includeDeleted) where.push('deleted_at IS NULL');
    if (filter.keyword) {
      params.push(`%${filter.keyword}%`);
      const p = `$${params.length}`;
      where.push(`(title LIKE ${p} OR IFNULL(notes,'') LIKE ${p} OR tags LIKE ${p})`);
    }
    if (filter.typeIds && filter.typeIds.length > 0) {
      const inc = buildInClause(filter.typeIds, params.length + 1);
      where.push(`type_id IN ${inc.sql}`);
      params.push(...filter.typeIds);
    }
    if (filter.statuses && filter.statuses.length > 0) {
      const inc = buildInClause(filter.statuses, params.length + 1);
      where.push(`status IN ${inc.sql}`);
      params.push(...filter.statuses);
    }
    if (filter.startDate) {
      params.push(filter.startDate);
      where.push(`COALESCE(due_date, end_date, start_date) >= $${params.length}`);
    }
    if (filter.endDate) {
      params.push(filter.endDate);
      where.push(`COALESCE(start_date, due_date, end_date) <= $${params.length}`);
    }
    return { where: where.length > 0 ? `WHERE ${where.join(' AND ')}` : '', params };
  }

  async function list(filter: TaskFilter = {}): Promise<Task[]> {
    const { where, params } = buildFilterWhere(filter);
    try {
      const rows = await exec.select<TaskRow[]>(
        `SELECT ${TASK_COLUMNS} FROM tasks ${where}
         ORDER BY COALESCE(due_date, end_date, start_date) ASC, priority ASC, id ASC`,
        params,
      );
      return rows.map(rowToTask);
    } catch (err) {
      throw wrapDbError('查询任务列表', err);
    }
  }

  async function count(filter: TaskFilter = {}): Promise<number> {
    const { where, params } = buildFilterWhere(filter);
    try {
      const rows = await exec.select<{ n: number }[]>(
        `SELECT COUNT(*) AS n FROM tasks ${where}`,
        params,
      );
      return rows[0]?.n ?? 0;
    } catch (err) {
      throw wrapDbError('统计任务数', err);
    }
  }

  async function listDeleted(): Promise<Task[]> {
    try {
      const rows = await exec.select<TaskRow[]>(
        `SELECT ${TASK_COLUMNS} FROM tasks
         WHERE deleted_at IS NOT NULL
         ORDER BY deleted_at DESC`,
      );
      return rows.map(rowToTask);
    } catch (err) {
      throw wrapDbError('读取回收站', err);
    }
  }

  async function insertOne(tx: SqlExecutor, input: TaskInput, now: string): Promise<string> {
    const issues = validateTaskInput(input);
    if (issues.length > 0) throw new ValidationError(issues);

    const id = newId();
    const progress = resolveProgress(input.subtasks, input.progress);
    const normalized: TaskInput = { ...input, progress };
    const { columns, values } = taskInputToColumns(normalized, id, now);
    const sql = `INSERT INTO tasks (${columns.join(', ')}) VALUES (${placeholders(columns.length)})`;
    await tx.execute(sql, values);
    return id;
  }

  async function create(input: TaskInput): Promise<Task> {
    try {
      const id = await insertOne(exec, input, nowISODateTime());
      const task = await get(id);
      if (!task) throw new NotFoundError('任务', id);
      return task;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('创建任务', err);
    }
  }

  async function createMany(inputs: TaskInput[]): Promise<Task[]> {
    if (inputs.length === 0) return [];
    // 批量写必须在一个事务里（任务书第 7 节：SQLite 并发）；
    // 方案 A：录制写语句，由 Rust db_tx 单连接执行（连接池拼事务会泄漏写锁）
    const ids: string[] = [];
    const now = nowISODateTime();
    try {
      await runInTransaction(exec, async (tx) => {
        for (const input of inputs) ids.push(await insertOne(tx, input, now));
      });
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('批量创建任务', err);
    }
    const tasks = await Promise.all(ids.map((id) => get(id)));
    return tasks.filter((t): t is Task => t !== null);
  }

  /** 由补丁构建 UPDATE 语句；无可更新字段时返回 null（update/bulkUpdate 共用） */
  function buildPatchSql(existing: Task, patch: TaskPatch): { sql: string; values: unknown[] } | null {
    const { assignments, values } = patchToSet(patch);

    // 子任务变了则重算进度（除非补丁显式给了 progress）
    if (patch.subtasks !== undefined && patch.progress === undefined) {
      assignments.push(`progress = $${values.length + 1}`);
      values.push(resolveProgress(patch.subtasks, existing.progress));
    }
    // 标记完成时进度置 100，取消完成时按子任务重算
    if (patch.status !== undefined && patch.progress === undefined && assignments.every((a) => !a.startsWith('progress'))) {
      if (patch.status === 'done') {
        assignments.push(`progress = $${values.length + 1}`);
        values.push(100);
      }
    }

    if (assignments.length === 0) return null;

    assignments.push(`updated_at = $${values.length + 1}`);
    values.push(nowISODateTime());
    values.push(existing.id);

    return { sql: `UPDATE tasks SET ${assignments.join(', ')} WHERE id = $${values.length}`, values };
  }

  async function update(id: string, patch: TaskPatch): Promise<Task> {
    const existing = await mustGet(id);
    const stmt = buildPatchSql(existing, patch);
    if (!stmt) return existing;

    try {
      await exec.execute(stmt.sql, stmt.values);
      return await mustGet(id);
    } catch (err) {
      throw wrapDbError('更新任务', err);
    }
  }

  async function bulkUpdate(ids: string[], patch: TaskPatch): Promise<number> {
    if (ids.length === 0) return 0;
    // 读取与建语句提到事务外（录制式事务内不允许 SELECT）
    const stmts: { sql: string; values: unknown[] }[] = [];
    for (const id of ids) {
      const existing = await mustGet(id);
      const stmt = buildPatchSql(existing, patch);
      if (stmt) stmts.push(stmt);
    }
    try {
      await runInTransaction(exec, async (tx) => {
        for (const s of stmts) await tx.execute(s.sql, s.values);
      });
      return ids.length;
    } catch (err) {
      throw err instanceof DbError ? err : wrapDbError('批量更新任务', err);
    }
  }

  async function setSubtasks(id: string, subtasks: Subtask[]): Promise<Task> {
    const progress = resolveProgress(subtasks, undefined);
    const status = subtasks.length > 0 && subtasks.every((s) => s.done) ? 'done' : undefined;
    const patch: TaskPatch = { subtasks, progress };
    if (status) patch.status = status;
    return update(id, patch);
  }

  async function toggleDone(id: string, done: boolean): Promise<Task> {
    return update(id, { status: done ? 'done' : 'in-progress', progress: done ? 100 : undefined });
  }

  async function softDelete(id: string): Promise<void> {
    try {
      await exec.execute(
        'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND deleted_at IS NULL',
        [nowISODateTime(), id],
      );
    } catch (err) {
      throw wrapDbError('删除任务', err);
    }
  }

  async function bulkSoftDelete(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    // 合并为单条 UPDATE：单语句自动提交，天然原子，无需手动事务
    const now = nowISODateTime();
    const inc = buildInClause(ids, 2);
    try {
      const r = await exec.execute(
        `UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE deleted_at IS NULL AND id IN ${inc.sql}`,
        [now, ...ids],
      );
      return r.rowsAffected;
    } catch (err) {
      throw wrapDbError('批量删除任务', err);
    }
  }

  async function restore(id: string): Promise<void> {
    try {
      await exec.execute(
        'UPDATE tasks SET deleted_at = NULL, updated_at = $1 WHERE id = $2',
        [nowISODateTime(), id],
      );
    } catch (err) {
      throw wrapDbError('恢复任务', err);
    }
  }

  async function purge(id: string): Promise<void> {
    try {
      await exec.execute('DELETE FROM task_dependencies WHERE task_id = $1 OR depends_on_id = $1', [id]);
      await exec.execute('DELETE FROM task_relations WHERE task_id = $1', [id]);
      await exec.execute('DELETE FROM tasks WHERE id = $1', [id]);
    } catch (err) {
      throw wrapDbError('彻底删除任务', err);
    }
  }

  async function purgeExpired(retentionDays = 30): Promise<number> {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - retentionDays);
    const pad = (n: number) => String(n).padStart(2, '0');
    const cutoffStr = `${cutoff.getFullYear()}-${pad(cutoff.getMonth() + 1)}-${pad(cutoff.getDate())}T00:00:00`;
    try {
      const r = await exec.execute('DELETE FROM tasks WHERE deleted_at IS NOT NULL AND deleted_at < $1', [
        cutoffStr,
      ]);
      return r.rowsAffected;
    } catch (err) {
      throw wrapDbError('清理回收站', err);
    }
  }

  async function duplicate(id: string): Promise<Task> {
    const src = await mustGet(id);
    const input: TaskInput = {
      ...(src as unknown as TaskInput),
      title: `${src.title}（副本）`,
      subtasks: src.subtasks.map((s) => ({ ...s, id: newId() })),
    };
    return create(input);
  }

  async function allDependencyEdges(): Promise<DependencyEdge[]> {
    try {
      const rows = await exec.select<{ task_id: string; depends_on_id: string }[]>(
        'SELECT task_id, depends_on_id FROM task_dependencies',
      );
      return rows.map((r) => ({ taskId: r.task_id, dependsOnId: r.depends_on_id }));
    } catch (err) {
      throw wrapDbError('读取依赖关系', err);
    }
  }

  async function dependencies(taskId: string): Promise<Task[]> {
    try {
      const rows = await exec.select<TaskRow[]>(
        `SELECT t.* FROM tasks t
         JOIN task_dependencies d ON d.depends_on_id = t.id
         WHERE d.task_id = $1 AND t.deleted_at IS NULL`,
        [taskId],
      );
      return rows.map(rowToTask);
    } catch (err) {
      throw wrapDbError('读取前置任务', err);
    }
  }

  async function dependents(taskId: string): Promise<Task[]> {
    try {
      const rows = await exec.select<TaskRow[]>(
        `SELECT t.* FROM tasks t
         JOIN task_dependencies d ON d.task_id = t.id
         WHERE d.depends_on_id = $1 AND t.deleted_at IS NULL`,
        [taskId],
      );
      return rows.map(rowToTask);
    } catch (err) {
      throw wrapDbError('读取后置任务', err);
    }
  }

  async function addDependency(taskId: string, dependsOnId: string): Promise<void> {
    if (taskId === dependsOnId) {
      throw new DependencyCycleError([taskId, dependsOnId]);
    }
    const edges = await allDependencyEdges();
    const cycle = findCycleIfAdded(edges, taskId, dependsOnId);
    if (cycle) throw new DependencyCycleError(cycle);
    try {
      await exec.execute(
        'INSERT OR IGNORE INTO task_dependencies (task_id, depends_on_id) VALUES ($1, $2)',
        [taskId, dependsOnId],
      );
    } catch (err) {
      throw wrapDbError('添加依赖', err);
    }
  }

  async function removeDependency(taskId: string, dependsOnId: string): Promise<void> {
    try {
      await exec.execute(
        'DELETE FROM task_dependencies WHERE task_id = $1 AND depends_on_id = $2',
        [taskId, dependsOnId],
      );
    } catch (err) {
      throw wrapDbError('移除依赖', err);
    }
  }

  async function isBlocked(taskId: string): Promise<boolean> {
    try {
      const rows = await exec.select<{ n: number }[]>(
        `SELECT COUNT(*) AS n FROM task_dependencies d
         JOIN tasks t ON t.id = d.depends_on_id
         WHERE d.task_id = $1 AND t.status <> 'done' AND t.deleted_at IS NULL`,
        [taskId],
      );
      return (rows[0]?.n ?? 0) > 0;
    } catch (err) {
      throw wrapDbError('检查阻塞状态', err);
    }
  }

  return {
    get,
    listByRange,
    list,
    count,
    listDeleted,
    create,
    createMany,
    update,
    bulkUpdate,
    setSubtasks,
    toggleDone,
    softDelete,
    bulkSoftDelete,
    restore,
    purge,
    purgeExpired,
    duplicate,
    allDependencyEdges,
    dependencies,
    dependents,
    addDependency,
    removeDependency,
    isBlocked,
  };
}
