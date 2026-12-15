// 手写 SVG 图表（不引入重型图表库，符合技术栈约定）：
// - DonutChart：计划时长按类型占比（环形图）；
// - HorizontalBars：占比条形（环形图旁与窄屏用）；
// - TrendChart：近 4 周完成率 / 逾期率折线。
import type { CSSProperties } from 'react';
import { useEffect, useRef, useState } from 'react';
import styles from '../stats.module.css';

const typeColorStyle = (color: string): CSSProperties =>
  ({ '--task-type-color': color }) as CSSProperties;

export interface DonutSlice {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface DonutChartProps {
  slices: readonly DonutSlice[];
  centerMain: string;
  centerSub?: string;
  ariaLabel: string;
  size?: number;
  thickness?: number;
}

export function DonutChart({
  slices,
  centerMain,
  centerSub,
  ariaLabel,
  size = 168,
  thickness = 22,
}: DonutChartProps) {
  const visible = slices.filter((slice) => Number.isFinite(slice.value) && slice.value > 0);
  const total = visible.reduce((sum, slice) => sum + slice.value, 0);
  if (total <= 0) return null;

  const radius = (size - thickness) / 2;
  const center = size / 2;
  const circumference = 2 * Math.PI * radius;
  let accumulated = 0;

  return (
    <figure className={styles.chartFigure}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={ariaLabel}
      >
        <g transform={`rotate(-90 ${center} ${center})`}>
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="var(--app-surface-2)"
            strokeWidth={thickness}
          />
          {visible.map((slice) => {
            const length = (slice.value / total) * circumference;
            const dashOffset = -accumulated;
            accumulated += length;
            return (
              <circle
                key={slice.key}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={thickness}
                strokeDasharray={`${length} ${Math.max(0, circumference - length)}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="butt"
              >
                <title>{`${slice.label}：${Math.round(slice.value)} 分钟`}</title>
              </circle>
            );
          })}
        </g>
        <text
          x={center}
          y={center - 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={16}
          fontWeight={600}
          fill="var(--app-text)"
          aria-hidden="true"
        >
          {centerMain}
        </text>
        {centerSub ? (
          <text
            x={center}
            y={center + 16}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={10}
            fill="var(--app-text-muted)"
            aria-hidden="true"
          >
            {centerSub}
          </text>
        ) : null}
      </svg>
    </figure>
  );
}

export interface BarItem {
  key: string;
  label: string;
  valueText: string;
  ratio: number;
  color: string;
}

export interface HorizontalBarsProps {
  items: readonly BarItem[];
  ariaLabel: string;
}

export function HorizontalBars({ items, ariaLabel }: HorizontalBarsProps) {
  const max = items.reduce((value, item) => Math.max(value, item.ratio), 0);
  return (
    <ul className={styles.legend} aria-label={ariaLabel}>
      {items.map((item) => (
        <li className={styles.legendItem} key={item.key} style={typeColorStyle(item.color)}>
          <span className={styles.legendDot} aria-hidden="true" />
          <span className={styles.legendName}>{item.label}</span>
          <span className={styles.legendValue}>{item.valueText}</span>
          <span className={styles.barTrack} aria-hidden="true" style={{ gridColumn: '1 / -1' }}>
            <span
              className={styles.barFill}
              style={{ width: `${max > 0 ? (item.ratio / max) * 100 : 0}%` }}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface TrendPoint {
  key: string;
  label: string;
  completionRate: number | null;
  overdueRate: number | null;
}

export interface TrendChartProps {
  points: readonly TrendPoint[];
  ariaLabel: string;
}

const TREND_WIDTH = 360;
const TREND_HEIGHT = 150;
const PAD_LEFT = 30;
const PAD_RIGHT = 10;
const PAD_TOP = 12;
const PAD_BOTTOM = 26;

function segments(series: readonly (number | null)[]): number[][] {
  const result: number[][] = [];
  let current: number[] = [];
  series.forEach((value, index) => {
    if (value === null) {
      if (current.length > 0) result.push(current);
      current = [];
      return;
    }
    current.push(index);
  });
  if (current.length > 0) result.push(current);
  return result;
}

export function TrendChart({ points, ariaLabel }: TrendChartProps) {
  // 按容器实际宽度 1:1 绘制：viewBox 与像素宽同步，文字/线条不再被横向拉伸
  const hostRef = useRef<HTMLElement>(null);
  const [chartWidth, setChartWidth] = useState(TREND_WIDTH);

  useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const next = Math.max(260, Math.round(entries[0].contentRect.width));
      setChartWidth((prev) => (Math.abs(prev - next) > 1 ? next : prev));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const width = chartWidth;
  const usable = points.filter(
    (point) => point.completionRate !== null || point.overdueRate !== null,
  );
  const x = (index: number): number => {
    const span = Math.max(1, points.length - 1);
    return PAD_LEFT + (index * (width - PAD_LEFT - PAD_RIGHT)) / span;
  };
  const y = (rate: number): number =>
    PAD_TOP + (1 - Math.max(0, Math.min(1, rate))) * (TREND_HEIGHT - PAD_TOP - PAD_BOTTOM);

  const completionValues = points.map((point) => point.completionRate);
  const overdueValues = points.map((point) => point.overdueRate);

  const toPolyline = (indices: readonly number[], values: readonly (number | null)[]): string =>
    indices
      .map((index) => {
        const value = values[index];
        if (value === null || value === undefined) return null;
        return `${x(index).toFixed(1)},${y(value).toFixed(1)}`;
      })
      .filter((pair): pair is string => pair !== null)
      .join(' ');

  return (
    <figure className={styles.chartFigure} style={{ width: '100%' }} ref={hostRef}>
      <svg
        viewBox={`0 0 ${width} ${TREND_HEIGHT}`}
        width="100%"
        height={TREND_HEIGHT}
        role="img"
        aria-label={ariaLabel}
      >
        {[0, 0.5, 1].map((tick) => (
          <g key={tick}>
            <line
              x1={PAD_LEFT}
              x2={width - PAD_RIGHT}
              y1={y(tick)}
              y2={y(tick)}
              stroke="var(--app-border)"
              strokeWidth={1}
              strokeDasharray={tick === 0 ? undefined : '3 3'}
            />
            <text
              x={PAD_LEFT - 6}
              y={y(tick)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize={9}
              fill="var(--app-text-muted)"
            >
              {`${Math.round(tick * 100)}%`}
            </text>
          </g>
        ))}

        {segments(completionValues).map((indices, index) =>
          indices.length > 1 ? (
            <polyline
              key={`completion-${index}`}
              points={toPolyline(indices, completionValues)}
              fill="none"
              stroke="var(--app-primary)"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          ) : null,
        )}

        {segments(overdueValues).map((indices, index) =>
          indices.length > 1 ? (
            <polyline
              key={`overdue-${index}`}
              points={toPolyline(indices, overdueValues)}
              fill="none"
              stroke="var(--app-danger)"
              strokeWidth={1.5}
              strokeDasharray="4 3"
              strokeLinejoin="round"
            />
          ) : null,
        )}

        {points.map((point, index) => (
          <g key={point.key}>
            {point.completionRate !== null ? (
              <circle
                cx={x(index)}
                cy={y(point.completionRate)}
                r={2.6}
                fill="var(--app-primary)"
              >
                <title>{`${point.label} 完成率 ${(point.completionRate * 100).toFixed(1)}%`}</title>
              </circle>
            ) : null}
            {point.overdueRate !== null ? (
              <circle
                cx={x(index)}
                cy={y(point.overdueRate)}
                r={2.2}
                fill="var(--app-danger)"
              >
                <title>{`${point.label} 逾期率 ${(point.overdueRate * 100).toFixed(1)}%`}</title>
              </circle>
            ) : null}
            <text
              x={x(index)}
              y={TREND_HEIGHT - 8}
              textAnchor="middle"
              fontSize={9}
              fill="var(--app-text-muted)"
            >
              {point.label}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className={styles.footnote}>
        实线 = 完成率，虚线 = 逾期率（按当前状态回算）；{usable.length < 2 ? '数据不足：至少需要 2 周数据才能连线' : '悬停数据点查看具体数值'}
      </figcaption>
    </figure>
  );
}
