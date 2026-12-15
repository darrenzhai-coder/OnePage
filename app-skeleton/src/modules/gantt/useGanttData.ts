// 甘特数据装载（A2 / hhy）：把 DB 数据整理成渲染所需的结构
//
// 性能约定（F1.5）：先按可视范围取数（listByRange），再算布局；
// 任何一次滚动/缩放都不应触发全表查询。
//
// v0.3 变化：
//   - 负载视图（F1.6）：showTimeBlocks 控制时间块是「任务条」还是「底色带」；
//   - 泳道顺序（F1.4）：从 settings 读取 gantt.laneOrder，改序后写回；
//   - 筛选补齐「逾期」伪状态与标签；
//   - 冲突集合上移到这里，底色带与任务条共用同一份判断。

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Task, TaskType, Semester } from '../../../../contracts/types.ts';
import { getRepos, getExecutor, isMockMode } from '../../lib/db/index.ts';
import { ensureDemoData } from '../../lib/db/seed.ts';
import { todayISO } from '../../lib/db/dates.ts';
import { createScale } from './scale.ts';
import type { GanttScale, ViewMode } from './scale.ts';
import { buildLanes, conflictTaskIds, layoutBands, layoutBars, stackLaneBars, totalHeight } from './layout.ts';
import type { Band, Bar, Lane } from './layout.ts';
import { applyFilters, EMPTY_FILTERS } from './filters.ts';
import type { GanttFilters } from './filters.ts';
import { completeLaneOrder, LANE_ORDER_KEY, parseLaneOrder, serializeLaneOrder } from './lane-order.ts';
import { AXIS_HEIGHT } from './render.ts';

export type { GanttFilters };
export { applyFilters, EMPTY_FILTERS };

export interface GanttData {
  loading: boolean;
  error: string | null;
  notice: string | null;
  tasks: Task[];
  types: TaskType[];
  lanes: Lane[];
  bars: Bar[];
  /** 时间块底色带（F1.6） */
  bands: Band[];
  /** 有冲突的时间块 id（F3） */
  conflictIds: Set<string>;
  scale: GanttScale;
  height: number;
  semester: Semester | null;
  /** 依赖边（前置 -> 后置），用于绘制甘特箭头 */
  edges: Array<{ taskId: string; dependsOnId: string }>;
  refresh: () => Promise<void>;
  filters: GanttFilters;
  setFilters: (f: Partial<GanttFilters>) => void;
  /** 当前泳道顺序（task_types.id） */
  laneOrder: string[];
  /** 保存新的泳道顺序（写 settings 并立即生效） */
  setLaneOrder: (next: readonly string[]) => Promise<void>;
}

export interface GanttDataOptions {
  mode: ViewMode;
  anchor: string;
  viewportWidth: number;
  /** 负载视图：true = 时间块也画成任务条（F1.6） */
  loadView?: boolean;
}

export function useGanttData(options: GanttDataOptions): GanttData {
  const { mode, anchor, viewportWidth, loadView = false } = options;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [types, setTypes] = useState<TaskType[]>([]);
  const [semester, setSemester] = useState<Semester | null>(null);
  const [edges, setEdges] = useState<Array<{ taskId: string; dependsOnId: string }>>([]);
  const [filters, setFiltersState] = useState<GanttFilters>(EMPTY_FILTERS);
  const [laneOrder, setLaneOrderState] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const firstLoad = useRef(true);

  const scale = useMemo(
    () =>
      createScale(mode, anchor, {
        semesterStart: semester?.startDate,
        semesterEnd: semester?.endDate,
        viewportWidth,
      }),
    [mode, anchor, semester?.startDate, semester?.endDate, viewportWidth],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const repos = await getRepos();

      // mock 模式：库里没数据时灌演示数据，便于脱机演示
      if (firstLoad.current && isMockMode()) {
        const seeded = await ensureDemoData(repos, await getExecutor());
        if (seeded.seeded) setNotice(`已写入 ${seeded.count} 条演示任务（VITE_USE_MOCK=1）`);
      }
      firstLoad.current = false;

      const [typeList, sem, rangeTasks, depEdges, savedOrder] = await Promise.all([
        repos.taskTypes.list(),
        repos.semesters.getActive(),
        repos.tasks.listByRange(scale.start, scale.end),
        repos.tasks.allDependencyEdges(),
        repos.settings.get(LANE_ORDER_KEY),
      ]);

      setTypes(typeList);
      setSemester(sem);
      setTasks(rangeTasks);
      setEdges(depEdges);
      // 补齐新类型 / 丢弃已删除类型，保证顺序表与当前类型集合一致
      setLaneOrderState(completeLaneOrder(typeList, parseLaneOrder(savedOrder)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [scale.start, scale.end]);

  useEffect(() => {
    void load();
  }, [load]);

  const setFilters = useCallback((f: Partial<GanttFilters>) => {
    setFiltersState((prev) => ({ ...prev, ...f }));
  }, []);

  const setLaneOrder = useCallback(async (next: readonly string[]): Promise<void> => {
    const completed = completeLaneOrder(types, next);
    setLaneOrderState(completed); // 先本地生效，避免等 IO 造成的抖动
    try {
      const repos = await getRepos();
      await repos.settings.set(LANE_ORDER_KEY, serializeLaneOrder(completed));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [types]);

  const today = todayISO();
  const filtered = useMemo(() => applyFilters(tasks, filters, today), [tasks, filters, today]);
  const lanesBase = useMemo(() => buildLanes(types, filtered, laneOrder), [types, filtered, laneOrder]);
  const conflictIds = useMemo(() => conflictTaskIds(filtered), [filtered]);
  const barsBase = useMemo(
    () => layoutBars(filtered, lanesBase, scale, { today, showTimeBlocks: loadView, conflictIds }),
    [filtered, lanesBase, scale, today, loadView, conflictIds],
  );
  // 泳道内重叠任务条纵向分行：行数决定泳道高度，保证文字不互相压盖
  const stacked = useMemo(() => stackLaneBars(lanesBase, barsBase), [lanesBase, barsBase]);
  const lanes = stacked.lanes;
  const bars = stacked.bars;
  const bands = useMemo(
    () => layoutBands(filtered, lanes, scale, { conflictIds }),
    [filtered, lanes, scale, conflictIds],
  );
  const height = useMemo(() => Math.max(totalHeight(lanes), 120), [lanes]);

  return {
    loading,
    error,
    notice,
    tasks: filtered,
    types,
    lanes,
    bars,
    bands,
    conflictIds,
    scale,
    height: height + 0,
    semester,
    edges,
    refresh: load,
    filters,
    setFilters,
    laneOrder,
    setLaneOrder,
  };
}

export { AXIS_HEIGHT };
