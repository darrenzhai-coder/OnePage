// 数据源契约：统计模块不写 SQL、不打开数据库文件，只向 hhy 的 repository 要数据。
// 为了让 D1 能独立开发与演示，数据源有两种实现：
//   - repository：调用 src/lib/db 暴露的 repository 函数（集成后使用）；
//   - mock：fixtures 假数据（VITE_USE_MOCK=1 或 repository 尚未就绪时使用）。
import type { ISODate, LocalCounter } from '@contracts/types';
import type { StatsTask, TaskTypeInfo } from '../lib/metrics';
import type { WeekWindow } from '../lib/dates';

export type StatsSourceKind = 'repository' | 'mock';

export interface StatsDataset {
  tasks: StatsTask[];
  taskTypes: TaskTypeInfo[];
  counters: LocalCounter[];
  /** 实际取数来源，UI 上会明示（mock 时提示「演示数据」）。 */
  source: StatsSourceKind;
  /** 取数过程中被跳过的脏数据、回退原因等，展示给用户而不是静默吞掉。 */
  warnings: string[];
  loadedAt: string;
}

export interface StatsLoadRequest {
  week: WeekWindow;
  today: ISODate;
}

export interface StatsDataSource {
  readonly kind: StatsSourceKind;
  load(request: StatsLoadRequest): Promise<StatsDataset>;
}

/** repository 不可用（未合并 hhy 的实现或函数改名）时抛出，由上层决定回退 mock。 */
export class StatsRepositoryUnavailableError extends Error {
  readonly code = 'STATS_REPOSITORY_UNAVAILABLE';

  constructor(message: string) {
    super(message);
    this.name = 'StatsRepositoryUnavailableError';
  }
}

/** repository 返回了无法识别的数据时抛出。 */
export class StatsDataInvalidError extends Error {
  readonly code = 'STATS_DATA_INVALID';

  constructor(message: string) {
    super(message);
    this.name = 'StatsDataInvalidError';
  }
}
