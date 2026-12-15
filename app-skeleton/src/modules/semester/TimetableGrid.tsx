// B3 · 周课表格子视图（7 天 × N 节）
//
// 用 CSS Grid 的 gridRow/gridColumn 跨行摆放课程块，这样「单双周切换」只是重新过滤一次数组，
// 不需要为每条课程算绝对坐标，也不依赖任何图表库（契约禁止引重型库）。

import { useEffect, useRef } from 'react';

import type { Course } from '@contracts/types';
import { forwardVerticalWheel } from '@/lib/ui/wheel';
import { buildSectionSlots } from './sections';
import type { ScheduleConfig } from './sections';
import styles from './semester.module.css';

export type ParityFilter = 'all' | 'odd' | 'even';

export interface TimetableGridProps {
  courses: Course[];
  /** 作息表：左侧节次时间必须来自这里，不能再用默认 08:00/45/10 */
  schedule: Partial<ScheduleConfig>;
  parity: ParityFilter;
}

const WEEKDAY_LABELS = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function visibleCourses(courses: Course[], parity: ParityFilter): Course[] {
  if (parity === 'all') return courses;
  // 单周视图：全部周课 + 单周课；双周视图：全部周课 + 双周课
  return courses.filter((c) => c.oddEven === 'all' || c.oddEven === parity);
}

export default function TimetableGrid({ courses, schedule, parity }: TimetableGridProps) {
  const slots = buildSectionSlots(schedule);
  const shown = visibleCourses(courses, parity);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // 课表网格是横向滚动容器，鼠标停在这里时纵向滚轮要能滚整页
  useEffect(() => forwardVerticalWheel(wrapRef.current), []);

  // 被课程占用的格子：渲染时跳过，避免出现「块下面还压着空格子」
  const covered = new Set<string>();
  for (const course of shown) {
    const lo = Math.min(course.startSection, course.endSection);
    const hi = Math.max(course.startSection, course.endSection);
    for (let s = lo; s <= hi; s += 1) covered.add(`${course.weekday}-${s}`);
  }

  return (
    <div className={styles.gridWrap} ref={wrapRef}>
      <div
        className={styles.grid}
        style={{ gridTemplateRows: `32px repeat(${slots.length}, 46px)` }}
        role="table"
        aria-label="周课表"
      >
        <div className={`${styles.gridCorner}`}>节次</div>
        {WEEKDAY_LABELS.map((label) => (
          <div key={label} className={styles.gridHead}>
            {label}
          </div>
        ))}

        {slots.map((slot) => (
          <div key={`label-${slot.section}`} className={styles.gridSection} style={{ gridRow: slot.section + 1 }}>
            <b>{slot.section}</b>
            <span>{slot.start}</span>
          </div>
        ))}

        {slots.map((slot) =>
          WEEKDAY_LABELS.map((_, dayIdx) => {
            const weekday = dayIdx + 1;
            if (covered.has(`${weekday}-${slot.section}`)) return null;
            return (
              <div
                key={`cell-${weekday}-${slot.section}`}
                className={styles.gridCell}
                style={{ gridRow: slot.section + 1, gridColumn: weekday + 1 }}
              />
            );
          }),
        )}

        {shown.map((course) => {
          const lo = Math.min(course.startSection, course.endSection);
          const hi = Math.max(course.startSection, course.endSection);
          return (
            <div
              key={course.id}
              className={styles.courseBlock}
              style={{
                gridRow: `${lo + 1} / span ${hi - lo + 1}`,
                gridColumn: course.weekday + 1,
                borderLeftColor: course.color,
                background: `${course.color}14`,
              }}
              title={[
                course.name,
                course.teacher ? `教师：${course.teacher}` : '',
                course.location ? `地点：${course.location}` : '',
              ]
                .filter(Boolean)
                .join('\n')}
            >
              <b>{course.name}</b>
              {course.location && <span className={styles.coursePlace}>{course.location}</span>}
              <span className={styles.courseParity}>
                {course.oddEven === 'all' ? '每周' : course.oddEven === 'odd' ? '单周' : '双周'}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
