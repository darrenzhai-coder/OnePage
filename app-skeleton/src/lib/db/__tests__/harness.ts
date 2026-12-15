// 测试运行器适配（A1 / hhy）
//
// 背景：团队约定 `pnpm test` = vitest（任务书第 2 节），但我最初为了能在受限环境里
// 跑真实 SQLite，用的是 node:test（`node --test` 会 spawn 子进程，在本机被 EPERM）。
// 两套运行器的 `test` 语义一致，差别只在「谁来收集用例」，所以做一层薄适配：
//
//   vitest 环境（pnpm test）  -> 用 vitest 的 test
//   node 环境（node selftest.ts）-> 用 node:test 的 test
//
// 判定依据：vitest 会设置 process.env.VITEST。
// 断言一律用 node:assert/strict，两套运行器都原生支持，不需要再适配。

type TestFn = (name: string, fn: () => unknown | Promise<unknown>) => unknown;

const isVitest = (): boolean => {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
  if (env?.VITEST) return true;
  return typeof (globalThis as Record<string, unknown>).__vitest_worker__ !== 'undefined';
};

async function pickTest(): Promise<TestFn> {
  if (isVitest()) {
    const { test } = await import('vitest');
    return test as unknown as TestFn;
  }
  const { test } = await import('node:test');
  return test as unknown as TestFn;
}

export const test: TestFn = await pickTest();
