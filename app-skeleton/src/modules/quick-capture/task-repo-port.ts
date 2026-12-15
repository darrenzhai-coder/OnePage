// B1 · 我向 A1（hhy）需要的仓库接口（端口定义）
//
// 为什么自己定义一遍：契约 types.ts 只有类型，没有 repository 的函数签名；
// hhy.md 只承诺了 listByRange / create / update / softDelete / restore / dependencies 六个，
// 而 B1 至少还要 createBatch（批量）与 findBySeries（幂等去重，B3 也要）。
// 这三个缺口已写进「接口确认单」，等 A1 落地后把本文件换成 re-export 即可，UI 不用改。

import type { ISODate, Task, TaskInput } from '@contracts/types';

export interface TaskRepository {
  create(input: TaskInput): Promise<Task>;
  createBatch(inputs: TaskInput[]): Promise<Task[]>;
  listByRange(start: ISODate, end: ISODate): Promise<Task[]>;
  findBySeries(seriesIds: string[]): Promise<Task[]>;
}

/** UI 只依赖端口，不依赖实现——真仓库到位时只换这一行的赋值。 */
export { MockTaskRepo } from './mock-task-repo';
