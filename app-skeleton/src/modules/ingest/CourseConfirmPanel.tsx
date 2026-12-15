// 课程确认面板（课表 OCR → 课程导入，B 路线）
//
// 与任务确认面板同样遵守一条硬规则：面板本身不写库，只有「导入」按钮才落库。
// 地点已从 OCR 里抽好；课程名可能被识别碎，允许逐行修改；星期/节次由用户选择。

import { useEffect, useRef } from 'react';

import { forwardVerticalWheel } from '@/lib/ui/wheel';
import type { CourseDraft } from './course-extract';
import { draftIssue } from './course-extract';
import styles from './ingest.module.css';

export interface CourseConfirmPanelProps {
  drafts: CourseDraft[];
  busy?: boolean;
  onToggle: (id: string, selected: boolean) => void;
  onChange: (id: string, patch: Partial<CourseDraft>) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onCommit: () => void;
  onCancel: () => void;
}

const WEEKDAYS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
const SECTIONS = Array.from({ length: 13 }, (_, i) => i + 1);
const CELL_INPUT: React.CSSProperties = {
  width: '100%',
  minWidth: 64,
  padding: '2px 4px',
  fontSize: 12,
  border: '1px solid var(--app-border)',
  borderRadius: 4,
  background: 'var(--app-surface)',
  color: 'var(--app-text)',
};

export default function CourseConfirmPanel({
  drafts,
  busy = false,
  onToggle,
  onChange,
  onRemove,
  onAdd,
  onCommit,
  onCancel,
}: CourseConfirmPanelProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // 表格是横向滚动容器：鼠标停在这里时纵向滚轮要能滚整页
  useEffect(() => forwardVerticalWheel(wrapRef.current), []);
  const selected = drafts.filter((d) => d.selected);
  const invalid = selected.filter((d) => draftIssue(d) !== null);
  const canCommit = selected.length > 0 && invalid.length === 0 && !busy;

  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <h3>确认导入课程（{drafts.length} 门）</h3>
        <span className={styles.hint}>
          已勾选 {selected.length} 门 · {invalid.length > 0 ? `还有 ${invalid.length} 门待补` : '可以导入'}
        </span>
      </div>

      <div ref={wrapRef} style={{ overflowX: 'auto', padding: '0 12px 8px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
          <thead>
            <tr style={{ color: 'var(--app-text-muted)', textAlign: 'left' }}>
              <th style={{ width: 26 }} />
              <th style={{ minWidth: 150 }}>课程名</th>
              <th style={{ minWidth: 80 }}>教师</th>
              <th style={{ minWidth: 120 }}>地点</th>
              <th style={{ width: 78 }}>星期</th>
              <th style={{ width: 66 }}>起节</th>
              <th style={{ width: 66 }}>止节</th>
              <th style={{ width: 66 }}>单双周</th>
              <th style={{ width: 120 }}>状态</th>
            </tr>
          </thead>
          <tbody>
            {drafts.map((draft) => {
              const issue = draft.selected ? draftIssue(draft) : null;
              return (
                <tr
                  key={draft.id}
                  style={{
                    background: issue ? 'rgba(245,158,11,0.08)' : undefined,
                    borderTop: '1px solid var(--app-border)',
                  }}
                >
                  <td style={{ padding: '4px 2px' }}>
                    <input
                      type="checkbox"
                      checked={draft.selected}
                      onChange={(e) => onToggle(draft.id, e.target.checked)}
                    />
                  </td>
                  <td style={{ padding: '4px 2px' }}>
                    <input
                      style={CELL_INPUT}
                      value={draft.name}
                      placeholder="补课程名"
                      onChange={(e) => onChange(draft.id, { name: e.target.value })}
                    />
                  </td>
                  <td style={{ padding: '4px 2px' }}>
                    <input
                      style={CELL_INPUT}
                      value={draft.teacher ?? ''}
                      placeholder="可空"
                      onChange={(e) => onChange(draft.id, { teacher: e.target.value })}
                    />
                  </td>
                  <td style={{ padding: '4px 2px' }}>
                    <input
                      style={CELL_INPUT}
                      value={draft.location ?? ''}
                      placeholder="可空"
                      onChange={(e) => onChange(draft.id, { location: e.target.value })}
                    />
                  </td>
                  <td style={{ padding: '4px 2px' }}>
                    <select
                      style={CELL_INPUT}
                      value={draft.weekday ?? ''}
                      onChange={(e) =>
                        onChange(draft.id, { weekday: e.target.value ? Number(e.target.value) : null })
                      }
                    >
                      <option value="">选星期</option>
                      {WEEKDAYS.map((label, index) => (
                        <option key={label} value={index + 1}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td style={{ padding: '4px 2px' }}>
                    <select
                      style={CELL_INPUT}
                      value={draft.startSection ?? ''}
                      onChange={(e) =>
                        onChange(draft.id, {
                          startSection: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                    >
                      <option value="">-</option>
                      {SECTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td style={{ padding: '4px 2px' }}>
                    <select
                      style={CELL_INPUT}
                      value={draft.endSection ?? ''}
                      onChange={(e) =>
                        onChange(draft.id, {
                          endSection: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                    >
                      <option value="">-</option>
                      {SECTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td style={{ padding: '4px 2px' }}>
                    <select
                      style={CELL_INPUT}
                      value={draft.oddEven}
                      onChange={(e) =>
                        onChange(draft.id, { oddEven: e.target.value as 'all' | 'odd' | 'even' })
                      }
                    >
                      <option value="all">全周</option>
                      <option value="odd">单周</option>
                      <option value="even">双周</option>
                    </select>
                  </td>
                  <td style={{ padding: '4px 2px', color: '#b45309' }}>
                    {issue ?? ''}
                    <button
                      type="button"
                      className="ui-btn-ghost"
                      style={{ marginLeft: 6, padding: '0 6px', fontSize: 12 }}
                      onClick={() => onRemove(draft.id)}
                    >
                      移除
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className={styles.footer}>
        <span className={styles.hint}>
          {invalid.length > 0
            ? `有 ${invalid.length} 门没补完（星期 / 起止节次必填）`
            : `已勾选 ${selected.length} 门，导入后会出现在学期课表里`}
        </span>
        <span style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="ui-btn-ghost" onClick={onAdd} disabled={busy}>
            + 手动新增一门
          </button>
          <button type="button" className="ui-btn-ghost" onClick={onCancel} disabled={busy}>
            取消（不写库）
          </button>
          <button type="button" className="ui-btn-primary" onClick={onCommit} disabled={!canCommit}>
            {busy ? '导入中…' : `导入 ${selected.length} 门`}
          </button>
        </span>
      </div>
    </section>
  );
}