// 演示数据（A1 / hhy）
// 用途：① VITE_USE_MOCK=1 时首启灌库，便于脱机演示；② 单测与性能测试的数据来源。
// 全部使用固定 id，保证可重复断言。
// 覆盖：截止型 / 时间块型 / 长期型三种形态、子任务、依赖、逾期、已完成、回收站样本。

import type {
  Task,
  TaskInput,
  Semester,
  Course,
  TaskType,
  Subtask,
} from '../../contracts/types.ts';

export const DEMO_SEMESTER_ID = 'sem-2025-fall';

export const DEMO_SEMESTER: Semester = {
  id: DEMO_SEMESTER_ID,
  name: '2025-2026 学年 第一学期',
  academicYear: '2025-2026',
  index: 1,
  startDate: '2025-09-01',
  endDate: '2026-01-18',
  totalWeeks: 20,
  status: 'active',
};

export const DEMO_TASK_TYPES: TaskType[] = [
  { id: 'tt-coursework', name: '课程作业', color: '#4b7bec', typeCoefficient: 1.1 },
  { id: 'tt-exam', name: '考试', color: '#e74c3c', typeCoefficient: 1.3 },
  { id: 'tt-lab', name: '实验', color: '#16a085', typeCoefficient: 1.2 },
  { id: 'tt-club', name: '社团', color: '#8e44ad', typeCoefficient: 0.9 },
  { id: 'tt-parttime', name: '兼职', color: '#e67e22', typeCoefficient: 1.0 },
  { id: 'tt-life', name: '生活', color: '#95a5a6', typeCoefficient: 0.8 },
  { id: 'tt-personal', name: '个人', color: '#f39c12', typeCoefficient: 1.0 },
];

export const DEMO_COURSES: Course[] = [
  {
    id: 'course-ds',
    semesterId: DEMO_SEMESTER_ID,
    name: '数据结构',
    teacher: '李老师',
    location: '教学楼 A302',
    weekday: 1,
    startSection: 1,
    endSection: 2,
    oddEven: 'all',
    color: '#4b7bec',
    credits: 4,
    courseStatus: 'taking',
    defaultDirection: 'employment',
    defaultInvestment: 'investment',
  },
  {
    id: 'course-os',
    semesterId: DEMO_SEMESTER_ID,
    name: '操作系统',
    teacher: '王老师',
    location: '教学楼 B105',
    weekday: 3,
    startSection: 3,
    endSection: 4,
    oddEven: 'odd',
    color: '#16a085',
    credits: 3,
    courseStatus: 'taking',
    defaultDirection: 'kaoyan',
    defaultInvestment: 'investment',
  },
  {
    id: 'course-english',
    semesterId: DEMO_SEMESTER_ID,
    name: '学术英语',
    teacher: 'Smith',
    location: '外语楼 201',
    weekday: 5,
    startSection: 1,
    endSection: 2,
    oddEven: 'even',
    color: '#8e44ad',
    credits: 2,
    courseStatus: 'taking',
    defaultDirection: 'abroad',
    defaultInvestment: 'investment',
  },
];

/** 建 TaskInput 的便捷函数：只写关心的字段，其余取默认值 */
export function mkTask(partial: Partial<TaskInput> & Pick<TaskInput, 'title' | 'typeId'>): TaskInput {
  return {
    form: 'deadline',
    weight: 1.0,
    skillTags: [],
    crossSemester: false,
    priority: 'medium',
    subtasks: [],
    tags: [],
    semesterId: DEMO_SEMESTER_ID,
    ...partial,
  };
}

export const DEMO_TASKS: TaskInput[] = [
  // 逾期样本（未完成且截止已过）：甘特红标验收用
  mkTask({
    title: '数据结构实验二：链表实现',
    typeId: 'tt-lab',
    form: 'deadline',
    startDate: '2025-10-06',
    dueDate: '2025-10-12',
    planMinutes: 240,
    priority: 'high',
    direction: 'employment',
    investment: 'investment',
    subtasks: [
      { id: 'st-1', title: '读题与设计', done: true },
      { id: 'st-2', title: '实现并测试', done: false },
      { id: 'st-3', title: '写实验报告', done: false },
    ] as Subtask[],
    tags: ['链表', '实验'],
    notes: '逾期样本：用于验证甘特逾期红标与筛选',
  }),
  // 进行中 + 子任务进度
  mkTask({
    title: '操作系统课程设计：进程调度',
    typeId: 'tt-lab',
    form: 'deadline',
    startDate: '2025-10-13',
    dueDate: '2025-11-02',
    planMinutes: 600,
    priority: 'high',
    status: 'in-progress',
    direction: 'kaoyan',
    investment: 'investment',
    subtasks: [
      { id: 'st-4', title: '选题目写方案', done: true },
      { id: 'st-5', title: '编码实现', done: true },
      { id: 'st-6', title: '跑通测试用例', done: false },
      { id: 'st-7', title: '答辩 PPT', done: false },
    ] as Subtask[],
    tags: ['调度', 'kurs'],
  }),
  // 时间块型（课程/面试类硬时间事件）
  mkTask({
    title: '数据结构（时间块）',
    typeId: 'tt-coursework',
    form: 'time-block',
    startDate: '2025-10-20',
    endDate: '2025-10-20',
    priority: 'medium',
    direction: 'employment',
    investment: 'consumption',
    subtasks: [],
    tags: ['课程'],
    notes: '时间块型：甘特以锁定块显示，不可拉伸两端',
  }),
  mkTask({
    title: '校园招聘宣讲会',
    typeId: 'tt-parttime',
    form: 'time-block',
    startDate: '2025-10-24',
    endDate: '2025-10-24',
    priority: 'high',
    direction: 'employment',
    investment: 'exploration',
    subtasks: [],
    tags: ['求职'],
  }),
  // 长期型（重复规则）
  mkTask({
    title: '每日英语单词',
    typeId: 'tt-life',
    form: 'long-term',
    startDate: '2025-09-01',
    dueDate: '2026-01-18',
    repeatRule: 'daily',
    priority: 'low',
    direction: 'abroad',
    investment: 'investment',
    subtasks: [],
    tags: ['习惯'],
  }),
  // 已完成
  mkTask({
    title: '学术英语演讲稿',
    typeId: 'tt-coursework',
    form: 'deadline',
    startDate: '2025-10-01',
    dueDate: '2025-10-08',
    planMinutes: 180,
    priority: 'medium',
    status: 'done',
    direction: 'abroad',
    investment: 'investment',
    subtasks: [
      { id: 'st-8', title: '查资料', done: true },
      { id: 'st-9', title: '写稿', done: true },
    ] as Subtask[],
    tags: ['演讲'],
  }),
  mkTask({
    title: '期中考试复习计划',
    typeId: 'tt-exam',
    form: 'deadline',
    startDate: '2025-10-20',
    dueDate: '2025-11-10',
    planMinutes: 900,
    priority: 'high',
    direction: 'kaoyan',
    investment: 'investment',
    subtasks: [],
    tags: ['复习', '考试'],
  }),
  mkTask({
    title: '社团纳新海报设计',
    typeId: 'tt-club',
    form: 'deadline',
    startDate: '2025-10-10',
    dueDate: '2025-10-18',
    planMinutes: 120,
    priority: 'low',
    direction: 'exploration',
    investment: 'exploration',
    subtasks: [],
    tags: ['社团'],
  }),
  mkTask({
    title: '家教兼职排班',
    typeId: 'tt-parttime',
    form: 'deadline',
    startDate: '2025-10-15',
    dueDate: '2025-10-25',
    planMinutes: 90,
    priority: 'low',
    investment: 'consumption',
    subtasks: [],
    tags: ['兼职'],
  }),
  mkTask({
    title: '简历初稿',
    typeId: 'tt-personal',
    form: 'deadline',
    startDate: '2025-10-05',
    dueDate: '2025-10-30',
    planMinutes: 300,
    priority: 'high',
    direction: 'employment',
    investment: 'investment',
    subtasks: [
      { id: 'st-10', title: '整理经历', done: true },
      { id: 'st-11', title: '排版', done: false },
    ] as Subtask[],
    tags: ['求职'],
  }),
];

/** 依赖：先完成 A 才能做 B（用于环检测与甘特箭头验收） */
export const DEMO_DEPENDENCIES: Array<{ taskIndex: number; dependsOnIndex: number }> = [
  { taskIndex: 6, dependsOnIndex: 0 }, // 期中复习 依赖 链表实验
  { taskIndex: 9, dependsOnIndex: 4 }, // 简历 依赖 英语单词（跨形态依赖示例）
];

/**
 * 生成大数据集，用于 F1.5 性能验收（1000 条任务）。
 * @param count 任务数
 * @param anchorDate 起始日期，默认 2025-10-01
 */
export function buildLargeDataset(count: number, anchorDate = '2025-10-01'): TaskInput[] {
  const types = DEMO_TASK_TYPES.map((t) => t.id);
  const out: TaskInput[] = [];
  const base = new Date(`${anchorDate}T00:00:00`);
  for (let i = 0; i < count; i += 1) {
    const start = new Date(base);
    start.setDate(start.getDate() + (i % 180));
    const end = new Date(start);
    end.setDate(end.getDate() + (i % 7));
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const statuses = ['not-started', 'in-progress', 'done'] as const;
    out.push({
      title: `压测任务 ${i + 1}`,
      form: i % 10 === 0 ? 'time-block' : 'deadline',
      typeId: types[i % types.length],
      startDate: iso(start),
      dueDate: iso(end),
      endDate: i % 10 === 0 ? iso(end) : undefined,
      planMinutes: 30 + (i % 12) * 30,
      weight: 1.0,
      skillTags: [],
      crossSemester: false,
      priority: (['low', 'medium', 'high'] as const)[i % 3],
      status: statuses[i % 3],
      progress: (i * 7) % 101,
      subtasks: [],
      tags: i % 5 === 0 ? ['压测'] : [],
      semesterId: DEMO_SEMESTER_ID,
    });
  }
  return out;
}

/** 供纯 UI 开发使用的完整假数据（不落库） */
export function buildMockDataset(): {
  semesters: Semester[];
  taskTypes: TaskType[];
  courses: Course[];
  tasks: Task[];
  dependencies: Array<{ taskId: string; dependsOnId: string }>;
} {
  const now = '2025-10-20T09:00:00';
  const tasks: Task[] = DEMO_TASKS.map((input, i) => ({
    ...input,
    id: `demo-task-${i + 1}`,
    settled: false,
    carryover: 'normal',
    status: input.status ?? 'not-started',
    progress: input.progress ?? 0,
    createdAt: now,
    updatedAt: now,
  }));
  return {
    semesters: [DEMO_SEMESTER],
    taskTypes: DEMO_TASK_TYPES,
    courses: DEMO_COURSES,
    tasks,
    dependencies: DEMO_DEPENDENCIES.map((d) => ({
      taskId: `demo-task-${d.taskIndex + 1}`,
      dependsOnId: `demo-task-${d.dependsOnIndex + 1}`,
    })),
  };
}
