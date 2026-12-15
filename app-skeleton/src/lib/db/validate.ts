// 任务字段校验（A1 / hhy，A3 表单复用）
// 依据规格 F1.6「任务形态与硬时间事件」与 F2.1 字段表：
//   截止型：必填截止时间；开始时间可空（空时甘特左端 = 截止 − 计划时长，默认 1 天）
//   时间块型：必填开始时间 + 结束时间；不可拉伸两端
//   长期型：必填开始 + 截止，且「重复规则」或「跨学期 = 是」至少一项
// 另外 12.1 M7 不变量：开始 ≤ 截止。

import type { TaskForm, TaskInput, TaskPatch, Task } from '../../../../contracts/types.ts';
import { isISODate, diffDays } from './dates.ts';

export interface ValidationIssue {
  field: string;
  message: string;
}

export const DEFAULT_PLAN_MINUTES_FALLBACK_DAYS = 1;

/** 甘特左端：开始时间缺失时按「截止 − 计划时长」推算（默认 1 天） */
export function effectiveStartDate(task: {
  form: TaskForm;
  startDate?: string;
  dueDate?: string;
  endDate?: string;
  planMinutes?: number;
}): string | undefined {
  if (task.startDate) return task.startDate;
  if (task.form === 'time-block') return task.endDate;
  if (!task.dueDate) return undefined;
  const days = task.planMinutes && task.planMinutes > 0
    ? Math.max(task.planMinutes / 1440, 0.5)
    : DEFAULT_PLAN_MINUTES_FALLBACK_DAYS;
  // 用 diffDays 的逆向：截止日期减天数（保留 0.5 天时向上取整到整天，渲染层再按比例处理）
  const back = Math.ceil(days);
  const d = new Date(`${task.dueDate}T00:00:00`);
  d.setDate(d.getDate() - back);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** 甘特右端：截止型=截止；时间块型=结束 */
export function effectiveEndDate(task: {
  form: TaskForm;
  dueDate?: string;
  endDate?: string;
  startDate?: string;
}): string | undefined {
  if (task.form === 'time-block') return task.endDate ?? task.startDate;
  return task.dueDate ?? task.endDate;
}

export function validateTaskInput(input: TaskInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const title = (input.title ?? '').trim();
  if (!title) issues.push({ field: 'title', message: '标题不能为空' });
  if (title.length > 200) issues.push({ field: 'title', message: '标题不能超过 200 字' });
  if (!input.typeId) issues.push({ field: 'typeId', message: '必须选择任务类型' });

  for (const [field, value] of [
    ['startDate', input.startDate],
    ['endDate', input.endDate],
    ['dueDate', input.dueDate],
  ] as const) {
    if (value !== undefined && value !== null && !isISODate(value)) {
      issues.push({ field, message: '日期格式应为 YYYY-MM-DD' });
    }
  }

  if (input.planMinutes !== undefined && input.planMinutes !== null) {
    if (!Number.isFinite(input.planMinutes) || input.planMinutes < 0) {
      issues.push({ field: 'planMinutes', message: '计划时长必须是非负分钟数' });
    }
  }

  const form: TaskForm = input.form ?? 'deadline';
  if (form === 'deadline') {
    if (!input.dueDate) issues.push({ field: 'dueDate', message: '截止型任务必须填截止时间' });
  } else if (form === 'time-block') {
    if (!input.startDate) issues.push({ field: 'startDate', message: '时间块型任务必须填开始时间' });
    if (!input.endDate) issues.push({ field: 'endDate', message: '时间块型任务必须填结束时间' });
    if (input.startDate && input.endDate && input.startDate > input.endDate) {
      issues.push({ field: 'endDate', message: '结束时间不能早于开始时间' });
    }
  } else if (form === 'long-term') {
    if (!input.startDate) issues.push({ field: 'startDate', message: '长期型任务必须填开始时间' });
    if (!input.dueDate) issues.push({ field: 'dueDate', message: '长期型任务必须填截止时间' });
    const hasRepeat = !!input.repeatRule && input.repeatRule.trim().length > 0;
    if (!hasRepeat && !input.crossSemester) {
      issues.push({
        field: 'repeatRule',
        message: '长期型任务需填写重复规则，或勾选「跨学期」',
      });
    }
  }

  // 全局不变量：开始 ≤ 截止（时间块型已在上面单独校验）
  if (input.startDate && input.dueDate && form !== 'time-block' && input.startDate > input.dueDate) {
    issues.push({ field: 'dueDate', message: '截止时间不能早于开始时间' });
  }

  if (input.weight !== undefined && input.weight !== null) {
    if (input.weight < 0.5 || input.weight > 2.0) {
      issues.push({ field: 'weight', message: '投入权重范围为 0.5~2.0' });
    }
  }

  return issues;
}

/**
 * 应用补丁后重新校验（A3 内联编辑用）。
 * 只校验与补丁相关的形态约束，避免因为历史数据不全而全程报错。
 */
export function validateTaskPatch(existing: Task, patch: TaskPatch): ValidationIssue[] {
  const merged: TaskInput = {
    ...(existing as unknown as TaskInput),
    ...patch,
  } as TaskInput;
  return validateTaskInput(merged);
}

/** 派生「已逾期」：截止时间已过且未完成（F2.1 明确说明不持久化） */
export function isOverdue(
  task: Pick<Task, 'form' | 'status' | 'dueDate' | 'endDate'>,
  today: string,
): boolean {
  if (task.status === 'done') return false;
  const deadline = task.form === 'time-block' ? task.endDate : task.dueDate;
  if (!deadline) return false;
  return diffDays(today, deadline) < 0;
}

/** 时间块是否与另一时间块冲突（同一天且区间重叠） */
export function timeBlocksConflict(
  a: { startDate?: string; endDate?: string },
  b: { startDate?: string; endDate?: string },
): boolean {
  if (!a.startDate || !a.endDate || !b.startDate || !b.endDate) return false;
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}
