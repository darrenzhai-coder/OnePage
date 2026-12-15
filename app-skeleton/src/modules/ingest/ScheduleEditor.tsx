import { useEffect, useState } from 'react';

import type { DetectedSchedule } from './course-extract';
import { DEFAULT_SCHEDULE } from '../semester/sections';
import type { PeriodConfig, ScheduleConfig } from '../semester/sections';
import {
  PERIOD_LABELS,
  periodsFromSchedule,
  periodsToSchedule,
  periodsToSectionTimes,
  validatePeriods,
} from '../semester/period-schedule';
import styles from './schedule-editor.module.css';

export interface ScheduleEditorProps {
  /** 当前生效的作息；null = 还在读取 */
  schedule: ScheduleConfig | null;
  /** 截图识别到、但因手动设置优先而没有自动覆盖的作息 */
  pendingDetected?: DetectedSchedule | null;
  onSave: (config: ScheduleConfig) => Promise<void> | void;
  onUseDetected?: () => void;
  busy?: boolean;
}

export default function ScheduleEditor({
  schedule,
  pendingDetected,
  onSave,
  onUseDetected,
  busy = false,
}: ScheduleEditorProps) {
  const base = schedule ?? DEFAULT_SCHEDULE;
  const [open, setOpen] = useState(false);
  const [periods, setPeriods] = useState<PeriodConfig[]>(() => periodsFromSchedule(base));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // 外部保存/截图回填后同步显示
  useEffect(() => {
    setPeriods(periodsFromSchedule(schedule ?? DEFAULT_SCHEDULE));
    setError(null);
  }, [schedule]);

  const preview = periodsToSectionTimes(periods);
  const summary = periods
    .map((period) =>
      period.sectionCount > 0
        ? `${PERIOD_LABELS[period.key]} ${period.sectionCount} 节 ${period.startTime} 起`
        : `${PERIOD_LABELS[period.key]}关闭`,
    )
    .join(' · ');

  const updatePeriod = (index: number, patch: Partial<PeriodConfig>) => {
    setPeriods((prev) =>
      prev.map((period, i) => {
        if (i !== index) return period;
        const next = { ...period, ...patch };
        if (patch.sectionCount !== undefined) {
          next.sectionCount = Math.max(0, Math.min(8, Math.round(patch.sectionCount)));
          next.extraBreaks = next.extraBreaks
            .filter((item) => item.afterSection < Math.max(1, next.sectionCount))
            .map((item) => ({ ...item, afterSection: Math.max(1, item.afterSection) }));
        }
        return next;
      }),
    );
  };

  const updateExtra = (
    periodIndex: number,
    breakIndex: number,
    patch: { afterSection?: number; minutes?: number },
  ) => {
    setPeriods((prev) =>
      prev.map((period, i) => {
        if (i !== periodIndex) return period;
        const maxAfter = Math.max(1, period.sectionCount - 1);
        return {
          ...period,
          extraBreaks: period.extraBreaks.map((item, j) =>
            j === breakIndex
              ? {
                  afterSection: Math.max(
                    1,
                    Math.min(maxAfter, Math.round(patch.afterSection ?? item.afterSection)),
                  ),
                  minutes: Math.max(1, Math.min(120, Math.round(patch.minutes ?? item.minutes))),
                }
              : item,
          ),
        };
      }),
    );
  };

  const addExtra = (periodIndex: number) => {
    setPeriods((prev) =>
      prev.map((period, i) =>
        i === periodIndex && period.sectionCount > 1
          ? {
              ...period,
              extraBreaks: [
                ...period.extraBreaks,
                { afterSection: 1, minutes: 20 },
              ],
            }
          : period,
      ),
    );
  };

  const removeExtra = (periodIndex: number, breakIndex: number) => {
    setPeriods((prev) =>
      prev.map((period, i) =>
        i === periodIndex
          ? { ...period, extraBreaks: period.extraBreaks.filter((_, j) => j !== breakIndex) }
          : period,
      ),
    );
  };

  const handleSave = async () => {
    const issue = validatePeriods(periods);
    if (issue) {
      setError(issue);
      return;
    }
    const config = periodsToSchedule(base, periods);
    if (!config) {
      setError('至少保留一个时段的课');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(config);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.card}>
      <button
        type="button"
        className={styles.head}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <strong>上课时间（手动设置）</strong>
        <span className={styles.summary}>{summary}</span>
        <span className={styles.toggle}>{open ? '收起' : '展开'}</span>
      </button>

      {open && (
        <div className={styles.body}>
          {pendingDetected && onUseDetected && (
            <div className={styles.pending}>
              <span>
                识别到作息：{pendingDetected.evidence}
                {pendingDetected.sectionTimes?.length
                  ? `，共 ${pendingDetected.sectionTimes.length} 节`
                  : ''}
                。当前已保留你的手动设置，未自动覆盖。
              </span>
              <button type="button" className={styles.useDetected} onClick={onUseDetected}>
                使用识别结果
              </button>
            </div>
          )}

          {periods.map((period, periodIndex) => (
            <div className={styles.period} key={period.key}>
              <div className={styles.periodHead}>
                <strong>{PERIOD_LABELS[period.key]}</strong>
                <label className={styles.inline}>
                  节数
                  <input
                    type="number"
                    min={0}
                    max={8}
                    value={period.sectionCount}
                    onChange={(event) =>
                      updatePeriod(periodIndex, { sectionCount: Number(event.target.value) })
                    }
                  />
                </label>
                {period.sectionCount === 0 && <span className={styles.off}>已关闭</span>}
              </div>

              <div className={styles.fields}>
                <label>
                  <span>开始时间</span>
                  <input
                    type="time"
                    value={period.startTime}
                    onChange={(event) =>
                      updatePeriod(periodIndex, { startTime: event.target.value })
                    }
                  />
                </label>
                <label>
                  <span>每节时长（分钟）</span>
                  <input
                    type="number"
                    min={20}
                    max={120}
                    value={period.lessonMinutes}
                    onChange={(event) =>
                      updatePeriod(periodIndex, { lessonMinutes: Number(event.target.value) })
                    }
                  />
                </label>
                <label>
                  <span>常规课间（分钟）</span>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={period.breakMinutes}
                    onChange={(event) =>
                      updatePeriod(periodIndex, { breakMinutes: Number(event.target.value) })
                    }
                  />
                </label>
              </div>

              {period.sectionCount > 1 && (
                <div className={styles.breaks}>
                  <span className={styles.breaksLabel}>大课间（第 N 节后休息，替代常规课间）</span>
                  {period.extraBreaks.map((item, breakIndex) => (
                    <div className={styles.breakRow} key={breakIndex}>
                      <span>第</span>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, period.sectionCount - 1)}
                        value={item.afterSection}
                        onChange={(event) =>
                          updateExtra(periodIndex, breakIndex, {
                            afterSection: Number(event.target.value),
                          })
                        }
                      />
                      <span>节后休息</span>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={item.minutes}
                        onChange={(event) =>
                          updateExtra(periodIndex, breakIndex, {
                            minutes: Number(event.target.value),
                          })
                        }
                      />
                      <span>分钟</span>
                      <button
                        type="button"
                        className={styles.remove}
                        onClick={() => removeExtra(periodIndex, breakIndex)}
                      >
                        删除
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className={styles.addBreak}
                    onClick={() => addExtra(periodIndex)}
                  >
                    + 添加大课间
                  </button>
                </div>
              )}
            </div>
          ))}

          <div className={styles.preview}>
            <span className={styles.previewLabel}>逐节预览</span>
            {preview.length === 0 && <span className={styles.off}>没有启用的时段</span>}
            {preview.map((slot) => (
              <span className={styles.chip} key={slot.section}>
                {slot.section}·{slot.start}-{slot.end}
              </span>
            ))}
          </div>

          {error && <div className={styles.error}>{error}</div>}

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.primary}
              disabled={saving || busy || !schedule}
              onClick={() => void handleSave()}
            >
              {saving ? '保存中…' : '保存上课时间'}
            </button>
            <span className={styles.hint}>
              保存后周课表左侧时间立即更新；已生成的时间块任务不变。
            </span>
          </div>
        </div>
      )}
    </section>
  );
}