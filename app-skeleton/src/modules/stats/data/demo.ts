// 演示数据（fixtures）：10 门课的口径映射到 6 个任务类型、30 个任务、2 周记录。
// 目的：D1 可以脱离 hhy 的 repository 独立演示与自测（对应任务书「Mock 模式」与交付要求的 fixtures/）。
// 所有日期都相对「锚点日期所在周的周一」生成，因此任何一周打开演示都成立；
// 但单测请传固定锚点（如 2025-03-05）以保证数字可断言。
import type { LocalCounter } from '@contracts/types';
import type { ISODate } from '@contracts/types';
import { addDays, startOfWeek } from '../lib/dates';
import type { StatsTask, TaskTypeInfo } from '../lib/metrics';

/** 演示数据的默认锚点（周三），保证「今天」落在周中，逾期/未到期两种状态都有。 */
export const DEMO_ANCHOR: ISODate = '2025-03-05';

export function createDemoTaskTypes(): TaskTypeInfo[] {
  return [
    { id: 'type-course', name: '课程作业', color: '#4b5563' },
    { id: 'type-exam', name: '考试复习', color: '#dc2626' },
    { id: 'type-project', name: '项目 / 竞赛', color: '#2563eb' },
    { id: 'type-reading', name: '阅读 / 语言', color: '#16a34a' },
    { id: 'type-club', name: '社团 / 活动', color: '#d97706' },
    { id: 'type-personal', name: '个人事务', color: '#7c3aed' },
  ];
}

interface DemoTaskSpec {
  id: string;
  title: string;
  typeId: string;
  /** 相对锚点所在周周一的偏移天数；null 表示无截止日期（时间块/长期任务）。 */
  dueOffset: number | null;
  status: StatsTask['status'];
  planMinutes: number | null;
  direction: StatsTask['direction'];
  weight: number;
  /** 相对周一创建的偏移天数。 */
  createdOffset: number;
}

const DEMO_TASKS: readonly DemoTaskSpec[] = [
  // —— 本周（12 个，其中 7 个已完成）——
  { id: 'demo-01', title: '线性代数作业 第 3 章', typeId: 'type-course', dueOffset: 0, status: 'done', planMinutes: 90, direction: 'kaoyan', weight: 1, createdOffset: -12 },
  { id: 'demo-02', title: '六级听力精听 2 篇', typeId: 'type-reading', dueOffset: 1, status: 'done', planMinutes: 45, direction: 'abroad', weight: 1, createdOffset: -10 },
  { id: 'demo-03', title: '数据结构实验报告', typeId: 'type-project', dueOffset: 1, status: 'in-progress', planMinutes: 180, direction: 'employment', weight: 1.5, createdOffset: -14 },
  { id: 'demo-04', title: '概率论小测复习', typeId: 'type-exam', dueOffset: 2, status: 'done', planMinutes: 120, direction: 'kaoyan', weight: 1, createdOffset: -9 },
  { id: 'demo-05', title: '计算机网络作业 4', typeId: 'type-course', dueOffset: 3, status: 'done', planMinutes: 60, direction: 'employment', weight: 1, createdOffset: 0 },
  { id: 'demo-06', title: '社团活动策划案', typeId: 'type-club', dueOffset: 3, status: 'in-progress', planMinutes: 90, direction: undefined, weight: 1, createdOffset: 1 },
  { id: 'demo-07', title: '科研文献综述初稿', typeId: 'type-reading', dueOffset: 4, status: 'done', planMinutes: null, direction: 'baoyan', weight: 2, createdOffset: 2 },
  { id: 'demo-08', title: '操作系统 lab2', typeId: 'type-project', dueOffset: 4, status: 'not-started', planMinutes: 240, direction: 'employment', weight: 1.5, createdOffset: 2 },
  { id: 'demo-09', title: '毛概课程论文', typeId: 'type-course', dueOffset: 5, status: 'not-started', planMinutes: 300, direction: undefined, weight: 1, createdOffset: 3 },
  { id: 'demo-10', title: '每日单词打卡', typeId: 'type-reading', dueOffset: 5, status: 'done', planMinutes: 30, direction: 'abroad', weight: 1, createdOffset: -3 },
  { id: 'demo-11', title: '保研经验分享会准备', typeId: 'type-club', dueOffset: 6, status: 'not-started', planMinutes: null, direction: 'baoyan', weight: 1, createdOffset: -3 },
  { id: 'demo-12', title: '个人周复盘', typeId: 'type-personal', dueOffset: 6, status: 'done', planMinutes: 30, direction: 'personal', weight: 1, createdOffset: -1 },

  // —— 上周（10 个，其中 4 个当前仍未完成 → 逾期）——
  { id: 'demo-13', title: '高数期中错题整理', typeId: 'type-exam', dueOffset: -7, status: 'done', planMinutes: 150, direction: 'kaoyan', weight: 1, createdOffset: -15 },
  { id: 'demo-14', title: '数据库课设选题', typeId: 'type-project', dueOffset: -6, status: 'done', planMinutes: 120, direction: 'employment', weight: 1, createdOffset: -18 },
  { id: 'demo-15', title: '英语作文批改', typeId: 'type-reading', dueOffset: -6, status: 'not-started', planMinutes: 45, direction: 'abroad', weight: 1, createdOffset: -13 },
  { id: 'demo-16', title: '社团招新海报', typeId: 'type-club', dueOffset: -5, status: 'done', planMinutes: 60, direction: undefined, weight: 1, createdOffset: -12 },
  { id: 'demo-17', title: 'Python 爬虫练习', typeId: 'type-project', dueOffset: -4, status: 'not-started', planMinutes: null, direction: 'employment', weight: 1, createdOffset: -11 },
  { id: 'demo-18', title: '形势与政策笔记', typeId: 'type-course', dueOffset: -3, status: 'done', planMinutes: 40, direction: undefined, weight: 1, createdOffset: -10 },
  { id: 'demo-19', title: '保研目标院校调研', typeId: 'type-reading', dueOffset: -2, status: 'in-progress', planMinutes: 120, direction: 'baoyan', weight: 1, createdOffset: -9 },
  { id: 'demo-20', title: '线性代数复习', typeId: 'type-exam', dueOffset: -2, status: 'done', planMinutes: 90, direction: 'kaoyan', weight: 1, createdOffset: -9 },
  { id: 'demo-21', title: '个人财务记账', typeId: 'type-personal', dueOffset: -1, status: 'not-started', planMinutes: 20, direction: 'personal', weight: 1, createdOffset: -8 },
  { id: 'demo-22', title: '实验室组会汇报', typeId: 'type-project', dueOffset: -1, status: 'done', planMinutes: 60, direction: 'baoyan', weight: 1, createdOffset: -8 },

  // —— 下周（5 个）——
  { id: 'demo-23', title: '大学物理实验预习', typeId: 'type-course', dueOffset: 7, status: 'not-started', planMinutes: 60, direction: 'kaoyan', weight: 1, createdOffset: 1 },
  { id: 'demo-24', title: '六级真题一套', typeId: 'type-reading', dueOffset: 8, status: 'not-started', planMinutes: 90, direction: 'abroad', weight: 1, createdOffset: 1 },
  { id: 'demo-25', title: '互联网+比赛材料', typeId: 'type-project', dueOffset: 9, status: 'not-started', planMinutes: 300, direction: 'employment', weight: 1.5, createdOffset: 2 },
  { id: 'demo-26', title: '考研政治背诵', typeId: 'type-exam', dueOffset: 10, status: 'not-started', planMinutes: 120, direction: 'kaoyan', weight: 1, createdOffset: 3 },
  { id: 'demo-27', title: '社团换届会议', typeId: 'type-club', dueOffset: 12, status: 'not-started', planMinutes: null, direction: undefined, weight: 1, createdOffset: 3 },

  // —— 无截止日期（3 个，时间块 / 长期任务）——
  { id: 'demo-28', title: '每日 30 分钟阅读', typeId: 'type-reading', dueOffset: null, status: 'in-progress', planMinutes: 30, direction: 'exploration', weight: 1, createdOffset: -20 },
  { id: 'demo-29', title: '长期英语听力训练', typeId: 'type-reading', dueOffset: null, status: 'in-progress', planMinutes: null, direction: 'abroad', weight: 1, createdOffset: -25 },
  { id: 'demo-30', title: '毕设方向预研', typeId: 'type-project', dueOffset: null, status: 'not-started', planMinutes: 600, direction: 'baoyan', weight: 2, createdOffset: -30 },
];

/** 30 个演示任务；createdAt 取相对周一偏移当天的 09:00。 */
export function createDemoTasks(anchor: ISODate): StatsTask[] {
  const weekStart = startOfWeek(anchor);
  return DEMO_TASKS.map((spec) => ({
    id: spec.id,
    title: spec.title,
    typeId: spec.typeId,
    status: spec.status,
    weight: spec.weight,
    createdAt: `${addDays(weekStart, spec.createdOffset)}T09:00:00`,
    dueDate: spec.dueOffset === null ? undefined : addDays(weekStart, spec.dueOffset),
    planMinutes: spec.planMinutes === null ? undefined : spec.planMinutes,
    direction: spec.direction,
  }));
}

/** 本地计数器演示数据：最近 7 天的功能打开与任务创建/完成计数（F16.5）。 */
export function createDemoCounters(anchor: ISODate): LocalCounter[] {
  const features: readonly { featureId: string; eventType: string; base: number }[] = [
    { featureId: 'app', eventType: 'launch', base: 2 },
    { featureId: 'stats', eventType: 'open', base: 1 },
    { featureId: 'gantt', eventType: 'open', base: 3 },
    { featureId: 'quick-capture', eventType: 'open', base: 2 },
    { featureId: 'task', eventType: 'create', base: 3 },
    { featureId: 'task', eventType: 'complete', base: 2 },
  ];
  const counters: LocalCounter[] = [];
  for (let dayOffset = 6; dayOffset >= 0; dayOffset -= 1) {
    const date = addDays(anchor, -dayOffset);
    features.forEach((feature, index) => {
      const count = Math.max(0, feature.base - ((dayOffset + index) % 3));
      if (count === 0) return;
      counters.push({
        date,
        sessionId: `demo-session-${date}`,
        featureId: feature.featureId,
        eventType: feature.eventType,
        count,
      });
    });
  }
  return counters;
}
