// B2 · 确认面板
//
// 规格 F17.4 要求的字段一个不少：标题、开始时间（默认导入日）、截止、任务形态
// （默认截止型）、类型、课程、计划时长、置信度（低置信度高亮），可批量勾选、修改、取消。
//
// 一条硬规则：面板本身**不写库**。写库只发生在「确认入库」按钮里，
// 关闭/取消一律零写入（验收红线）。

import { useEffect, useRef } from 'react';

import { forwardVerticalWheel } from '@/lib/ui/wheel';
import type { IngestCandidate } from './rules';
import type { CandidateStats } from './dedupe';
import { LOW_CONFIDENCE } from './rules';
import { statsText } from './pipeline';
import styles from './ingest.module.css';

/** 任务形态的解释：说清「是什么 + 什么时候用」，作为下拉的悬浮提示 */
const FORM_HINT: Record<IngestCandidate['form'], string> = {
  deadline: '截止型：有明确截止日期，到期前完成即可（作业、报名、提交材料）',
  'time-block': '时间块型：固定在某个时间段做，会占用日程（上课、例会、实验）',
  'long-term': '长期型：跨多周持续推进，没有单一截止（考研复习、毕设、长期项目）',
};

export interface ConfirmPanelProps {
  candidates: IngestCandidate[];
  stats: CandidateStats;
  busy?: boolean;
  onToggle: (id: string, selected: boolean) => void;
  onToggleAll: (selected: boolean) => void;
  onChange: (id: string, patch: Partial<IngestCandidate>) => void;
  onRemove: (id: string) => void;
  onCommit: () => void;
  onCancel: () => void;
}

/** 按形态校验必填：截止型要截止；时间块型要有截止和时长（规格 F2.1）。 */
export function candidateIssue(c: IngestCandidate): string | null {
  if (c.title.trim() === '') return '缺标题';
  if (c.form === 'deadline' && !c.dueDate) return '截止型必填截止日期';
  if (c.form === 'time-block') {
    if (!c.dueDate) return '时间块型必填日期';
    if (!c.planMinutes || c.planMinutes <= 0) return '时间块型必填时长';
  }
  return null;
}

export default function ConfirmPanel({
  candidates,
  stats,
  busy = false,
  onToggle,
  onToggleAll,
  onChange,
  onRemove,
  onCommit,
  onCancel,
}: ConfirmPanelProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // 表格是横向滚动容器：鼠标停在这里时纵向滚轮要能滚整页
  useEffect(() => forwardVerticalWheel(wrapRef.current), []);
  const selected = candidates.filter((c) => c.selected);
  const invalid = selected.filter((c) => candidateIssue(c) !== null);
  const allSelected = candidates.length > 0 && candidates.every((c) => c.selected);
  const canCommit = selected.length > 0 && invalid.length === 0 && !busy;

  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <h3>确认导入（{candidates.length} 条）</h3>
        <span className={styles.hint}>{statsText(stats)}</span>
      </div>

      <div className={styles.tableWrap} ref={wrapRef}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="全选"
                  checked={allSelected}
                  onChange={(e) => onToggleAll(e.target.checked)}
                />
              </th>
              <th>标题</th>
              <th>开始</th>
              <th>截止</th>
              <th>时间</th>
              <th>形态</th>
              <th>课程</th>
              <th>计划(分)</th>
              <th>置信度</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {candidates.map((c) => {
              const issue = candidateIssue(c);
              const rowClass = [
                c.confidence < LOW_CONFIDENCE ? styles.lowConfidence : '',
                c.duplicateOf ? styles.duplicate : '',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <tr key={c.id} className={rowClass}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`选择 ${c.title}`}
                      checked={c.selected}
                      onChange={(e) => onToggle(c.id, e.target.checked)}
                    />
                  </td>
                  <td>
                    <input
                      className={styles.cellInput}
                      value={c.title}
                      aria-label="标题"
                      onChange={(e) => onChange(c.id, { title: e.target.value })}
                    />
                    <span className={styles.rawText}>原文：{c.rawText}</span>
                    {c.duplicateOf && (
                      <span className={styles.dupNote}>疑似重复：{c.duplicateOf}</span>
                    )}
                    {issue && <span className={styles.invalid}>{issue}</span>}
                  </td>
                  <td>
                    <input
                      type="date"
                      className={`${styles.cellInput} ${styles.cellNarrow}`}
                      value={c.startDate}
                      aria-label="开始日期"
                      onChange={(e) => onChange(c.id, { startDate: e.target.value })}
                    />
                  </td>
                  <td>
                    <input
                      type="date"
                      className={`${styles.cellInput} ${styles.cellNarrow}`}
                      value={c.dueDate ?? ''}
                      aria-label="截止日期"
                      onChange={(e) => onChange(c.id, { dueDate: e.target.value || undefined })}
                    />
                  </td>
                  <td>
                    <input
                      type="time"
                      className={`${styles.cellInput} ${styles.cellTiny}`}
                      value={c.dueTime ?? ''}
                      aria-label="截止时间"
                      onChange={(e) => onChange(c.id, { dueTime: e.target.value || undefined })}
                    />
                  </td>
                  <td>
                    <select
                      className={`${styles.cellInput} ${styles.cellNarrow}`}
                      value={c.form}
                      aria-label="任务形态"
                      title={FORM_HINT[c.form]}
                      onChange={(e) =>
                        onChange(c.id, { form: e.target.value as IngestCandidate['form'] })
                      }
                    >
                      <option value="deadline">截止型</option>
                      <option value="time-block">时间块型</option>
                      <option value="long-term">长期型</option>
                    </select>
                  </td>
                  <td>
                    <input
                      className={`${styles.cellInput} ${styles.cellNarrow}`}
                      value={c.courseName ?? ''}
                      placeholder="未识别"
                      aria-label="课程"
                      onChange={(e) => onChange(c.id, { courseName: e.target.value || undefined })}
                    />
                  </td>
                  <td>
                    <input
                      type="number"
                      min={0}
                      className={`${styles.cellInput} ${styles.cellTiny}`}
                      value={c.planMinutes ?? ''}
                      aria-label="计划时长"
                      onChange={(e) =>
                        onChange(c.id, {
                          planMinutes: e.target.value === '' ? undefined : Number(e.target.value),
                        })
                      }
                    />
                  </td>
                  <td>
                    <span
                      className={
                        c.confidence < LOW_CONFIDENCE
                          ? `${styles.badge} ${styles.badgeLow}`
                          : styles.badge
                      }
                    >
                      {Math.round(c.confidence * 100)}%
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => onRemove(c.id)}
                      aria-label="移除这条"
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
            ? `有 ${invalid.length} 条没填完，补齐后才能入库`
            : `已勾选 ${selected.length} 条，入库后可在甘特看到`}
        </span>
        <div className={styles.row}>
          <button type="button" className={styles.secondaryBtn} onClick={onCancel} disabled={busy}>
            取消（不写库）
          </button>
          <button type="button" className={styles.primaryBtn} onClick={onCommit} disabled={!canCommit}>
            {busy ? '写入中…' : `确认入库 ${selected.length} 条`}
          </button>
        </div>
      </div>
    </section>
  );
}
