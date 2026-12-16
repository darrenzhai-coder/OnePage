// 统计页的可复用展示块（卡片 / 逾期表 / 数据质量 / 本地计数 / 空状态）。
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';

import { forwardVerticalWheel } from '../lib/vertical-wheel';
import styles from '../stats.module.css';
import { formatDate, formatMinutes, formatPercent, INSUFFICIENT_TEXT } from '../lib/format';
import type { CounterSummary } from '../lib/counters';
import type { DataQuality, OverdueItem } from '../lib/metrics';

/** 把 "12.5 %" 这类展示文本拆成数值 + 小数位 + 后缀 */
function splitMetric(text: string): { target: number; decimals: number; suffix: string } | null {
  const match = /^(\d+(?:\.\d+)?)(.*)$/.exec(text);
  if (!match) return null;
  return {
    target: Number(match[1]),
    decimals: match[1].includes('.') ? match[1].split('.')[1].length : 0,
    suffix: match[2] ?? '',
  };
}

/** 数字滚动（动效库「Count Up」）：每次挂载只滚一次，1500ms ease-out cubic */
function CountUp({ text }: { text: string }) {
  const [display, setDisplay] = useState<string>(() => {
    const parsed = splitMetric(text);
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 首帧就从 0 起滚，避免先闪一下终值
    if (!parsed || reduced || parsed.target === 0) return text;
    return (0).toFixed(parsed.decimals) + parsed.suffix;
  });
  const playedRef = useRef(false);

  useEffect(() => {
    // 已滚过：数据刷新时直接同步新值，不重播动画
    if (playedRef.current) {
      setDisplay(text);
      return;
    }
    const parsed = splitMetric(text);
    const reduced =
      typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!parsed || reduced || parsed.target === 0) {
      playedRef.current = true;
      setDisplay(text);
      return;
    }

    const { target, decimals, suffix } = parsed;
    const started = performance.now();
    const duration = 1500;
    let raf = 0;
    const tick = (now: number): void => {
      const progress = Math.min((now - started) / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay((eased * target).toFixed(decimals) + suffix);
      if (progress < 1) raf = requestAnimationFrame(tick);
      else playedRef.current = true;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text]);

  return <>{display}</>;
}

export type MetricTone = 'default' | 'danger' | 'success' | 'muted';

export interface MetricCardProps {
  label: string;
  value: string;
  caption?: string;
  hint?: string;
  tone?: MetricTone;
  insufficient?: boolean;
  insufficientHint?: string;
}

const toneClass: Record<MetricTone, string> = {
  default: styles.metricValue,
  danger: `${styles.metricValue} ${styles.metricValueDanger}`,
  success: `${styles.metricValue} ${styles.metricValueSuccess}`,
  muted: `${styles.metricValue} ${styles.metricValueMuted}`,
};

export function MetricCard({
  label,
  value,
  caption,
  hint,
  tone = 'default',
  insufficient = false,
  insufficientHint,
}: MetricCardProps) {
  return (
    <section className={styles.card} aria-label={label}>
      <header className={styles.cardHeader}>
        <h3 className={styles.cardTitle}>{label}</h3>
        {hint ? <span className={styles.cardHint}>{hint}</span> : null}
      </header>
      {insufficient ? (
        <>
          <div className={toneClass.muted}>{INSUFFICIENT_TEXT}</div>
          <p className={styles.metricCaption}>{insufficientHint ?? '先录入任务，达到门槛后自动显示'}</p>
        </>
      ) : (
        <>
          <div className={toneClass[tone]}>
            <CountUp text={value} />
          </div>
          {caption ? <p className={styles.metricCaption}>{caption}</p> : null}
        </>
      )}
    </section>
  );
}

// 精修 D3：沿用全局 ui-empty 视觉规范（仅用 CSS 类、不 import 组件，
// 守住 stats 模块边界契约 tests/hygiene/stats-boundaries.test.ts）；
// 面板内空态用紧凑 padding（28px），区别于整页空态的 56px。
export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="ui-empty" role="status" style={{ padding: '28px 16px' }}>
      <div className="ui-empty-title">{title}</div>
      {hint ? <div className="ui-empty-desc">{hint}</div> : null}
    </div>
  );
}

export interface BannerProps {
  tone?: 'info' | 'error';
  children: ReactNode;
}

export function Banner({ tone = 'info', children }: BannerProps) {
  return (
    <div
      className={`${styles.banner} ${tone === 'error' ? styles.bannerError : ''}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      {children}
    </div>
  );
}

export interface OverdueTableProps {
  items: readonly OverdueItem[];
  total: number;
  today: string;
}

export function OverdueTable({ items, total, today }: OverdueTableProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // 横向表格：鼠标停在这里时纵向滚轮要能滚整页
  useEffect(() => forwardVerticalWheel(wrapRef.current), []);
  if (total === 0) {
    return <EmptyState title="没有逾期任务" hint="当前没有截止日期已过且未完成的任务。" />;
  }
  return (
    <div className={styles.tableWrapper} ref={wrapRef}>
      <table className={styles.table}>
        <caption className={styles.srOnly}>
          逾期任务列表（截至 {today}，共 {total} 条，展示前 {items.length} 条）
        </caption>
        <thead>
          <tr>
            <th scope="col">任务</th>
            <th scope="col">类型</th>
            <th scope="col">截止</th>
            <th scope="col">逾期</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td className={styles.tableTitleCell} title={item.title}>
                {item.title}
              </td>
              <td>{item.typeName}</td>
              <td>{formatDate(item.dueDate)}</td>
              <td className={styles.overdueDays}>{item.daysOverdue} 天</td>
            </tr>
          ))}
        </tbody>
      </table>
      {total > items.length ? (
        <p className={styles.footnote}>仅展示逾期最久的 {items.length} 条，共 {total} 条。</p>
      ) : null}
    </div>
  );
}

export interface QualityHintsProps {
  quality: DataQuality;
}

export function QualityHints({ quality }: QualityHintsProps) {
  if (quality.totalTasks === 0) {
    return <EmptyState title={INSUFFICIENT_TEXT} hint="没有任何任务，无法评估数据质量。" />;
  }

  // 数据质量统一用 warning 色弱化展示（不再用 danger 红条抢眼），超阈值的语义仍在数值里体现
  const items: readonly {
    key: string;
    name: string;
    metric: { count: number; total: number; ratio: number | null };
    note: string;
  }[] = [
    {
      key: 'minutes',
      name: '未填计划时长',
      metric: quality.missingMinutes,
      note: '未填时长按同类型中位数做「估算」展示，不计入占比',
    },
    {
      key: 'direction',
      name: '未标注方向',
      metric: quality.missingDirection,
      note: '方向覆盖率影响 v1.1 方向配比，可暂不标注',
    },
    {
      key: 'type',
      name: '任务类型缺失',
      metric: quality.unknownType,
      note: '类型被删除或数据异常时出现，需修复任务类型',
    },
  ];

  return (
    <ul className={styles.qualityList}>
      {items.map((item) => (
        <li className={styles.qualityItem} key={item.key}>
          <div className={styles.qualityHeader}>
            <span className={styles.qualityName}>{item.name}</span>
            <span className={styles.qualityValue}>
              {formatPercent(item.metric.ratio)}（{item.metric.count} / {item.metric.total}）
            </span>
          </div>
          <div
            className={styles.qualityTrack}
            role="meter"
            aria-label={item.name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((item.metric.ratio ?? 0) * 100)}
          >
            <div
              className={styles.qualityFill}
              style={{ width: `${Math.round((item.metric.ratio ?? 0) * 100)}%` }}
            />
          </div>
          <span className={styles.cardHint}>{item.note}</span>
        </li>
      ))}
    </ul>
  );
}

export interface CounterPanelProps {
  summary: CounterSummary;
  rangeDays: number;
}

export function CounterPanel({ summary, rangeDays }: CounterPanelProps) {
  if (!summary.hasData) {
    return (
      <EmptyState
        title={INSUFFICIENT_TEXT}
        hint={`最近 ${rangeDays} 天没有本地计数记录。计数器随 v1.0 采集启用后自动显示（默认不外发）。`}
      />
    );
  }

  return (
    <div className={styles.counterGrid}>
      <div className={styles.counterItem}>
        <span className={styles.counterValue}>{summary.taskCreated}</span>
        <span className={styles.counterLabel}>任务创建次数</span>
      </div>
      <div className={styles.counterItem}>
        <span className={styles.counterValue}>{summary.taskCompleted}</span>
        <span className={styles.counterLabel}>任务完成次数</span>
      </div>
      <div className={styles.counterItem}>
        <span className={styles.counterValue}>{summary.launchDays}</span>
        <span className={styles.counterLabel}>活跃日（启动 ≥1 次）</span>
      </div>
      <div className={styles.counterItem}>
        <span className={styles.counterValue}>{summary.featureOpens.reduce((sum, item) => sum + item.count, 0)}</span>
        <span className={styles.counterLabel}>功能打开次数</span>
      </div>
      <div className={styles.counterItem} style={{ gridColumn: '1 / -1' }}>
        <span className={styles.counterLabel}>
          打开最多的功能：
          {summary.featureOpens.length === 0
            ? INSUFFICIENT_TEXT
            : summary.featureOpens.map((item) => `${item.label} ${item.count} 次`).join(' · ')}
        </span>
      </div>
    </div>
  );
}

export interface DurationCaptionProps {
  measuredMinutes: number;
  estimatedMinutes: number;
  estimatedTaskCount: number;
  missingTaskCount: number;
}

/** 时长口径：默认一行简短结论；完整口径（估算 / 不计入占比）收进 ⓘ 悬浮说明。 */
export function DurationCaption({
  measuredMinutes,
  estimatedMinutes,
  estimatedTaskCount,
  missingTaskCount,
}: DurationCaptionProps) {
  const summary = `已填写计划时长合计 ${formatMinutes(measuredMinutes)}（× 投入权重）`;
  const details: string[] = [];
  if (estimatedTaskCount > 0) {
    details.push(
      `另有 ${estimatedTaskCount} 个任务按同类型中位数估算 ${formatMinutes(estimatedMinutes)}，仅展示、不计入占比`,
    );
  }
  if (missingTaskCount > 0) {
    details.push(`${missingTaskCount} 个任务缺少可用中位数，未参与统计`);
  }
  const detailText = details.join('；');
  return (
    <p className={styles.footnote}>
      {summary}
      {details.length > 0 && '；含估算值'}
      {details.length > 0 && (
        // P3：完整口径按需悬浮，不常驻整段说明；aria-label 保证读屏可达
        <span
          title={detailText}
          aria-label={`统计口径说明：${detailText}`}
          style={{ cursor: 'help', marginLeft: 4, color: 'var(--app-text-muted)' }}
        >
          ⓘ
        </span>
      )}
      。
    </p>
  );
}
