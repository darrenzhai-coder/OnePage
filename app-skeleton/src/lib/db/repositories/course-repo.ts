// CourseRepo（A1 / hhy）
// 规格 F3 课程管理 + F2.2 级联规则：课程删除 → 其下任务转为「无课程」并保留。
// 任务与课程是多对多（task_relations），所以删除课程只清关系，不动任务本体。

import type { Course, CourseStatus, OddEven } from '../../../../../contracts/types.ts';
import type { SqlExecutor } from '../exec.ts';
import { wrapDbError, DbError, runInTransaction } from '../exec.ts';
import { newId } from '../ids.ts';

export interface CourseRow {
  id: string;
  semester_id: string;
  name: string;
  teacher: string | null;
  location: string | null;
  weekday: number;
  start_section: number;
  end_section: number;
  odd_even: string;
  color: string;
  credits: number | null;
  course_status: string;
  default_direction: string | null;
  default_investment: string | null;
}

export type CourseInput = Omit<Course, 'id'> & { id?: string };

export interface CourseRepo {
  listBySemester(semesterId: string): Promise<Course[]>;
  get(id: string): Promise<Course | null>;
  create(input: CourseInput): Promise<Course>;
  update(id: string, patch: Partial<CourseInput>): Promise<Course>;
  /** 删除课程：解除任务关联（任务保留，变为「无课程」），返回受影响任务数 */
  remove(id: string): Promise<number>;
  /** 课程 -> 时间块任务的默认颜色（甘特用；缺省回落到主题主色） */
  colorOf(courseId: string): Promise<string | undefined>;
}

const COLS =
  'id, semester_id, name, teacher, location, weekday, start_section, end_section, odd_even, color, credits, course_status, default_direction, default_investment';

export function rowToCourse(row: CourseRow): Course {
  return {
    id: row.id,
    semesterId: row.semester_id,
    name: row.name,
    teacher: row.teacher ?? undefined,
    location: row.location ?? undefined,
    weekday: row.weekday,
    startSection: row.start_section,
    endSection: row.end_section,
    oddEven: row.odd_even as OddEven,
    color: row.color,
    credits: row.credits ?? undefined,
    courseStatus: row.course_status as CourseStatus,
    defaultDirection: (row.default_direction ?? undefined) as Course['defaultDirection'],
    defaultInvestment: (row.default_investment ?? undefined) as Course['defaultInvestment'],
  };
}

export function createCourseRepo(exec: SqlExecutor): CourseRepo {
  async function listBySemester(semesterId: string): Promise<Course[]> {
    try {
      const rows = await exec.select<CourseRow[]>(
        `SELECT ${COLS} FROM courses WHERE semester_id = $1
         ORDER BY weekday ASC, start_section ASC, name ASC`,
        [semesterId],
      );
      return rows.map(rowToCourse);
    } catch (err) {
      throw wrapDbError('读取课程列表', err);
    }
  }

  async function get(id: string): Promise<Course | null> {
    try {
      const rows = await exec.select<CourseRow[]>(`SELECT ${COLS} FROM courses WHERE id = $1 LIMIT 1`, [id]);
      return rows.length > 0 ? rowToCourse(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('读取课程', err);
    }
  }

  async function create(input: CourseInput): Promise<Course> {
    if (!input.name?.trim()) throw new DbError('VALIDATION_FAILED', '课程名称不能为空');
    if (!input.semesterId) throw new DbError('VALIDATION_FAILED', '课程必须属于某个学期');
    if (input.startSection > input.endSection) {
      throw new DbError('VALIDATION_FAILED', '结束节次不能早于开始节次');
    }
    if (input.weekday < 1 || input.weekday > 7) {
      throw new DbError('VALIDATION_FAILED', '上课星期应为 1~7');
    }
    const id = input.id ?? newId();
    try {
      await exec.execute(
        `INSERT INTO courses (${COLS}) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          id,
          input.semesterId,
          input.name.trim(),
          input.teacher ?? null,
          input.location ?? null,
          input.weekday,
          input.startSection,
          input.endSection,
          input.oddEven ?? 'all',
          input.color ?? '#4b5563',
          input.credits ?? null,
          input.courseStatus ?? 'taking',
          input.defaultDirection ?? null,
          input.defaultInvestment ?? null,
        ],
      );
      const created = await get(id);
      if (!created) throw new DbError('DB_ERROR', '课程创建后读取失败');
      return created;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('创建课程', err);
    }
  }

  async function update(id: string, patch: Partial<CourseInput>): Promise<Course> {
    const map: Array<[keyof CourseInput, string]> = [
      ['semesterId', 'semester_id'],
      ['name', 'name'],
      ['teacher', 'teacher'],
      ['location', 'location'],
      ['weekday', 'weekday'],
      ['startSection', 'start_section'],
      ['endSection', 'end_section'],
      ['oddEven', 'odd_even'],
      ['color', 'color'],
      ['credits', 'credits'],
      ['courseStatus', 'course_status'],
      ['defaultDirection', 'default_direction'],
      ['defaultInvestment', 'default_investment'],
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
      if (!cur) throw new DbError('NOT_FOUND', `课程不存在：${id}`);
      return cur;
    }
    values.push(id);
    try {
      await exec.execute(`UPDATE courses SET ${assignments.join(', ')} WHERE id = $${values.length}`, values);
      const updated = await get(id);
      if (!updated) throw new DbError('NOT_FOUND', `课程不存在：${id}`);
      return updated;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('更新课程', err);
    }
  }

  async function remove(id: string): Promise<number> {
    try {
      const { rowsAffected } = await runInTransaction(exec, async (tx) => {
        await tx.execute("DELETE FROM task_relations WHERE relation_type = 'course' AND relation_id = $1", [id]);
        await tx.execute('DELETE FROM courses WHERE id = $1', [id]);
      });
      return rowsAffected[0] ?? 0;
    } catch (err) {
      throw wrapDbError('删除课程', err);
    }
  }

  async function colorOf(courseId: string): Promise<string | undefined> {
    const c = await get(courseId);
    return c?.color;
  }

  return { listBySemester, get, create, update, remove, colorOf };
}
