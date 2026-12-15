// 甘特页的任务浮层宿主（临时桥）
//
// 为什么需要它：外壳 `src/App.tsx` 一次只渲染**一个**激活模块（`ActiveComponent`），
// 所以甘特页里发 `sw:open-task` / `sw:create-task` 时，任务页并不在 DOM 里，
// 没有监听者 —— 表现为「点任务条没反应」「拖空白新建后抽屉不弹」。
//
// 本文件把任务模块的两个容器组件（详情抽屉、完整表单）挂到甘特页，让 A2-5/A2-2 的
// 「点击 → 详情」在本页闭环。**这是一处跨模块 import**（契约第 3 条原则上不允许），所以：
//   - 只引用两个「容器组件」，不碰任务模块的内部状态与 SQL；
//   - zfk 在外壳加常驻抽屉宿主（监听同一批事件）之后，删除本文件并在 GanttPage 去掉挂载即可；
//   - 主控若建好 `src/shared/`，这两处 import 改指向共享组件，调用方无需改动。

import { useCallback, useEffect, useState } from 'react';

import type { Task, TaskInput, TaskType } from '../../../../contracts/types.ts';
import { getRepos } from '../../lib/db/index.ts';
import { onCreateTask, notifyTaskChanged, onOpenTask } from '../../lib/db/events.ts';
import TaskDetailDrawer from '../task/TaskDetailDrawer.tsx';
import TaskForm from '../task/TaskForm.tsx';

export default function TaskOverlayBridge(): JSX.Element {
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [prefill, setPrefill] = useState<Partial<TaskInput> | undefined>(undefined);
  const [types, setTypes] = useState<TaskType[]>([]);

  /** 打开表单前保证至少有一个任务类型（空库首启时表单否则无法通过校验） */
  const ensureTypes = useCallback(async (): Promise<TaskType[]> => {
    try {
      const repos = await getRepos();
      const list = await repos.taskTypes.list();
      if (list.length > 0) return list;
      await repos.taskTypes.create({ name: '默认类型', color: '#4b5563' });
      return await repos.taskTypes.list();
    } catch {
      return [];
    }
  }, []);

  useEffect(
    () =>
      onOpenTask((id) => {
        setFormOpen(false); // 抽屉优先，避免两层浮层叠在一起
        setDrawerId(id);
      }),
    [],
  );

  useEffect(
    () =>
      onCreateTask((p) => {
        void ensureTypes().then(setTypes);
        setDrawerId(null);
        setPrefill(p as Partial<TaskInput> | undefined);
        setFormOpen(true);
      }),
    [ensureTypes],
  );

  const submit = useCallback(
    async (input: TaskInput): Promise<void> => {
      const repos = await getRepos();
      const created: Task = await repos.tasks.create(input);
      setFormOpen(false);
      setPrefill(undefined);
      notifyTaskChanged(created.id);
      // 新建后立刻打开详情，符合 A2-2 第 5 步「拖出新任务并打开抽屉」
      setDrawerId(created.id);
    },
    [],
  );

  return (
    <>
      {drawerId && (
        <div style={drawerHostStyle}>
          <TaskDetailDrawer
            taskId={drawerId}
            onClose={() => {
              setDrawerId(null);
              notifyTaskChanged();
            }}
          />
        </div>
      )}
      {formOpen && (
        <TaskForm
          types={types}
          prefill={prefill}
          onSubmit={submit}
          onCancel={() => {
            setFormOpen(false);
            setPrefill(undefined);
          }}
        />
      )}
    </>
  );
}

/** 抽屉浮在甘特右侧：固定宽 380（见 TaskDetailDrawer 的 drawerStyle），不挤压画布布局 */
const drawerHostStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  right: 0,
  height: '100vh',
  zIndex: 45,
  display: 'flex',
  boxShadow: '-8px 0 24px rgba(0,0,0,.12)',
};
