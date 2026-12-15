// 任务依赖图：环检测（A1 / hhy）
// 契约要求（F2.2）：v1.0 支持依赖字段 + 环检测，禁止 A→B→A。
// 语义：一条依赖边 (taskId, dependsOnId) 表示「必须先完成 dependsOnId，才能做 taskId」。
// 因此加入 (taskId → dependsOnId) 时，若 dependsOnId 已能（沿边传递地）到达 taskId，则成环。

export interface DependencyEdge {
  taskId: string;
  dependsOnId: string;
}

export class DependencyCycleError extends Error {
  readonly cycle: string[];
  constructor(cycle: string[]) {
    super(`DEPENDENCY_CYCLE: ${cycle.join(' -> ')}`);
    this.name = 'DependencyCycleError';
    this.cycle = cycle;
  }
}

/** 邻接表：taskId -> 它依赖的 dependsOnId 集合 */
export function buildAdjacency(edges: readonly DependencyEdge[]): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const e of edges) {
    let set = adj.get(e.taskId);
    if (!set) {
      set = new Set<string>();
      adj.set(e.taskId, set);
    }
    set.add(e.dependsOnId);
  }
  return adj;
}

/** 从 start 出发能否到达 target（含 start === target） */
export function reachable(adj: Map<string, Set<string>>, start: string, target: string): boolean {
  if (start === target) return true;
  const seen = new Set<string>();
  const stack: string[] = [start];
  while (stack.length > 0) {
    const cur = stack.pop() as string;
    if (cur === target) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    const next = adj.get(cur);
    if (!next) continue;
    for (const n of next) {
      if (!seen.has(n)) stack.push(n);
    }
  }
  return false;
}

/**
 * 判断新增一条依赖是否会成环。
 * 返回导致成环的路径（用于给用户可读提示），不成环返回 null。
 */
export function findCycleIfAdded(
  edges: readonly DependencyEdge[],
  taskId: string,
  dependsOnId: string,
): string[] | null {
  if (taskId === dependsOnId) return [taskId, dependsOnId];
  const adj = buildAdjacency(edges);
  // 已有边重复添加不算环
  if (adj.get(taskId)?.has(dependsOnId)) return null;

  // 找到 dependsOnId → ... → taskId 的路径；存在即表示加了这条边会闭合成环
  const path = findPath(adj, dependsOnId, taskId);
  if (!path) return null;
  return [taskId, ...path];
}

/** BFS 求最短路，找不到返回 null */
export function findPath(
  adj: Map<string, Set<string>>,
  from: string,
  to: string,
): string[] | null {
  if (from === to) return [from];
  const prev = new Map<string, string>();
  const queue: string[] = [from];
  const seen = new Set<string>([from]);
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    const next = adj.get(cur);
    if (!next) continue;
    for (const n of next) {
      if (seen.has(n)) continue;
      seen.add(n);
      prev.set(n, cur);
      if (n === to) {
        const path: string[] = [to];
        let p = cur;
        while (p !== from) {
          path.push(p);
          const pp = prev.get(p);
          if (pp === undefined) break;
          p = pp;
        }
        path.push(from);
        return path.reverse();
      }
      queue.push(n);
    }
  }
  return null;
}

/** 全图环检测（自测用）：返回所有被检测到的环 */
export function findAllCycles(edges: readonly DependencyEdge[]): string[][] {
  const adj = buildAdjacency(edges);
  const nodes = new Set<string>();
  for (const e of edges) {
    nodes.add(e.taskId);
    nodes.add(e.dependsOnId);
  }
  const cycles: string[][] = [];
  const seenCycleKey = new Set<string>();
  for (const n of nodes) {
    const next = adj.get(n);
    if (!next) continue;
    for (const m of next) {
      const path = findPath(adj, m, n);
      if (path) {
        const cycle = [n, ...path];
        const key = [...cycle].sort().join('|');
        if (!seenCycleKey.has(key)) {
          seenCycleKey.add(key);
          cycles.push(cycle);
        }
      }
    }
  }
  return cycles;
}
