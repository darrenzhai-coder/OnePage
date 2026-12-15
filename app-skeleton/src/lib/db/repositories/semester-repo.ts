// SemesterRepo（A1 / hhy）
// 规格 F3 学期设置 + F2.2 删除规则：学期默认禁止删除，仅当显式选择
// 「删除学期并连带删除其中任务」时执行（调用方必须二次确认后再传 cascadeTasks）。

import type { Semester, SemesterStatus } from '../../../../../contracts/types.ts';
import type { SqlExecutor } from '../exec.ts';
import { wrapDbError, DbError, runInTransaction } from '../exec.ts';
import { newId } from '../ids.ts';
import { nowISODateTime, diffDays, todayISO } from '../dates.ts';

export interface SemesterRow {
  id: string;
  name: string;
  academic_year: string;
  sem_index: number;
  start_date: string;
  end_date: string;
  total_weeks: number;
  status: string;
  archived_at: string | null;
}

export type SemesterInput = Omit<Semester, 'id' | 'archivedAt'> & {
  id?: string;
  archivedAt?: string;
};

export interface CurrentWeekInfo {
  semesterId: string;
  /** 第几教学周，1 起；不在学期区间内返回 0 */
  week: number;
  /** 本周是该学期的第几天（0 起） */
  dayOfWeek: number;
}

export interface SemesterRepo {
  list(): Promise<Semester[]>;
  get(id: string): Promise<Semester | null>;
  getActive(): Promise<Semester | null>;
  create(input: SemesterInput): Promise<Semester>;
  update(id: string, patch: Partial<SemesterInput>): Promise<Semester>;
  archive(id: string): Promise<Semester>;
  unarchive(id: string): Promise<Semester>;
  /**
   * 删除学期。默认拒绝（F2.2）；cascadeTasks=true 时连带软删除其中任务。
   * 返回被连带删除的任务数。
   */
  remove(id: string, cascadeTasks: boolean): Promise<number>;
  /** 当前教学周（F3：当前周次自动计算） */
  currentWeek(id: string, today?: string): Promise<CurrentWeekInfo>;
  /** 按日期找所属学期（F2.1 所属学期ID 默认按开始时间归属） */
  findByDate(date: string): Promise<Semester | null>;
}

function rowToSemester(row: SemesterRow): Semester {
  return {
    id: row.id,
    name: row.name,
    academicYear: row.academic_year,
    index: row.sem_index,
    startDate: row.start_date,
    endDate: row.end_date,
    totalWeeks: row.total_weeks,
    status: row.status as SemesterStatus,
    archivedAt: row.archived_at ?? undefined,
  };
}

const COLS = 'id, name, academic_year, sem_index, start_date, end_date, total_weeks, status, archived_at';

export function createSemesterRepo(exec: SqlExecutor): SemesterRepo {
  async function list(): Promise<Semester[]> {
    try {
      const rows = await exec.select<SemesterRow[]>(
        `SELECT ${COLS} FROM semesters ORDER BY start_date DESC, sem_index DESC`,
      );
      return rows.map(rowToSemester);
    } catch (err) {
      throw wrapDbError('读取学期列表', err);
    }
  }

  async function get(id: string): Promise<Semester | null> {
    try {
      const rows = await exec.select<SemesterRow[]>(
        `SELECT ${COLS} FROM semesters WHERE id = $1 LIMIT 1`,
        [id],
      );
      return rows.length > 0 ? rowToSemester(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('读取学期', err);
    }
  }

  async function getActive(): Promise<Semester | null> {
    try {
      const rows = await exec.select<SemesterRow[]>(
        `SELECT ${COLS} FROM semesters WHERE status = 'active' ORDER BY start_date DESC LIMIT 1`,
      );
      return rows.length > 0 ? rowToSemester(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('读取当前学期', err);
    }
  }

  async function create(input: SemesterInput): Promise<Semester> {
    if (!input.name?.trim()) throw new DbError('VALIDATION_FAILED', '学期名称不能为空');
    if (!input.startDate || !input.endDate) {
      throw new DbError('VALIDATION_FAILED', '学期必须填起止日期');
    }
    if (input.startDate > input.endDate) {
      throw new DbError('VALIDATION_FAILED', '学期结束日期不能早于开始日期');
    }
    const id = input.id ?? newId();
    try {
      await exec.execute(
        `INSERT INTO semesters (${COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          id,
          input.name.trim(),
          input.academicYear ?? '',
          input.index ?? 1,
          input.startDate,
          input.endDate,
          input.totalWeeks ?? Math.max(1, Math.round(diffDays(input.startDate, input.endDate) / 7)),
          input.status ?? 'active',
          input.archivedAt ?? null,
        ],
      );
      const created = await get(id);
      if (!created) throw new DbError('DB_ERROR', '学期创建后读取失败');
      return created;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('创建学期', err);
    }
  }

  async function update(id: string, patch: Partial<SemesterInput>): Promise<Semester> {
    const map: Array<[keyof SemesterInput, string]> = [
      ['name', 'name'],
      ['academicYear', 'academic_year'],
      ['index', 'sem_index'],
      ['startDate', 'start_date'],
      ['endDate', 'end_date'],
      ['totalWeeks', 'total_weeks'],
      ['status', 'status'],
      ['archivedAt', 'archived_at'],
    ];
    const assignments: string[] = [];
    const values: unknown[] = [];
    for (const [key, col] of map) {
      if (!(key in patch)) continue;
      const v = patch[key];
      if (v === undefined) continue;
      assignments.push(`${col} = $${values.length + 1}`);
      values.push(v);
    }
    if (assignments.length === 0) {
      const cur = await get(id);
      if (!cur) throw new DbError('NOT_FOUND', `学期不存在：${id}`);
      return cur;
    }
    values.push(id);
    try {
      await exec.execute(`UPDATE semesters SET ${assignments.join(', ')} WHERE id = $${values.length}`, values);
      const updated = await get(id);
      if (!updated) throw new DbError('NOT_FOUND', `学期不存在：${id}`);
      return updated;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('更新学期', err);
    }
  }

  async function archive(id: string): Promise<Semester> {
    return update(id, { status: 'archived', archivedAt: nowISODateTime() });
  }

  async function unarchive(id: string): Promise<Semester> {
    // 直接写 SQL：update() 会跳过 undefined 字段，无法表达「清空 archived_at」
    try {
      await exec.execute("UPDATE semesters SET status = 'active', archived_at = NULL WHERE id = $1", [id]);
    } catch (err) {
      throw wrapDbError('取消归档学期', err);
    }
    const updated = await get(id);
    if (!updated) throw new DbError('NOT_FOUND', `学期不存在：${id}`);
    return updated;
  }

  async function remove(id: string, cascadeTasks: boolean): Promise<number> {
    // F2.2：学期默认禁止删除，必须由调用方显式确认连带删除
    if (!cascadeTasks) {
      throw new DbError(
        'SEMESTER_DELETE_FORBIDDEN',
        '学期默认不可删除；如需删除请显式选择「删除学期并连带删除其中任务」并二次确认',
      );
    }
    try {
      const { rowsAffected } = await runInTransaction(exec, async (tx) => {
        const now = nowISODateTime();
        await tx.execute(
          'UPDATE tasks SET deleted_at = $1, updated_at = $1 WHERE semester_id = $2 AND deleted_at IS NULL',
          [now, id],
        );
        // 课程、考试随学期删除（必须属于某学期）
        await tx.execute('DELETE FROM courses WHERE semester_id = $1', [id]);
        await tx.execute('DELETE FROM exams WHERE semester_id = $1', [id]);
        await tx.execute('DELETE FROM semesters WHERE id = $1', [id]);
      });
      return rowsAffected[0] ?? 0;
    } catch (err) {
      throw wrapDbError('删除学期', err);
    }
  }

  async function currentWeek(id: string, today: string = todayISO()): Promise<CurrentWeekInfo> {
    const sem = await get(id);
    if (!sem) throw new DbError('NOT_FOUND', `学期不存在：${id}`);
    const d = diffDays(sem.startDate, today);
    // 与学期起点对齐到周一，避免开学日不是周一时的周次错位
    const startOffset = diffDays(mondayOf(sem.startDate), sem.startDate);
    const adjusted = d + startOffset;
    const week = adjusted < 0 || today > sem.endDate ? 0 : Math.floor(adjusted / 7) + 1;
    return { semesterId: id, week, dayOfWeek: Math.max(0, adjusted % 7) };
  }

  async function findByDate(date: string): Promise<Semester | null> {
    try {
      const rows = await exec.select<SemesterRow[]>(
        `SELECT ${COLS} FROM semesters
         WHERE start_date <= $1 AND end_date >= $1
         ORDER BY start_date DESC LIMIT 1`,
        [date],
      );
      return rows.length > 0 ? rowToSemester(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('按日期查学期', err);
    }
  }

  return { list, get, getActive, create, update, archive, unarchive, remove, currentWeek, findByDate };
}

/** 该日期所在周的周一 */
function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  const dow = d.getDay();
  const offset = dow === 0 ? -6 : 1 - dow;
  d.setDate(d.getDate() + offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
