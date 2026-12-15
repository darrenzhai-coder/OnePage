// ExamRepo（A1 / hhy 补）
// 学期模块双源统一：考试安排从 localStorage 迁入 SQLite（迁移 003_exams.sql）。
// 行结构与 modules/semester/exams.ts 的 ExamEntry 一一对应；
// 数据层目录是唯一允许写 SQL 的地方，学期模块只调这里的接口。

import type { SqlExecutor } from '../exec.ts';
import { wrapDbError, DbError } from '../exec.ts';
import { newId } from '../ids.ts';
import type { ExamEntry } from '../../../modules/semester/exams.ts';

export interface ExamRow {
  id: string;
  semester_id: string;
  course_name: string;
  title: string | null;
  date: string;
  start_time: string;
  end_time: string;
  location: string | null;
}

export type ExamInput = Omit<ExamEntry, 'id'> & { id?: string };

export interface ExamRepo {
  listBySemester(semesterId: string): Promise<ExamEntry[]>;
  get(id: string): Promise<ExamEntry | null>;
  create(input: ExamInput): Promise<ExamEntry>;
  update(id: string, patch: Partial<ExamInput>): Promise<ExamEntry>;
  remove(id: string): Promise<void>;
}

const COLS = 'id, semester_id, course_name, title, date, start_time, end_time, location';

export function rowToExam(row: ExamRow): ExamEntry {
  return {
    id: row.id,
    semesterId: row.semester_id,
    courseName: row.course_name,
    title: row.title ?? undefined,
    date: row.date,
    startTime: row.start_time,
    endTime: row.end_time,
    location: row.location ?? undefined,
  };
}

export function createExamRepo(exec: SqlExecutor): ExamRepo {
  async function listBySemester(semesterId: string): Promise<ExamEntry[]> {
    try {
      const rows = await exec.select<ExamRow[]>(
        `SELECT ${COLS} FROM exams WHERE semester_id = $1 ORDER BY date ASC, start_time ASC`,
        [semesterId],
      );
      return rows.map(rowToExam);
    } catch (err) {
      throw wrapDbError('读取考试列表', err);
    }
  }

  async function get(id: string): Promise<ExamEntry | null> {
    try {
      const rows = await exec.select<ExamRow[]>(`SELECT ${COLS} FROM exams WHERE id = $1 LIMIT 1`, [id]);
      return rows.length > 0 ? rowToExam(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('读取考试', err);
    }
  }

  async function create(input: ExamInput): Promise<ExamEntry> {
    if (!input.courseName?.trim()) throw new DbError('VALIDATION_FAILED', '考试必须填课程名');
    if (!input.semesterId) throw new DbError('VALIDATION_FAILED', '考试必须属于某个学期');
    if (!input.date) throw new DbError('VALIDATION_FAILED', '考试必须填日期');
    const id = input.id ?? newId();
    try {
      await exec.execute(`INSERT INTO exams (${COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [
        id,
        input.semesterId,
        input.courseName.trim(),
        input.title ?? null,
        input.date,
        input.startTime,
        input.endTime,
        input.location ?? null,
      ]);
      const created = await get(id);
      if (!created) throw new DbError('DB_ERROR', '考试创建后读取失败');
      return created;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('创建考试', err);
    }
  }

  async function update(id: string, patch: Partial<ExamInput>): Promise<ExamEntry> {
    const map: Array<[keyof ExamInput, string]> = [
      ['semesterId', 'semester_id'],
      ['courseName', 'course_name'],
      ['title', 'title'],
      ['date', 'date'],
      ['startTime', 'start_time'],
      ['endTime', 'end_time'],
      ['location', 'location'],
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
      if (!cur) throw new DbError('NOT_FOUND', `考试不存在：${id}`);
      return cur;
    }
    values.push(id);
    try {
      await exec.execute(`UPDATE exams SET ${assignments.join(', ')} WHERE id = $${values.length}`, values);
      const updated = await get(id);
      if (!updated) throw new DbError('NOT_FOUND', `考试不存在：${id}`);
      return updated;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('更新考试', err);
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      await exec.execute('DELETE FROM exams WHERE id = $1', [id]);
    } catch (err) {
      throw wrapDbError('删除考试', err);
    }
  }

  return { listBySemester, get, create, update, remove };
}
