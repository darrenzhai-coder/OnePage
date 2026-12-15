// B3 · 学期管理（列表 / 新建 / 切换 / 删除）
//
// 规格 F3 要求学期字段：名称、学年、序号、起止、总周数、当前周次（自动算）、状态。
// 这里只做 CRUD，周次换算仍在 week-index.ts，不混进来。

import { useState } from 'react';
import type { Semester } from '@contracts/types';
import { draftIssue, EMPTY_SEMESTER_DRAFT, makeSemester } from './semester-store';
import type { SemesterDraft } from './semester-store';
import styles from './semester.module.css';

export interface SemesterCrudProps {
  semesters: Semester[];
  activeId: string;
  currentWeekOf: (semester: Semester) => number | null;
  onCreate: (semester: Semester) => void;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
}

export default function SemesterCrud({
  semesters,
  activeId,
  currentWeekOf,
  onCreate,
  onSelect,
  onRemove,
}: SemesterCrudProps) {
  const [draft, setDraft] = useState<SemesterDraft>(EMPTY_SEMESTER_DRAFT);
  const [issue, setIssue] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  // 删除学期的两步行内确认：删除会级联清掉该学期的课程与考试，必须先亮明后果
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const submit = () => {
    const problem = draftIssue(draft);
    setIssue(problem);
    if (problem !== null) return;
    onCreate(makeSemester(draft));
    setDraft(EMPTY_SEMESTER_DRAFT);
    setIssue(null);
  };

  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <h3>学期</h3>
        <button
          type="button"
          className="ui-btn-ghost"
          aria-expanded={formOpen}
          onClick={() => setFormOpen((v) => !v)}
        >
          ＋ 新建学期
        </button>
      </div>

      <ul className={styles.semesterList}>
        {semesters.map((s) => {
          const week = currentWeekOf(s);
          return (
            <li key={s.id} className={s.id === activeId ? styles.semesterActive : undefined}>
              <label className={styles.semesterPick}>
                <input type="radio" checked={s.id === activeId} onChange={() => onSelect(s.id)} />
                <span className={styles.semesterName}>{s.name}</span>
              </label>
              <span className={styles.hint}>
                {s.startDate} → {s.endDate} · {s.totalWeeks} 周 ·{' '}
                {week === null ? '未开学/已结束' : `第 ${week} 周`}
              </span>
              {confirmingId === s.id ? (
                <>
                  <span className={styles.hint} style={{ color: 'var(--app-danger)' }}>
                    将同时删除该学期下的全部课程与考试；该学期的任务会移入回收站（可恢复）
                  </span>
                  <button
                    type="button"
                    className={styles.linkBtn}
                    style={{ color: 'var(--app-danger)' }}
                    onClick={() => {
                      setConfirmingId(null);
                      onRemove(s.id);
                    }}
                  >
                    确认删除
                  </button>
                  <button type="button" className={styles.linkBtn} onClick={() => setConfirmingId(null)}>
                    取消
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className={styles.linkBtn}
                  onClick={() => setConfirmingId(s.id)}
                  aria-label={`删除学期 ${s.name}`}
                >
                  删除
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {formOpen && (
        <div className={styles.formGrid}>
          <label className={`${styles.field} ${styles.formGridWide}`}>
            <span>名称</span>
            <input
              value={draft.name}
              placeholder="2026–2027 学年 第二学期"
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>学年</span>
            <input
              value={draft.academicYear}
              placeholder="2026-2027"
              onChange={(e) => setDraft({ ...draft, academicYear: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>序号</span>
            <input
              type="number"
              min={1}
              max={3}
              value={draft.index}
              onChange={(e) => setDraft({ ...draft, index: Number(e.target.value) })}
            />
          </label>
          <label className={styles.field}>
            <span>开学日期</span>
            <input
              type="date"
              value={draft.startDate}
              onChange={(e) => setDraft({ ...draft, startDate: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>结束日期</span>
            <input
              type="date"
              value={draft.endDate}
              onChange={(e) => setDraft({ ...draft, endDate: e.target.value })}
            />
          </label>
          <label className={styles.field}>
            <span>总周数</span>
            <input
              type="number"
              min={1}
              max={30}
              value={draft.totalWeeks}
              onChange={(e) => setDraft({ ...draft, totalWeeks: Number(e.target.value) })}
            />
          </label>
          <button type="button" className="ui-btn-primary" onClick={submit}>
            新建学期
          </button>
        </div>
      )}

      {issue && <div className={styles.warn}>{issue}</div>}
    </section>
  );
}
