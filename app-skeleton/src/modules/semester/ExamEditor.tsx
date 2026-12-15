// B3 · 考试安排录入
//
// 规格 F3：「手动录入考试时间与地点，甘特图独立泳道展示，自动生成倒计时」。
// 倒计时在这里显示，泳道由 A2 按 tags 里的「考试」识别。

import { useState } from 'react';
import type { Course } from '@contracts/types';
import { daysUntil, examIssue, sortExams } from './exams';
import type { ExamEntry } from './exams';
import { newId } from './semester-store';
import styles from './semester.module.css';

export interface ExamEditorProps {
  exams: ExamEntry[];
  courses: Course[];
  semesterId: string;
  today: string;
  generating?: boolean;
  onCreate: (exam: ExamEntry) => void;
  onRemove: (id: string) => void;
  onGenerate: () => void;
}

interface Draft {
  courseName: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
}

export default function ExamEditor({
  exams,
  courses,
  semesterId,
  today,
  generating = false,
  onCreate,
  onRemove,
  onGenerate,
}: ExamEditorProps) {
  const [draft, setDraft] = useState<Draft>({
    courseName: courses[0]?.name ?? '',
    date: '',
    startTime: '09:00',
    endTime: '11:00',
    location: '',
  });
  const [issue, setIssue] = useState<string | null>(null);

  const submit = () => {
    const exam: ExamEntry = {
      id: newId('exam'),
      semesterId,
      courseName: draft.courseName,
      date: draft.date,
      startTime: draft.startTime,
      endTime: draft.endTime,
      location: draft.location.trim() || undefined,
    };
    const problem = examIssue(exam);
    setIssue(problem);
    if (problem !== null) return;
    onCreate(exam);
    setDraft({ ...draft, date: '', location: '' });
  };

  const sorted = sortExams(exams);

  return (
    <section className={styles.card}>
      <div className={styles.cardHead}>
        <h3>考试安排</h3>
      </div>

      <div className={styles.formRow}>
        <label className={styles.field}>
          <span>课程</span>
          <select
            value={draft.courseName}
            onChange={(e) => setDraft({ ...draft, courseName: e.target.value })}
          >
            {courses.length === 0 && <option value="">（先建课程）</option>}
            {courses.map((c) => (
              <option key={c.id} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          <span>考试日期</span>
          <input
            type="date"
            value={draft.date}
            onChange={(e) => setDraft({ ...draft, date: e.target.value })}
          />
        </label>
        <label className={styles.field}>
          <span>开始</span>
          <input
            type="time"
            value={draft.startTime}
            onChange={(e) => setDraft({ ...draft, startTime: e.target.value })}
          />
        </label>
        <label className={styles.field}>
          <span>结束</span>
          <input
            type="time"
            value={draft.endTime}
            onChange={(e) => setDraft({ ...draft, endTime: e.target.value })}
          />
        </label>
        <label className={styles.field}>
          <span>地点</span>
          <input
            value={draft.location}
            placeholder="教一-305"
            onChange={(e) => setDraft({ ...draft, location: e.target.value })}
          />
        </label>
        <button type="button" className={styles.primaryBtn} onClick={submit}>
          添加考试
        </button>
        <button
          type="button"
          className={styles.secondaryBtn}
          onClick={onGenerate}
          disabled={generating || sorted.length === 0}
        >
          {generating ? '生成中…' : '生成考试时间块'}
        </button>
      </div>

      {issue && <div className={styles.warn}>{issue}</div>}

      <ul className={styles.examList}>
        {sorted.length === 0 && <li className={styles.hint}>还没有考试安排</li>}
        {sorted.map((exam) => {
          const left = daysUntil(exam, today);
          return (
            <li key={exam.id}>
              <span className={styles.examDate}>{exam.date}</span>
              <span className={styles.examName}>{exam.courseName}</span>
              <span className={styles.hint}>
                {exam.startTime}–{exam.endTime}
                {exam.location ? ` · ${exam.location}` : ''}
              </span>
              <span className={left < 0 ? styles.countdownPast : styles.countdown}>
                {left < 0 ? `已过 ${-left} 天` : left === 0 ? '就是今天' : `还有 ${left} 天`}
              </span>
              <button
                type="button"
                className={styles.linkBtn}
                onClick={() => onRemove(exam.id)}
                aria-label={`删除 ${exam.courseName} 考试`}
              >
                删除
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
