// B3 · 我向 A1（hhy）需要的仓库端口
//
// 为什么不复用 quick-capture 目录里的同名接口：module-entry.md 第 2 条禁止模块互相 import 内部实现。
// 这个接口与 hhy 的 TaskRepo 应当是同一套签名，等 A1 落地后由各模块自己换成 re-export，
// 不影响任何 UI 代码（这也是「端口 + 适配器」在这里唯一的价值）。

import type { ISODate, Task, TaskInput } from '@contracts/types';

export interface TaskRepository {
  create(input: TaskInput): Promise<Task>;
  createBatch(inputs: TaskInput[]): Promise<Task[]>;
  listByRange(start: ISODate, end: ISODate): Promise<Task[]>;
  findBySeries(seriesIds: string[]): Promise<Task[]>;
}
