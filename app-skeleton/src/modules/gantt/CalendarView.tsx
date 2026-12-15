// 周历 / 月历视图（A2 / hhy，对应规格 F1.4「时间轴 / 周历 / 月历三种视图样式」）
//
// 只负责呈现：格子与任务条的排布来自 calendar.ts 的纯函数，
// 与时间轴共享同一份 tasks（同一批筛选结果），所以「切换只换呈现，不丢失数据」。
//
// 交互：
//   单击任务块 → 打开详情（与时间轴一致，走 requestOpenTask）
//   双击空白格 → 以该日期为起止新建任务（F1.3-3 的日历版入口）

import { useMemo } from 'react';
import { Lock } from 'lucide-react';

import type { Task, TaskType } from '../../../../contracts/types.ts';
import { buildCalendar, layoutCell } from './calendar.ts';
import type { CalendarCell, CalendarGrid } from './calendar.ts';

export interface CalendarViewProps {
  kind: 'week' | 'month';
  anchor: string;
  tasks: readonly Task[];
  types: readonly TaskType[];
  today: string;
  onOpenTask: (taskId: string) => void;
  onCreateTaskAt: (date: string) => void;
}

export default function CalendarView(props: CalendarViewProps): JSX.Element {
  const { kind, anchor, tasks, types, today, onOpenTask, onCreateTaskAt } = props;

  const grid = useMemo(() => buildCalendar(kind, anchor, tasks, today), [kind, anchor, tasks, today]);
  const colorOf = useMemo(() => {
    const map = new Map(types.map((t) => [t.id, t.color]));
    return (typeId: string): string => map.get(typeId) ?? '#6b7280';
  }, [types]);

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', background: 'var(--app-bg)' }}>
      <div style={{ padding: '6px 12px', fontSize: 12, color: 'var(--app-text-muted)' }}>
        {grid.start} ~ {grid.end}（{kind === 'week' ? '周历' : '月历'}）· 命中 {grid.taskCount} 条
      </div>
      <Header headers={grid.headers} />
      <div style={{ flex: 1, overflowY: 'auto', padding: '0 8px 8px' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
            gap: 4,
          }}
        >
          {grid.weeks.flat().map((cell) => (
            <Cell
              key={cell.date}
              cell={cell}
              tall={kind === 'week'}
              colorOf={colorOf}
              onOpenTask={onOpenTask}
              onCreateTaskAt={onCreateTaskAt}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function Header(props: { headers: readonly string[] }): JSX.Element {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
        gap: 4,
        padding: '0 8px 4px',
        fontSize: 11,
        color: 'var(--app-text-muted)',
      }}
    >
      {props.headers.map((h) => (
        <div key={h} style={{ padding: '2px 4px' }}>
          {h}
        </div>
      ))}
    </div>
  );
}

function Cell(props: {
  cell: CalendarCell;
  tall: boolean;
  colorOf: (typeId: string) => string;
  onOpenTask: (taskId: string) => void;
  onCreateTaskAt: (date: string) => void;
}): JSX.Element {
  const { cell, tall, colorOf, onOpenTask, onCreateTaskAt } = props;
  const layout = layoutCell(cell.tasks);

  return (
    <div
      onDoubleClick={() => onCreateTaskAt(cell.date)}
      style={{
        minHeight: tall ? 260 : 86,
        border: `1px solid ${cell.today ? 'var(--app-danger)' : 'var(--app-border)'}`,
        borderRadius: 6,
        background: cell.inRange ? 'var(--app-surface)' : 'var(--app-surface-2)',
        opacity: cell.inRange ? 1 : 0.55,
        padding: 4,
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
        overflow: 'hidden',
      }}
      title={`${cell.date}（双击新建任务）`}
    >
      <div
        style={{
          fontSize: 11,
          color: cell.today ? 'var(--app-danger)' : 'var(--app-text-muted)',
          display: 'flex',
          justifyContent: 'space-between',
        }}
      >
        <span>{Number(cell.date.slice(8))}</span>
        {cell.today && <span>今天</span>}
      </div>

      {layout.visible.map((t) => (
        <button
          key={t.id}
          onClick={(e) => {
            e.stopPropagation();
            onOpenTask(t.id);
          }}
          title={`${t.title}${t.form === 'time-block' ? '（时间块）' : ''}`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 3,
            textAlign: 'left',
            fontSize: 11,
            lineHeight: 1.35,
            padding: '1px 4px',
            border: 'none',
            borderLeft: `3px solid ${colorOf(t.typeId)}`,
            borderRadius: 3,
            background: 'var(--app-surface-2)',
            color: 'var(--app-text)',
            cursor: 'pointer',
            overflow: 'hidden',
            whiteSpace: 'nowrap',
            textOverflow: 'ellipsis',
            textDecoration: t.status === 'done' ? 'line-through' : 'none',
            opacity: t.form === 'time-block' ? 0.92 : 1,
          }}
        >
          {t.form === 'time-block' && <Lock size={9} />}
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.title}</span>
        </button>
      ))}

      {layout.hiddenCount > 0 && (
        <div style={{ fontSize: 10, color: 'var(--app-text-muted)' }}>+{layout.hiddenCount} 条</div>
      )}
    </div>
  );
}

export type { CalendarGrid };
