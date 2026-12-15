// 主键生成（A1 / hhy）
// 不引入 uuid 依赖（任务书禁止未申报依赖）：优先用运行时自带 crypto.randomUUID，
// 退化为时间戳 + 随机数，保证同机唯一即可（SQLite 单机库，无需全局唯一）。

export function newId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 10);
  return `${t}-${r}`;
}
