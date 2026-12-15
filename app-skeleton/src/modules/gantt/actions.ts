// 甘特的写库动作（A2+A3 / hhy）——把「交互结果」翻译成 repository 调用
//
// 抽出来的目的同 interaction.ts：空白拖拽新建（A3-1 的第三种入口）之前只在组件里，
// 没有窗口就没法验证。这里只依赖一个窄接口（TaskWritePort），可以在 Node 里用
// 真实 SQLite 跑通「拖出一段 → 落库 → 按范围查得到」。

import type { Task, TaskInput, Priority } from '../../../../contracts/types.ts';
import type { TaskRepo } from '../../lib/db/repositories/task-repo.ts';
import type { TaskTypeRepo } from '../../lib/db/repositories/aux-repos.ts';

/** 甘特写库需要的最小能力（真实 repos 结构上满足，测试里可以只塞这两个） */
export interface TaskWritePort {
  tasks: Pick<TaskRepo, 'create' | 'update' | 'listByRange'>;
  taskTypes: Pick<TaskTypeRepo, 'list' | 'create'>;
}

export const DEFAULT_TASK_TITLE = '新任务';
export const DEFAULT_TYPE_NAME = '默认类型';
export const DEFAULT_TYPE_COLOR = '#4b5563';

export interface RangeDraft {
  /** 目标泳道的类型 id；为空时用第一个已存在类型（都没有则建「默认类型」） */
  typeId?: string;
  /** 拖拽区间的起止（含首尾），由 rectToDateRange 产出 */
  start: string;
  end: string;
  title?: string;
  priority?: Priority;
}

/** 起止颠倒时自动交换，保证落库不触发「结束早于开始」校验 */
export function normalizeRange(start: string, end: string): { start: string; end: string } {
  return start <= end ? { start, end } : { start: end, end: start };
}

/** 空白拖拽新建的默认 TaskInput（截止型，起止即拖出的区间） */
export function taskInputFromRange(draft: RangeDraft, typeId: string): TaskInput {
  const range = normalizeRange(draft.start, draft.end);
  return {
    title: draft.title?.trim() || DEFAULT_TASK_TITLE,
    form: 'deadline',
    typeId,
    startDate: range.start,
    dueDate: range.end,
    weight: 1,
    skillTags: [],
    crossSemester: false,
    priority: draft.priority ?? 'medium',
    subtasks: [],
    tags: [],
  };
}

/** 选中类型不存在时退回已有类型；一个类型都没有就建「默认类型」（首启可用） */
export async function ensureTaskTypeId(port: TaskWritePort, typeId?: string): Promise<string> {
  if (typeId) return typeId;
  const types = await port.taskTypes.list();
  if (types.length > 0) return types[0].id;
  const created = await port.taskTypes.create({ name: DEFAULT_TYPE_NAME, color: DEFAULT_TYPE_COLOR });
  return created.id;
}

export interface CreatedTask {
  task: Task;
  typeId: string;
}

/** 在拖出的区间里新建任务（A3-1 甘特入口） */
export async function createTaskInRange(port: TaskWritePort, draft: RangeDraft): Promise<CreatedTask> {
  const typeId = await ensureTaskTypeId(port, draft.typeId);
  const input = taskInputFromRange(draft, typeId);
  const task = await port.tasks.create(input);
  return { task, typeId };
}

/** 拖拽/内联编辑落库（统一入口，便于外层记录撤销条目） */
export async function applyTaskPatch(
  port: Pick<TaskWritePort, 'tasks'>,
  taskId: string,
  patch: Parameters<TaskRepo['update']>[1],
): Promise<Task> {
  return port.tasks.update(taskId, patch);
}
