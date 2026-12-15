// 数据层自测总入口（A1 / hhy）
//
// 为什么需要这个文件：本环境（DSH 沙箱）下 `node --test` 与 vitest 都会 spawn 子进程，
// 被 EPERM 拦下；而把测试文件当普通脚本执行时，node:test 会在本进程内直接跑完并汇总。
//
// 运行：
//   node src/lib/db/selftest.ts
// 退出码 0 = 全部通过；非 0 = 有失败（便于整合者放进 CI）。
//
// A2/A3 的测试是「可选加载」：单独解压 A1 的 zip 时不会因为缺少 src/modules/* 而报错；
// 三个模块都在时（combined 包或整合后的工程）会自动一并执行。

import './__tests__/logic.test.ts';
import './__tests__/task-repo.test.ts';
import './__tests__/backup.test.ts';
import './__tests__/perf.test.ts';
import './__tests__/events.test.ts';

const OPTIONAL_MODULE_TESTS = [
  ['甘特内核（A2）', '../../modules/gantt/__tests__/gantt.test.ts'],
  ['甘特拖拽状态机（A2）', '../../modules/gantt/__tests__/interaction.test.ts'],
  ['甘特写库动作（A2/A3）', '../../modules/gantt/__tests__/actions.test.ts'],
  ['任务条视觉规则（A2）', '../../modules/gantt/__tests__/visual.test.ts'],
  ['周历月历布局（A2）', '../../modules/gantt/__tests__/calendar.test.ts'],
  ['泳道顺序（A2）', '../../modules/gantt/__tests__/lane-order.test.ts'],
  ['性能采样（A2）', '../../modules/gantt/__tests__/perf.test.ts'],
  ['草稿映射（A3）', '../../modules/task/__tests__/draft-map.test.ts'],
  ['快速录入（A3）', '../../modules/task/__tests__/quick.test.ts'],
  ['详情抽屉键盘（A3）', '../../modules/task/__tests__/focus.test.ts'],
] as const;

for (const [label, spec] of OPTIONAL_MODULE_TESTS) {
  try {
    await import(spec);
  } catch (err) {
    // 只跳过「模块目录不存在」这一种情况；语法错误、导入失败必须在汇总里炸出来，
    // 否则会变成「测试文件写错了却显示全绿」的假绿。
    const code = (err as { code?: string }).code;
    if (code !== 'ERR_MODULE_NOT_FOUND') throw err;
    console.warn(`[selftest] 跳过 ${label}：未找到 ${spec}（单独交付 A1 时属正常）`);
  }
}
