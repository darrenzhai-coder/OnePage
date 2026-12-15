// 就地命名气泡（P0 交互修复）：新建 / 重命名任务时在光标处就地输入名称。
// 约束（见「交互可用性审计与修复计划」）：
//   - 取消（Esc / 取消按钮）不产生任何落库记录；
//   - 空标题禁止提交，不静默失败；
//   - 失焦不自动取消，避免点按钮时误关；
//   - 应用内浮层，替代原生 window.prompt。

import { useEffect, useRef, useState } from 'react';

export interface TaskNameBubbleProps {
  mode: 'create' | 'rename';
  /** rename 模式下的当前标题（进入时全选，直接打字即覆盖） */
  initialTitle?: string;
  /** 视口坐标（position: fixed 的参考点，组件内做边界收敛） */
  anchor: { x: number; y: number };
  onSubmit: (title: string) => void;
  onCancel: () => void;
}

const WIDTH = 264;

export default function TaskNameBubble(props: TaskNameBubbleProps): JSX.Element {
  const { mode, initialTitle = '', anchor, onSubmit, onCancel } = props;
  const [title, setTitle] = useState(initialTitle);
  const inputRef = useRef<HTMLInputElement>(null);

  // 仅挂载时聚焦一次；rename 模式全选便于直接覆盖
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (initialTitle) el.select();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trimmed = title.trim();
  const submit = (): void => {
    if (!trimmed) return;
    onSubmit(trimmed);
  };

  // 边界收敛：气泡不超出视口
  const left = Math.max(8, Math.min(anchor.x, window.innerWidth - WIDTH - 8));
  const top = Math.max(8, Math.min(anchor.y, window.innerHeight - 96));

  return (
    <div
      style={bubbleStyle(left, top)}
      role="dialog"
      aria-label={mode === 'create' ? '新建任务' : '重命名任务'}
    >
      <input
        ref={inputRef}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder={mode === 'create' ? '输入任务名称，Enter 创建' : '任务名称'}
        aria-label="任务名称"
        style={inputStyle}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape') {
            // 阻止冒泡，避免触发外层画布的「取消选中」等 Esc 语义
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div style={rowStyle}>
        <button
          type="button"
          className="ui-btn-primary"
          disabled={!trimmed}
          onClick={submit}
          style={btnStyle}
        >
          {mode === 'create' ? '创建' : '重命名'}
        </button>
        <button type="button" className="ui-btn-ghost" onClick={onCancel} style={btnStyle}>
          取消（Esc）
        </button>
      </div>
    </div>
  );
}

const bubbleStyle = (left: number, top: number): React.CSSProperties => ({
  position: 'fixed',
  left,
  top,
  width: WIDTH,
  padding: 10,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  background: 'var(--app-surface)',
  border: '1px solid var(--app-border)',
  borderRadius: 8,
  boxShadow: '0 8px 24px rgba(0,0,0,.18)',
  // 高于画布浮层（泳道面板 30）与空态引导（20），低于详情抽屉场景也不会同屏出现
  zIndex: 46,
});

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '6px 8px',
  fontSize: 13,
  color: 'var(--app-text)',
  background: 'var(--app-bg)',
  border: '1px solid var(--app-primary)',
  borderRadius: 6,
  outline: 'none',
  boxSizing: 'border-box',
};

const rowStyle: React.CSSProperties = {
  display: 'flex',
  gap: 6,
  justifyContent: 'flex-end',
};

const btnStyle: React.CSSProperties = { padding: '4px 10px', fontSize: 12 };
