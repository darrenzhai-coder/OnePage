// mock 数据源：用 fixtures 提供假数据，使 D1 能脱离依赖独立开发/演示。
import type { StatsDataSource, StatsDataset, StatsLoadRequest } from './types';
import { createDemoCounters, createDemoTasks, createDemoTaskTypes } from './demo';

export class MockStatsSource implements StatsDataSource {
  readonly kind = 'mock' as const;

  private readonly anchor: string;

  constructor(anchor: string) {
    this.anchor = anchor;
  }

  async load(request: StatsLoadRequest): Promise<StatsDataset> {
    void request;
    return {
      tasks: createDemoTasks(this.anchor),
      taskTypes: createDemoTaskTypes(),
      counters: createDemoCounters(request.today),
      source: 'mock',
      warnings: ['当前为演示数据（fixtures），用于独立开发/验收；接入数据层后自动切换为真实数据'],
      loadedAt: new Date().toISOString(),
    };
  }
}
