// 辅助 repository（A1 / hhy）：任务类型 / 本地计数 / 设置 / 目标与里程碑 / 经历卡 / 模块配置
// 这几张表结构简单、逻辑薄，合并在一个文件里，避免十几个小文件；
// 对外仍按领域导出独立的 repo 工厂，调用方无需知道它们同源。

import type {
  TaskType,
  LocalCounter,
  Goal,
  Milestone,
  ExperienceCard,
  Direction,
  InvestmentAttr,
} from '../../../../../contracts/types.ts';
import type { SqlExecutor } from '../exec.ts';
import { wrapDbError, DbError, placeholders, runInTransaction } from '../exec.ts';
import { newId } from '../ids.ts';
import { nowISODateTime, todayISO } from '../dates.ts';

/* ------------------------------ 任务类型 ------------------------------ */

export interface TaskTypeRow {
  id: string;
  name: string;
  color: string;
  direction: string | null;
  investment: string | null;
  type_coefficient: number;
}

/** F19.1：类型系数 t，默认 1.0（M5 迁移口径） */
export interface TaskTypeInput {
  id?: string;
  name: string;
  color: string;
  direction?: Direction;
  investment?: InvestmentAttr;
  typeCoefficient?: number;
}

export interface TaskTypeRepo {
  list(): Promise<TaskType[]>;
  get(id: string): Promise<TaskType | null>;
  create(input: TaskTypeInput): Promise<TaskType>;
  update(id: string, patch: Partial<TaskTypeInput>): Promise<TaskType>;
  /** 删除类型前检查引用；有任务引用时抛错（避免脏数据） */
  remove(id: string): Promise<void>;
  /** 某类型下任务的中位计划时长（F16.2 估算值，不写回计划时长字段） */
  medianPlanMinutes(id: string): Promise<number | null>;
}

function rowToTaskType(r: TaskTypeRow): TaskType {
  return {
    id: r.id,
    name: r.name,
    color: r.color,
    direction: (r.direction ?? undefined) as Direction | undefined,
    investment: (r.investment ?? undefined) as InvestmentAttr | undefined,
    typeCoefficient: r.type_coefficient,
  };
}

export function createTaskTypeRepo(exec: SqlExecutor): TaskTypeRepo {
  async function list(): Promise<TaskType[]> {
    try {
      const rows = await exec.select<TaskTypeRow[]>(
        'SELECT id, name, color, direction, investment, type_coefficient FROM task_types ORDER BY name ASC',
      );
      return rows.map(rowToTaskType);
    } catch (err) {
      throw wrapDbError('读取任务类型', err);
    }
  }

  async function get(id: string): Promise<TaskType | null> {
    try {
      const rows = await exec.select<TaskTypeRow[]>(
        'SELECT id, name, color, direction, investment, type_coefficient FROM task_types WHERE id = $1 LIMIT 1',
        [id],
      );
      return rows.length > 0 ? rowToTaskType(rows[0]) : null;
    } catch (err) {
      throw wrapDbError('读取任务类型', err);
    }
  }

  async function create(input: TaskTypeInput): Promise<TaskType> {
    if (!input.name?.trim()) throw new DbError('VALIDATION_FAILED', '类型名称不能为空');
    const id = input.id ?? newId();
    try {
      await exec.execute(
        'INSERT INTO task_types (id, name, color, direction, investment, type_coefficient) VALUES ($1,$2,$3,$4,$5,$6)',
        [
          id,
          input.name.trim(),
          input.color,
          input.direction ?? null,
          input.investment ?? null,
          input.typeCoefficient ?? 1.0,
        ],
      );
      const created = await get(id);
      if (!created) throw new DbError('DB_ERROR', '类型创建后读取失败');
      return created;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('创建任务类型', err);
    }
  }

  async function update(id: string, patch: Partial<TaskTypeInput>): Promise<TaskType> {
    const map: Array<[keyof TaskTypeInput, string]> = [
      ['name', 'name'],
      ['color', 'color'],
      ['direction', 'direction'],
      ['investment', 'investment'],
      ['typeCoefficient', 'type_coefficient'],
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
      if (!cur) throw new DbError('NOT_FOUND', `类型不存在：${id}`);
      return cur;
    }
    values.push(id);
    try {
      await exec.execute(`UPDATE task_types SET ${assignments.join(', ')} WHERE id = $${values.length}`, values);
      const updated = await get(id);
      if (!updated) throw new DbError('NOT_FOUND', `类型不存在：${id}`);
      return updated;
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('更新任务类型', err);
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      const rows = await exec.select<{ n: number }[]>(
        'SELECT COUNT(*) AS n FROM tasks WHERE type_id = $1 AND deleted_at IS NULL',
        [id],
      );
      const n = rows[0]?.n ?? 0;
      if (n > 0) {
        throw new DbError('TYPE_IN_USE', `该类型下还有 ${n} 个任务，请先改类型再删除`);
      }
      await exec.execute('DELETE FROM task_types WHERE id = $1', [id]);
    } catch (err) {
      if (err instanceof DbError) throw err;
      throw wrapDbError('删除任务类型', err);
    }
  }

  async function medianPlanMinutes(id: string): Promise<number | null> {
    try {
      const rows = await exec.select<{ plan_minutes: number }[]>(
        `SELECT plan_minutes FROM tasks
         WHERE type_id = $1 AND plan_minutes IS NOT NULL AND deleted_at IS NULL
         ORDER BY plan_minutes ASC`,
        [id],
      );
      if (rows.length === 0) return null;
      const mid = Math.floor(rows.length / 2);
      return rows.length % 2 === 1
        ? rows[mid].plan_minutes
        : Math.round((rows[mid - 1].plan_minutes + rows[mid].plan_minutes) / 2);
    } catch (err) {
      throw wrapDbError('计算类型中位时长', err);
    }
  }

  return { list, get, create, update, remove, medianPlanMinutes };
}

/* ------------------------------ 本地计数 ------------------------------ */
// F16.5 / 实体字典「本地计数器」：日期、会话ID、功能ID、事件类型、次数。
// 纯本地、不上传，用于功能使用统计。

export interface CounterRepo {
  /** 计数 +1，返回计数后的值（UPSERT，避免并发插入冲突） */
  incr(featureId: string, eventType: string, sessionId: string, date?: string): Promise<number>;
  get(date: string, sessionId: string, featureId: string, eventType: string): Promise<number>;
  listByDate(date: string): Promise<LocalCounter[]>;
}

export function createCounterRepo(exec: SqlExecutor): CounterRepo {
  async function incr(
    featureId: string,
    eventType: string,
    sessionId: string,
    date: string = todayISO(),
  ): Promise<number> {
    try {
      await exec.execute(
        `INSERT INTO local_counters (date, session_id, feature_id, event_type, count)
         VALUES ($1, $2, $3, $4, 1)
         ON CONFLICT(date, session_id, feature_id, event_type)
         DO UPDATE SET count = count + 1`,
        [date, sessionId, featureId, eventType],
      );
      return get(date, sessionId, featureId, eventType);
    } catch (err) {
      throw wrapDbError('写入本地计数', err);
    }
  }

  async function get(
    date: string,
    sessionId: string,
    featureId: string,
    eventType: string,
  ): Promise<number> {
    try {
      const rows = await exec.select<{ count: number }[]>(
        `SELECT count FROM local_counters
         WHERE date = $1 AND session_id = $2 AND feature_id = $3 AND event_type = $4 LIMIT 1`,
        [date, sessionId, featureId, eventType],
      );
      return rows[0]?.count ?? 0;
    } catch (err) {
      throw wrapDbError('读取本地计数', err);
    }
  }

  async function listByDate(date: string): Promise<LocalCounter[]> {
    try {
      const rows = await exec.select<
        { date: string; session_id: string; feature_id: string; event_type: string; count: number }[]
      >(
        `SELECT date, session_id, feature_id, event_type, count
         FROM local_counters WHERE date = $1 ORDER BY feature_id ASC, event_type ASC`,
        [date],
      );
      return rows.map((r) => ({
        date: r.date,
        sessionId: r.session_id,
        featureId: r.feature_id,
        eventType: r.event_type,
        count: r.count,
      }));
    } catch (err) {
      throw wrapDbError('读取当日计数', err);
    }
  }

  return { incr, get, listByDate };
}

/* ------------------------------ 设置 ------------------------------ */
// 主题自定义 CSS（key = theme.customCss）等键值配置都走这里。

export interface SettingsRepo {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
  all(): Promise<Record<string, string>>;
}

export function createSettingsRepo(exec: SqlExecutor): SettingsRepo {
  return {
    async get(key) {
      try {
        const rows = await exec.select<{ value: string }[]>(
          'SELECT value FROM settings WHERE key = $1 LIMIT 1',
          [key],
        );
        return rows.length > 0 ? rows[0].value : null;
      } catch (err) {
        throw wrapDbError('读取设置', err);
      }
    },
    async set(key, value) {
      try {
        await exec.execute(
          `INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, $3)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          [key, value, nowISODateTime()],
        );
      } catch (err) {
        throw wrapDbError('保存设置', err);
      }
    },
    async remove(key) {
      try {
        await exec.execute('DELETE FROM settings WHERE key = $1', [key]);
      } catch (err) {
        throw wrapDbError('删除设置', err);
      }
    },
    async all() {
      try {
        const rows = await exec.select<{ key: string; value: string }[]>(
          'SELECT key, value FROM settings',
        );
        const out: Record<string, string> = {};
        for (const r of rows) out[r.key] = r.value;
        return out;
      } catch (err) {
        throw wrapDbError('读取全部设置', err);
      }
    },
  };
}

/* ------------------------------ 目标与里程碑 ------------------------------ */

export interface GoalRepo {
  list(): Promise<Goal[]>;
  create(input: Omit<Goal, 'id'> & { id?: string }): Promise<Goal>;
  update(id: string, patch: Partial<Omit<Goal, 'id'>>): Promise<Goal>;
  remove(id: string): Promise<number>;
  milestones(goalId: string): Promise<Milestone[]>;
  addMilestone(input: Omit<Milestone, 'id'> & { id?: string }): Promise<Milestone>;
  toggleMilestone(id: string, done: boolean): Promise<void>;
}

export function createGoalRepo(exec: SqlExecutor): GoalRepo {
  async function list(): Promise<Goal[]> {
    try {
      const rows = await exec.select<
        { id: string; direction: string; title: string; target_date: string | null; weight: number; status: string }[]
      >('SELECT id, direction, title, target_date, weight, status FROM goals ORDER BY direction ASC, weight DESC');
      return rows.map((r) => ({
        id: r.id,
        direction: r.direction as Direction,
        title: r.title,
        targetDate: r.target_date ?? undefined,
        weight: r.weight,
        status: r.status as Goal['status'],
      }));
    } catch (err) {
      throw wrapDbError('读取目标', err);
    }
  }

  async function create(input: Omit<Goal, 'id'> & { id?: string }): Promise<Goal> {
    const id = input.id ?? newId();
    try {
      await exec.execute(
        'INSERT INTO goals (id, direction, title, target_date, weight, status) VALUES ($1,$2,$3,$4,$5,$6)',
        [id, input.direction, input.title, input.targetDate ?? null, input.weight ?? 1.0, input.status ?? 'active'],
      );
      const g: Goal = {
        id,
        direction: input.direction,
        title: input.title,
        targetDate: input.targetDate,
        weight: input.weight ?? 1.0,
        status: input.status ?? 'active',
      };
      return g;
    } catch (err) {
      throw wrapDbError('创建目标', err);
    }
  }

  async function update(id: string, patch: Partial<Omit<Goal, 'id'>>): Promise<Goal> {
    const map: Array<[keyof Omit<Goal, 'id'>, string]> = [
      ['direction', 'direction'],
      ['title', 'title'],
      ['targetDate', 'target_date'],
      ['weight', 'weight'],
      ['status', 'status'],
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
    if (assignments.length > 0) {
      values.push(id);
      try {
        await exec.execute(`UPDATE goals SET ${assignments.join(', ')} WHERE id = $${values.length}`, values);
      } catch (err) {
        throw wrapDbError('更新目标', err);
      }
    }
    const all = await list();
    const found = all.find((g) => g.id === id);
    if (!found) throw new DbError('NOT_FOUND', `目标不存在：${id}`);
    return found;
  }

  async function remove(id: string): Promise<number> {
    // F2.2：目标删除 → 关联任务解除关联（不改任务本体）
    try {
      const { rowsAffected } = await runInTransaction(exec, async (tx) => {
        await tx.execute("DELETE FROM task_relations WHERE relation_type = 'goal' AND relation_id = $1", [id]);
        await tx.execute('DELETE FROM milestones WHERE goal_id = $1', [id]);
        await tx.execute('DELETE FROM goals WHERE id = $1', [id]);
      });
      return rowsAffected[0] ?? 0;
    } catch (err) {
      throw wrapDbError('删除目标', err);
    }
  }

  async function milestones(goalId: string): Promise<Milestone[]> {
    try {
      const rows = await exec.select<
        { id: string; goal_id: string; title: string; date: string | null; done: number }[]
      >('SELECT id, goal_id, title, date, done FROM milestones WHERE goal_id = $1 ORDER BY date ASC, title ASC', [
        goalId,
      ]);
      return rows.map((r) => ({
        id: r.id,
        goalId: r.goal_id,
        title: r.title,
        date: r.date ?? undefined,
        done: r.done === 1,
      }));
    } catch (err) {
      throw wrapDbError('读取里程碑', err);
    }
  }

  async function addMilestone(input: Omit<Milestone, 'id'> & { id?: string }): Promise<Milestone> {
    const id = input.id ?? newId();
    try {
      await exec.execute(
        'INSERT INTO milestones (id, goal_id, title, date, done) VALUES ($1,$2,$3,$4,$5)',
        [id, input.goalId, input.title, input.date ?? null, input.done ? 1 : 0],
      );
      return { id, goalId: input.goalId, title: input.title, date: input.date, done: input.done ?? false };
    } catch (err) {
      throw wrapDbError('创建里程碑', err);
    }
  }

  async function toggleMilestone(id: string, done: boolean): Promise<void> {
    try {
      await exec.execute('UPDATE milestones SET done = $1 WHERE id = $2', [done ? 1 : 0, id]);
    } catch (err) {
      throw wrapDbError('更新里程碑', err);
    }
  }

  return { list, create, update, remove, milestones, addMilestone, toggleMilestone };
}

/* ------------------------------ 经历卡 ------------------------------ */

export interface ExperienceRepo {
  list(): Promise<ExperienceCard[]>;
  create(input: Omit<ExperienceCard, 'id'> & { id?: string }): Promise<ExperienceCard>;
  update(id: string, patch: Partial<Omit<ExperienceCard, 'id'>>): Promise<void>;
  remove(id: string): Promise<void>;
}

export function createExperienceRepo(exec: SqlExecutor): ExperienceRepo {
  async function list(): Promise<ExperienceCard[]> {
    try {
      const rows = await exec.select<
        {
          id: string;
          type: string;
          title: string;
          start_date: string | null;
          end_date: string | null;
          role: string | null;
          background: string | null;
          work: string | null;
          result: string | null;
          skill_tags: string;
          attachment_id: string | null;
          direction: string | null;
          source_task_id: string | null;
        }[]
      >('SELECT * FROM experience_cards ORDER BY start_date DESC, title ASC');
      return rows.map((r) => ({
        id: r.id,
        type: r.type as ExperienceCard['type'],
        title: r.title,
        startDate: r.start_date ?? undefined,
        endDate: r.end_date ?? undefined,
        role: r.role ?? undefined,
        background: r.background ?? undefined,
        work: r.work ?? undefined,
        result: r.result ?? undefined,
        skillTags: safeArray(r.skill_tags),
        attachmentId: r.attachment_id ?? undefined,
        direction: (r.direction ?? undefined) as Direction | undefined,
        sourceTaskId: r.source_task_id ?? undefined,
      }));
    } catch (err) {
      throw wrapDbError('读取经历卡', err);
    }
  }

  async function create(input: Omit<ExperienceCard, 'id'> & { id?: string }): Promise<ExperienceCard> {
    const id = input.id ?? newId();
    try {
      await exec.execute(
        `INSERT INTO experience_cards
         (id, type, title, start_date, end_date, role, background, work, result, skill_tags, attachment_id, direction, source_task_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          id,
          input.type,
          input.title,
          input.startDate ?? null,
          input.endDate ?? null,
          input.role ?? null,
          input.background ?? null,
          input.work ?? null,
          input.result ?? null,
          JSON.stringify(input.skillTags ?? []),
          input.attachmentId ?? null,
          input.direction ?? null,
          input.sourceTaskId ?? null,
        ],
      );
      return { ...input, id } as ExperienceCard;
    } catch (err) {
      throw wrapDbError('创建经历卡', err);
    }
  }

  async function update(id: string, patch: Partial<Omit<ExperienceCard, 'id'>>): Promise<void> {
    const map: Array<[keyof Omit<ExperienceCard, 'id'>, string]> = [
      ['type', 'type'],
      ['title', 'title'],
      ['startDate', 'start_date'],
      ['endDate', 'end_date'],
      ['role', 'role'],
      ['background', 'background'],
      ['work', 'work'],
      ['result', 'result'],
      ['skillTags', 'skill_tags'],
      ['attachmentId', 'attachment_id'],
      ['direction', 'direction'],
      ['sourceTaskId', 'source_task_id'],
    ];
    const assignments: string[] = [];
    const values: unknown[] = [];
    for (const [key, col] of map) {
      if (!(key in patch)) continue;
      const v = patch[key];
      if (v === undefined) continue;
      assignments.push(`${col} = $${values.length + 1}`);
      values.push(key === 'skillTags' ? JSON.stringify(v ?? []) : v);
    }
    if (assignments.length === 0) return;
    values.push(id);
    try {
      await exec.execute(
        `UPDATE experience_cards SET ${assignments.join(', ')} WHERE id = $${values.length}`,
        values,
      );
    } catch (err) {
      throw wrapDbError('更新经历卡', err);
    }
  }

  async function remove(id: string): Promise<void> {
    try {
      await exec.execute('DELETE FROM experience_cards WHERE id = $1', [id]);
    } catch (err) {
      throw wrapDbError('删除经历卡', err);
    }
  }

  return { list, create, update, remove };
}

function safeArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? (v as string[]) : [];
  } catch {
    return [];
  }
}

/* ------------------------------ 模块配置 ------------------------------ */
// F4.1 模块注册表 / v1.0 固定模块位：模块开关、顺序、配置 JSON。

export interface ModuleConfig {
  moduleId: string;
  enabled: boolean;
  position: number;
  config: Record<string, unknown>;
}

export interface ModuleConfigRepo {
  list(): Promise<ModuleConfig[]>;
  upsert(input: ModuleConfig): Promise<void>;
  setEnabled(moduleId: string, enabled: boolean): Promise<void>;
}

export function createModuleConfigRepo(exec: SqlExecutor): ModuleConfigRepo {
  async function list(): Promise<ModuleConfig[]> {
    try {
      const rows = await exec.select<
        { module_id: string; enabled: number; position: number; config_json: string }[]
      >('SELECT module_id, enabled, position, config_json FROM module_configs ORDER BY position ASC');
      return rows.map((r) => ({
        moduleId: r.module_id,
        enabled: r.enabled === 1,
        position: r.position,
        config: parseObj(r.config_json),
      }));
    } catch (err) {
      throw wrapDbError('读取模块配置', err);
    }
  }

  async function upsert(input: ModuleConfig): Promise<void> {
    try {
      await exec.execute(
        `INSERT INTO module_configs (module_id, enabled, position, config_json) VALUES ($1,$2,$3,$4)
         ON CONFLICT(module_id) DO UPDATE SET
           enabled = excluded.enabled,
           position = excluded.position,
           config_json = excluded.config_json`,
        [input.moduleId, input.enabled ? 1 : 0, input.position, JSON.stringify(input.config ?? {})],
      );
    } catch (err) {
      throw wrapDbError('保存模块配置', err);
    }
  }

  async function setEnabled(moduleId: string, enabled: boolean): Promise<void> {
    try {
      await exec.execute('UPDATE module_configs SET enabled = $1 WHERE module_id = $2', [
        enabled ? 1 : 0,
        moduleId,
      ]);
    } catch (err) {
      throw wrapDbError('切换模块开关', err);
    }
  }

  return { list, upsert, setEnabled };
}

function parseObj(raw: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// 传给 placeholders 以保持工具函数被引用（避免打包器报未使用导入）
export const __placeholderHelper = placeholders;
