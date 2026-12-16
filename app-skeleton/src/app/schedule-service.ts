// F19 统一调度内核的外壳适配层。
//
// 纯公式在 src/lib/schedule/{urgency,free-time}.ts；这里只负责把
// 「当前学期课表 + 固定生活块 + 时间块任务 + 任务类型系数」拼成计算上下文，
// 供任务抽屉、今日待办、AI 建议、预警共同调用（F19.3：不得各算各的）。

import type { Course, ISODate, Task, TaskType } from '@contracts/types';
import { getSettingValue } from './settings-port';
import { repoPort } from './repo-port';
import { activeSemester, coursesOf } from '@/modules/semester/semester-store';
import { loadLiveState } from '@/modules/semester/live-semester-store';
import { buildSectionSlots, sectionRangeToBlock } from '@/modules/semester/sections';
import { matchesOddEven, weekOfDate } from '@/modules/semester/week-index';
import {
  FIXED_BLOCKS_SETTING_KEY,
  WORK_WINDOW_SETTING_KEY,
  createFreeMinutesBetween,
  freeSlotsOfDay,
  parseFixedBlocks,
  parseWorkWindow,
} from '@/lib/schedule/free-time';
import type { ClockInterval, FixedBlock, FreeTimeContext } from '@/lib/schedule/free-time';
import { DEFAULT_SCHEDULE } from '@/modules/semester/sections';
import type { ScheduleConfig } from '@/modules/semester/sections';
import { parseISODate } from '@/lib/db/dates';
import { onTaskChanged } from '@/lib/db/events';
import {
  computeUrgencyBatch,
  resolvePlanMinutes,
  typeCoefficientOf,
} from '@/lib/schedule/urgency';
import type { UrgencyBatchResult } from '@/lib/schedule/urgency';

export interface ScheduleSnapshot {
  tasks: Task[];
  types: TaskType[];
  courses: Course[];
  fixedBlocks: FixedBlock[];
  /** 未导入课表时使用的估算工作时段（F19.2） */
  workWindow: ClockInterval;
  /** 未导入课表 → 降级到工作时段 */
  degraded: boolean;
  semester?: { id: string; name: string; startDate: ISODate; endDate: ISODate; totalWeeks: number };
  context: FreeTimeContext;
}

/** ISO 星期：周一=1 … 周日=7 */
function isoWeekdayOf(date: ISODate): number {
  const day = parseISODate(date).getDay();
  return day === 0 ? 7 : day;
}

function dayRange(task: Task): { start: ISODate; end: ISODate } | null {
  const start = task.startDate;
  const end = task.endDate ?? task.dueDate ?? task.startDate;
  if (!start || !end) return null;
  return start <= end ? { start, end } : { start: end, end: start };
}

function buildContext(
  courses: Course[],
  semester: { startDate: ISODate; endDate: ISODate; totalWeeks: number } | undefined,
  fixedBlocks: FixedBlock[],
  tasks: Task[],
  workWindow: ClockInterval,
  scheduleConfig: ScheduleConfig,
): FreeTimeContext {
  const hasTimetable = courses.length > 0;

  // 课程：按星期 + 教学周单双周展开；节次→时刻必须用 F3 设置里的作息表（默认 08:00 起、45 分钟/节）
  const intervalsOfDate = (date: ISODate): ClockInterval[] => {
    if (!hasTimetable || !semester) return [];
    const week = weekOfDate(semester, date);
    if (week === null) return [];
    const weekday = isoWeekdayOf(date);
    return courses
      .filter(
        (c) =>
          c.courseStatus !== 'taken' &&
          c.weekday === weekday &&
          matchesOddEven(c.oddEven, week),
      )
      .map((c) => sectionRangeToBlock(c.startSection, c.endSection, scheduleConfig))
      .filter((b): b is { start: string; end: string; startSection: number; endSection: number } => b !== null)
      .map((b) => ({ start: b.start, end: b.end }));
  };

  // 时间块任务：数据层只有日期、没有钟点，按 planMinutes 从当天最早空闲段扣除；
  // 连计划时长都没填的（无法判断占用长度）按整天占用处理，宁可低估空闲。
  const blockTasks = tasks.filter((t) => t.form === 'time-block' && t.status !== 'done' && !t.deletedAt);
  const reservedOfDate = (date: ISODate): number => {
    let minutes = 0;
    for (const task of blockTasks) {
      const range = dayRange(task);
      if (!range) continue;
      if (date >= range.start && date <= range.end) minutes += task.planMinutes ?? 0;
    }
    return minutes;
  };
  const unsizedWholeDay = (date: ISODate): boolean =>
    blockTasks.some((task) => {
      const range = dayRange(task);
      if (!range || date < range.start || date > range.end) return false;
      return !task.planMinutes;
    });

  const occupiedOfDate = (date: ISODate): ClockInterval[] => {
    const list = intervalsOfDate(date);
    if (unsizedWholeDay(date)) list.push({ start: '00:00', end: '24:00' });
    return list;
  };

  return {
    fixedBlocks,
    hasTimetable,
    workWindow,
    semester: semester ? { startDate: semester.startDate, endDate: semester.endDate } : undefined,
    occupiedOfDate,
    reservedMinutesOfDate: reservedOfDate,
  };
}

let snapshotCache: { at: number; value: ScheduleSnapshot } | null = null;

/** 读取当前课表/固定块/任务，组装调度上下文（5 秒内复用，避免列表反复计算） */
export async function loadScheduleSnapshot(force = false): Promise<ScheduleSnapshot> {
  if (!force && snapshotCache && Date.now() - snapshotCache.at < 5000) return snapshotCache.value;

  // 双源统一（T-20/T-26）：课表/学期唯一来源是 live 层（Tauri=SQLite，浏览器=localStorage 兜底），
  // 不再做「localStorage 为空回退数据层」的双源拼接，避免跨学期课程混入调度上下文。
  const state = await loadLiveState()
    .then((snap) => snap.state)
    .catch(() => null);

  const courses: Course[] = state ? coursesOf(state) : [];
  const semester = state ? activeSemester(state) : undefined;

  const [tasks, types, fixedRaw, workWindowRaw] = await Promise.all([
    repoPort.getTasks().catch(() => [] as Task[]),
    repoPort.getTaskTypes().catch(() => [] as TaskType[]),
    getSettingValue(FIXED_BLOCKS_SETTING_KEY).catch(() => null),
    getSettingValue(WORK_WINDOW_SETTING_KEY).catch(() => null),
  ]);

  const fixedBlocks = parseFixedBlocks(fixedRaw);
  const workWindow = parseWorkWindow(workWindowRaw);
  const scheduleConfig = state?.schedule ?? DEFAULT_SCHEDULE;
  const semesterRange = semester
    ? { startDate: semester.startDate, endDate: semester.endDate, totalWeeks: semester.totalWeeks }
    : undefined;
  const context = buildContext(courses, semesterRange, fixedBlocks, tasks, workWindow, scheduleConfig);

  const value: ScheduleSnapshot = {
    tasks,
    types,
    courses,
    fixedBlocks,
    workWindow,
    degraded: !context.hasTimetable,
    semester: semester
      ? {
          id: semester.id,
          name: semester.name,
          startDate: semester.startDate,
          endDate: semester.endDate,
          totalWeeks: semester.totalWeeks,
        }
      : undefined,
    context,
  };
  snapshotCache = { at: Date.now(), value };
  return value;
}

/** 强制失效（保存固定块、导入课表后调用） */
export function invalidateScheduleSnapshot(): void {
  snapshotCache = null;
}

// P0：统一失效入口——任何写库方广播 notifyTaskChanged（含其他窗口的 Tauri 桥回声），
// 调度快照缓存立即失效，紧迫度/空闲时段按新数据重算。
// 服务单例常驻订阅，不随组件卸载；模块未被加载时缓存尚不存在，无需处理。
onTaskChanged(() => invalidateScheduleSnapshot());

export interface TaskUrgencyOptions {
  /** 依赖未完成的任务：显示被阻塞，不进入排期建议 */
  blockedIds?: ReadonlySet<string>;
  now?: Date;
}

/** 批量计算紧迫度（同一函数，供所有智能功能调用） */
export async function computeUrgencies(
  tasks: readonly Task[],
  options: TaskUrgencyOptions = {},
): Promise<Map<string, UrgencyBatchResult>> {
  const snapshot = await loadScheduleSnapshot();
  const allTasks = snapshot.tasks.length > 0 ? snapshot.tasks : [...tasks];

  const items = tasks
    .map((t) => {
      const dueDate = t.dueDate ?? t.endDate;
      if (!dueDate) return null;
      const plan = resolvePlanMinutes(t, allTasks);
      return {
        id: t.id,
        dueDate,
        priority: t.priority,
        planMinutes: plan.minutes,
        typeCoefficient: typeCoefficientOf(t.typeId, snapshot.types),
        blocked: options.blockedIds?.has(t.id) ?? false,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const results = computeUrgencyBatch(items, {
    now: options.now,
    freeMinutesBetween: createFreeMinutesBetween(snapshot.context),
  });

  // F19.3：每次计算落快照（任务 ID、公式版本、时间、U/c/w/t），保留 30 天；
  // 预览环境无数据库时 repoPort 静默跳过，不影响返回值。
  void repoPort
    .saveUrgencySnapshots(
      [...results.values()].map((r) => ({
        taskId: r.id,
        formulaVersion: r.formulaVersion,
        u: r.U,
        c: r.c,
        w: r.w,
        t: r.t,
        level: r.level,
        availableMinutes: r.availableMinutes,
        planMinutes: r.planHours === null ? undefined : Math.round(r.planHours * 60),
        estimated: r.estimated,
        overdue: r.overdue,
        blocked: r.blocked,
      })),
    )
    .catch(() => undefined);

  return results;
}

/**
 * 单个任务的紧迫度（详情抽屉用）。
 * 必须带上其他未完成任务一起算：同窗口扣减依赖更早截止任务的承诺时长，
 * 否则抽屉里的 U 会和今日待办/AI 建议不一致（违反 F19.3）。
 */
export async function getTaskUrgency(
  task: Task,
  options: TaskUrgencyOptions = {},
): Promise<UrgencyBatchResult | null> {
  const snapshot = await loadScheduleSnapshot();
  const others = snapshot.tasks.filter(
    (t) => t.id !== task.id && t.status !== 'done' && !t.deletedAt,
  );
  const map = await computeUrgencies([task, ...others], options);
  return map.get(task.id) ?? null;
}

/** F19.3：读取任务最近几次快照（公式版本对比用；保留 30 天） */
export function listTaskUrgencySnapshots(taskId: string, limit = 5) {
  return repoPort.listUrgencySnapshots(taskId, limit);
}

/** 未来若干天的空闲时段（AI 排期 / 每日简报共用） */
export async function getFreeDays(days = 7, from: Date = new Date()): Promise<Array<{
  date: ISODate;
  totalMinutes: number;
  slots: Array<{ start: string; end: string; minutes: number }>;
  degraded: boolean;
}>> {
  const snapshot = await loadScheduleSnapshot();
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const day = freeSlotsOfDay(iso, snapshot.context);
    out.push({ date: iso, totalMinutes: day.totalMinutes, slots: day.slots, degraded: day.degraded });
  }
  return out;
}

/** 课表占用换算（给设置页预览用；未导课表时返回空） */
export async function sectionStartTimes(): Promise<Array<{ section: number; start: string; end: string }>> {
  try {
    const snap = await loadLiveState();
    return buildSectionSlots(snap.state.schedule);
  } catch {
    return [];
  }
}
