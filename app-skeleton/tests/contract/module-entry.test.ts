// 契约自测：模块入口必须满足 contracts/module-entry.md，外壳才能自动注册。
import { describe, expect, it } from 'vitest';
import statsModule from '../../src/modules/stats/index';
import {
  STATS_MODULE_ID,
  STATS_MODULE_NAME,
  STATS_MODULE_ORDER,
  STATS_MODULE_PERMISSIONS,
  STATS_MODULE_ROUTE,
  createStatsModuleDefinition,
} from '../../src/modules/stats/module-definition';
import { DEMO_ANCHOR } from '../../src/modules/stats/data/demo';
import { loadStatsDataset } from '../../src/modules/stats/data';
import { weekWindow } from '../../src/modules/stats/lib/dates';

describe('ModuleDefinition 契约', () => {
  it('id 为 kebab-case 且与目录名一致', () => {
    expect(statsModule.id).toBe(STATS_MODULE_ID);
    expect(statsModule.id).toBe('stats');
    expect(/^[a-z][a-z0-9-]*$/.test(statsModule.id)).toBe(true);
  });

  it('必填字段齐全（name / component）', () => {
    expect(statsModule.name).toBe(STATS_MODULE_NAME);
    expect(typeof statsModule.component).not.toBe('undefined');
    expect(statsModule.component).not.toBeNull();
  });

  it('可选字段符合契约（icon / order / route / permissions）', () => {
    expect(statsModule.icon).toBe('BarChart3');
    expect(statsModule.order).toBe(STATS_MODULE_ORDER);
    expect(statsModule.route).toBe(STATS_MODULE_ROUTE);
    expect(statsModule.permissions).toEqual([...STATS_MODULE_PERMISSIONS]);
    expect(statsModule.permissions).toContain('stats:read');
    expect(statsModule.permissions).toContain('task:read');
  });

  it('order 在统计模块的合理区间（导航靠后，不抢首屏）', () => {
    expect(STATS_MODULE_ORDER).toBeGreaterThanOrEqual(50);
    expect(STATS_MODULE_ORDER).toBeLessThan(100);
  });

  it('工厂函数可复用于外壳测试替身', () => {
    const fakeComponent = () => null;
    const definition = createStatsModuleDefinition(fakeComponent);
    expect(definition.component).toBe(fakeComponent);
    expect(definition.id).toBe('stats');
  });
});

describe('数据源契约', () => {
  it('mock 数据源可在无数据层时独立返回 fixtures', async () => {
    const week = weekWindow(DEMO_ANCHOR);
    const result = await loadStatsDataset({
      request: { week, today: DEMO_ANCHOR },
      forceSource: 'mock',
    });
    expect(result.dataset.source).toBe('mock');
    expect(result.dataset.tasks).toHaveLength(30);
    expect(result.dataset.taskTypes).toHaveLength(6);
  });

  it('repository 未就绪时回退 mock 并给出可读原因', async () => {
    const week = weekWindow(DEMO_ANCHOR);
    const result = await loadStatsDataset({
      request: { week, today: DEMO_ANCHOR },
      forceSource: 'repository',
    });
    // 集成前 src/lib/db 没有 listTasks，必然回退；集成后该断言应改为真实数据
    expect(result.dataset.source).toBe('mock');
    expect(result.fallbackReason).toBeTruthy();
    expect(result.fallbackReason).toContain('repository');
    expect(result.dataset.tasks.length).toBeGreaterThan(0);
  });
});
