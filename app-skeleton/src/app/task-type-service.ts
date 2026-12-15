// F19.1：任务类型系数（t）读取/修改。系数参与 U = min(1,c)×w×t，
// 规格要求「未列出的类型默认 1.0，可在设置修改」。

import type { TaskType } from '@contracts/types';
import { repoPort } from './repo-port';
import { invalidateScheduleSnapshot } from './schedule-service';

export function listTaskTypes(): Promise<TaskType[]> {
  return repoPort.getTaskTypes();
}

export async function setTaskTypeCoefficient(id: string, coefficient: number): Promise<TaskType> {
  const updated = await repoPort.updateTaskTypeCoefficient(id, coefficient);
  invalidateScheduleSnapshot();
  return updated;
}
