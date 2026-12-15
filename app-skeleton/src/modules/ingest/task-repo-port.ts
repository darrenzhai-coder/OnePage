// B2 · 我向 A1（hhy）需要的仓库端口
//
// 与 B1 / B3 各自声明一份的原因一样：module-entry.md 禁止模块互相 import 内部实现。
// 三个模块的端口签名保持一致，等 hhy 的 TaskRepo 落地后各自换成 re-export 即可。

import type { ISODate, Task, TaskInput } from '@contracts/types';

export interface TaskRepository {
  createBatch(inputs: TaskInput[]): Promise<Task[]>;
  listByRange(start: ISODate, end: ISODate): Promise<Task[]>;
  findBySeries(seriesIds: string[]): Promise<Task[]>;
}
