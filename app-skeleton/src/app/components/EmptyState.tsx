// 统一空态：图标 + 标题 + 描述 + 可选操作（如「新建任务」按钮）
// 各页空列表/无数据时复用，避免「纯空白无引导」与样式漂移。

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  desc?: string;
  action?: ReactNode;
}

export default function EmptyState({ icon: Icon, title, desc, action }: EmptyStateProps) {
  return (
    <div className="ui-empty" role="status">
      <span className="ui-empty-icon">
        <Icon size={28} strokeWidth={1.5} />
      </span>
      <div className="ui-empty-title">{title}</div>
      {desc && <div className="ui-empty-desc">{desc}</div>}
      {action}
    </div>
  );
}
