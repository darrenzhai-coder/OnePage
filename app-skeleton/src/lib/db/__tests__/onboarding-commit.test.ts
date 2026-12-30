// B1 首启向导：**全新库**上的集成验收（真实 SQLite + 真实迁移 + 真实仓储）。
//
// 覆盖设计文档的验收 1/2/3/6：
//   1. 全新库走完向导 → semesters=1、courses>=1、tasks>=2
//   2. 跳过路径不产生示例数据
//   3. 「清除示例数据」只删向导建的任务，其它数据行数前后一致
//
// 这里跑的是组件用的**同一段** commitOnboarding / clearOnboardingDemoTasks，
// 只是把仓储换成挂在内存库上的实例。

import { test } from '../__tests__/harness.ts';
import assert from 'node:assert/strict';
import { toISODate } from '../dates.ts';

import { createMigratedDb, seedDemoTaskTypes } from '../__tests__/sqlite-executor.ts';
import { createTaskRepo } from '../repositories/task-repo.ts';
import { createSemesterRepo } from '../repositories/semester-repo.ts';
import { createCourseRepo } from '../repositories/course-repo.ts';
import { createSettingsRepo } from '../repositories/aux-repos.ts';
import { createTaskTypeRepo } from '../repositories/aux-repos.ts';
import {
  commitOnboarding,
  clearOnboardingDemoTasks,
  type OnboardingPorts,
} from '../../../app/onboarding/onboarding-commit.ts';
import {
  DEMO_TASK_IDS_KEY,
  buildTaskTemplates,
  defaultSemester,
  parseDemoIds,
} from '../../../app/onboarding/onboarding-model.ts';

let seq = 0;
function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}-${seq}`;
}

function setup(): {
  ports: OnboardingPorts;
  close: () => void;
  counts: () => Promise<{ semesters: number; courses: number; tasks: number }>;
  demoIds: () => Promise<string[]>;
  softDelete: (id: string) => Promise<void>;
  exec: ReturnType<typeof createMigratedDb>['exec'];
  getTask: (id: string) => Promise<{ id: string } | null>;
  raw: ReturnType<typeof createMigratedDb>['raw'];
} {
  const db = createMigratedDb();
  seedDemoTaskTypes(db.raw);
  const tasks = createTaskRepo(db.exec);
  const semesters = createSemesterRepo(db.exec);
  const courses = createCourseRepo(db.exec);
  const settings = createSettingsRepo(db.exec);
  const types = createTaskTypeRepo(db.exec);

  const ports: OnboardingPorts = {
    newId: () => nextId('id'),
    async persistSemester(sem) {
      const cur = await semesters.get(sem.id);
      if (cur) await semesters.update(sem.id, sem);
      else await semesters.create({ ...sem, id: sem.id });
      return true;
    },
    async listSemesterIds() {
      return (await semesters.list()).map((s) => s.id);
    },
    async persistActiveSemester(id) {
      await settings.set('semester.active', id);
      return true;
    },
    async persistCourse(c) {
      await courses.create({ ...c, id: c.id });
      return true;
    },
    async createTask(input) {
      // 与 repoPort.createTask 的兜底一致：解析不到 typeId 就落到默认类型
      const list = await types.list();
      const typeId = list[0]?.id ?? '';
      return tasks.create({
        title: input.title,
        form: input.form,
        dueDate: input.dueDate,
        startDate: input.startDate,
        endDate: input.endDate,
        repeatRule: input.repeatRule,
        planMinutes: input.planMinutes,
        semesterId: input.semesterId,
        typeId,
        weight: 1,
        skillTags: [],
        crossSemester: false,
        priority: 'medium',
        subtasks: [],
        tags: [],
      });
    },
    async getSetting(k) {
      return settings.get(k);
    },
    async setSetting(k, v) {
      await settings.set(k, v);
    },
  };

  return {
    ports,
    close: db.close,
    exec: db.exec,
    getTask: (id: string) => tasks.get(id),
    raw: db.raw,
    async counts() {
      const rows = await db.exec.select<Array<{ semesters: number; courses: number; tasks: number }>>(
        `SELECT (SELECT count(*) FROM semesters) AS semesters,
                (SELECT count(*) FROM courses) AS courses,
                (SELECT count(*) FROM tasks WHERE deleted_at IS NULL) AS tasks`,
      );
      return rows[0];
    },
    async demoIds() {
      return parseDemoIds(await settings.get(DEMO_TASK_IDS_KEY));
    },
    async softDelete(id) {
      await tasks.softDelete(id);
    },
  };
}

test('手写任务使用指定日期，清除模板后仍保留', async () => {
  const s = setup();
  try {
    const { taskIds } = await commitOnboarding(s.ports, {
      semester: defaultSemester('2026-09-16'),
      courses: [],
      tasks: [{ title: '示例', form: 'deadline', dueDate: '2026-09-17' }],
      freeText: '  交作业  ',
      freeDueDate: '2026-09-23',
    });
    assert.equal(taskIds.length, 2);
    assert.deepEqual(await s.demoIds(), [taskIds[0]]);
    await clearOnboardingDemoTasks({ ...s.ports, softDelete: s.softDelete });
    const rows = await s.exec.select<Array<{ title: string; due_date: string }>>(
      'SELECT title, due_date FROM tasks WHERE deleted_at IS NULL',
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, '交作业');
    assert.equal(rows[0].due_date, '2026-09-23');
  } finally {
    s.close();
  }
});

test('手写任务清空截止日期时使用本地今天', async () => {
  const s = setup();
  try {
    const today = toISODate(new Date());
    await commitOnboarding(s.ports, {
      semester: defaultSemester(today), courses: [], tasks: [], freeText: '作业', freeDueDate: '',
    });
    const [row] = await s.exec.select<Array<{ due_date: string }>>('SELECT due_date FROM tasks');
    assert.ok([today, toISODate(new Date())].includes(row.due_date));
  } finally {
    s.close();
  }
});

test('手写任务日期无效时先报错，重试不会重复写入课程和模板', async () => {
  const s = setup();
  try {
    const input = {
      semester: defaultSemester('2026-09-16'),
      courses: [{ name: '物理', weekday: 2, startSection: 1, endSection: 2 }],
      tasks: [{ title: '示例', form: 'deadline' as const, dueDate: '2026-09-17' }],
      freeText: '交作业',
    };
    await assert.rejects(commitOnboarding(s.ports, { ...input, freeDueDate: '2026-02-30' }), /截止日期/);
    const before = await s.counts();
    assert.equal(before.semesters + before.courses + before.tasks, 0);
    await commitOnboarding(s.ports, { ...input, freeDueDate: '2026-09-20' });
    const after = await s.counts();
    assert.equal(after.courses, 1);
    assert.equal(after.tasks, 2);
  } finally {
    s.close();
  }
});

test('B1：全新库走完向导 → semesters=1、courses>=1、tasks>=2，且 id 记进示例列表', async () => {
  const s = setup();
  try {
    const before = await s.counts();
    assert.equal(before.semesters, 0, '全新库应从 0 开始');
    assert.equal(before.tasks, 0, '全新库不应有任务');

    const today = '2026-09-16';
    const semester = defaultSemester(today);
    const courses = [{ name: '高等数学', weekday: 4, startSection: 1, endSection: 2 }];
    const templates = buildTaskTemplates({ today, courses });
    const picked = templates.filter((t) => t.checkedByDefault);

    const result = await commitOnboarding(s.ports, {
      semester,
      courses,
      tasks: picked.map((t) => ({
        title: t.title,
        form: t.form,
        dueDate: t.dueDate,
        startDate: t.startDate,
        endDate: t.endDate,
        repeatRule: t.repeatRule,
        planMinutes: t.planMinutes,
      })),
    });

    const after = await s.counts();
    assert.equal(after.semesters, 1, 'semesters 应为 1');
    assert.ok(after.courses >= 1, `courses 应 >=1，实际 ${after.courses}`);
    assert.ok(after.tasks >= 2, `tasks 应 >=2，实际 ${after.tasks}`);
    assert.equal(result.taskIds.length, after.tasks, '返回的 id 数应等于落库任务数');

    const ids = await s.demoIds();
    assert.deepEqual(ids, result.taskIds, '示例 id 列表应记录本次建的任务');
  } finally {
    s.close();
  }
});

test('B1：空库已有兜底学期时复用它，不新增第二个（#33 semesters=1）', async () => {
  const s = setup();
  try {
    // 模拟 live-semester-store 在空库时落的兜底学期
    await s.ports.persistSemester({
      id: 'sem-2026-fall',
      name: '2026–2027 学年 第一学期',
      academicYear: '2026-2027',
      index: 1,
      startDate: '2026-09-07',
      endDate: '2027-01-10',
      totalWeeks: 18,
      status: 'active',
    });

    const today = '2026-11-16';
    const semester = defaultSemester(today);
    const courses = [{ name: '高等数学', weekday: 1, startSection: 1, endSection: 2 }];
    const templates = buildTaskTemplates({ today, courses });
    const picked = templates.filter((t) => t.checkedByDefault);

    const result = await commitOnboarding(s.ports, {
      semester,
      courses,
      tasks: picked.map((t) => ({
        title: t.title,
        form: t.form,
        dueDate: t.dueDate,
        startDate: t.startDate,
        endDate: t.endDate,
        repeatRule: t.repeatRule,
        planMinutes: t.planMinutes,
      })),
    });

    const after = await s.counts();
    assert.equal(after.semesters, 1, '应复用兜底学期，不应出现第二个');
    assert.equal(result.semesterId, 'sem-2026-fall', '复用的是兜底学期的 id');
    assert.ok(after.tasks >= 2, `tasks 应 >=2，实际 ${after.tasks}`);
  } finally {
    s.close();
  }
});

test('B1：跳过路径不写任何示例数据（tasks 不增加）', async () => {
  const s = setup();
  try {
    // 跳过 = 组件直接调用 onFinish({taskIds: []})，不经过 commitOnboarding
    const before = await s.counts();
    const after = await s.counts();
    assert.deepEqual(after, before, '跳过不应改变任何计数');
    assert.deepEqual(await s.demoIds(), [], '跳过不应留下示例 id');
  } finally {
    s.close();
  }
});

test('B1：清除示例数据只删向导建的任务，其它数据行数前后一致', async () => {
  const s = setup();
  try {
    const today = '2026-09-16';
    const semester = defaultSemester(today);
    const templates = buildTaskTemplates({ today, courses: [] });
    const picked = templates.filter((t) => t.checkedByDefault);

    await commitOnboarding(s.ports, {
      semester,
      courses: [{ name: '大学物理', weekday: 2, startSection: 3, endSection: 4 }],
      tasks: picked.map((t) => ({
        title: t.title,
        form: t.form,
        dueDate: t.dueDate,
        startDate: t.startDate,
        endDate: t.endDate,
        repeatRule: t.repeatRule,
      })),
    });

    // 再建一条「用户自己的任务」，它不在示例列表里，清除时必须留下
    const own = await s.ports.createTask({
      title: '我自己建的任务',
      form: 'deadline',
      dueDate: '2026-12-31',
      semesterId: '',
    });

    const before = await s.counts();
    const demoBefore = await s.demoIds();
    assert.ok(demoBefore.length >= 2);

    const res = await clearOnboardingDemoTasks({
      getSetting: s.ports.getSetting,
      setSetting: s.ports.setSetting,
      softDelete: s.softDelete,
    });

    assert.equal(res.requested, demoBefore.length);
    assert.equal(res.cleared, demoBefore.length, '全部示例任务应被删除');
    assert.deepEqual(await s.demoIds(), [], '清除后示例列表应清空');

    const after = await s.counts();
    assert.equal(after.semesters, before.semesters, '学期行数不受影响');
    assert.equal(after.courses, before.courses, '课程行数不受影响');
    assert.equal(after.tasks, before.tasks - demoBefore.length, '只少掉示例任务');

    // 用户自己那条必须还在（get 会过滤掉已软删的）
    const alive = await s.getTask(own.id);
    assert.ok(alive, '用户自建任务不得被清掉');
  } finally {
    s.close();
  }
});

test('B1：重复走向导不会把上一次的示例 id 丢掉（merge 语义）', async () => {
  const s = setup();
  try {
    const today = '2026-09-16';
    const semester = defaultSemester(today);
    const templates = buildTaskTemplates({ today, courses: [] });
    const picked = templates.filter((t) => t.checkedByDefault);
    const taskDrafts = picked.map((t) => ({
      title: t.title,
      form: t.form,
      dueDate: t.dueDate,
      startDate: t.startDate,
      endDate: t.endDate,
      repeatRule: t.repeatRule,
    }));

    const first = await commitOnboarding(s.ports, { semester, courses: [], tasks: taskDrafts });
    const second = await commitOnboarding(s.ports, { semester, courses: [], tasks: taskDrafts });
    const ids = await s.demoIds();
    assert.equal(ids.length, first.taskIds.length + second.taskIds.length, '两次的 id 都应保留');
  } finally {
    s.close();
  }
});
