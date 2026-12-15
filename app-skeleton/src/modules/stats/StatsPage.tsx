// 统计页（D1）：完成率、计划时长类型分布、逾期列表、周趋势、数据质量、本地计数、CSV 导出。
// 口径见 lib/metrics.ts 与 lib/duration.ts 注释，以及帮助中心「统计」条目。
import { useMemo, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  addDays,
  formatWeekLabel,
  todayISODate,
  weekWindow,
  type ISODate,
} from './lib/dates';
import { computeDataQuality, computeOverview, computeWeekCompletion, isActiveTask } from './lib/metrics';
import { computeTypeDuration } from './lib/duration';
import { summarizeCounters } from './lib/counters';
import { formatMinutes, formatPercent, formatRatioCaption } from './lib/format';
import {
  buildWeeklySummaryCsv,
  buildWeeklyTaskCsv,
  weeklyCsvFilename,
} from './lib/csv';
import { downloadTextFile } from './lib/download';
import { DonutChart, HorizontalBars, TrendChart, type TrendPoint } from './components/charts';
import {
  Banner,
  CounterPanel,
  DurationCaption,
  EmptyState,
  MetricCard,
  OverdueTable,
  QualityHints,
} from './components/panels';
import { useStatsData } from './hooks/use-stats-data';
import { MIN_MEASURED_TASKS, MIN_TREND_POINTS, TREND_WEEKS } from './lib/metrics';
import styles from './stats.module.css';

interface ExportFeedback {
  kind: 'ok' | 'error';
  message: string;
}

/** 周切换箭头按钮：在 ghost 基础上收紧 padding，与周标签紧凑排列 */
const weekNavBtnStyle: CSSProperties = { padding: '0 8px' };

export default function StatsPage() {
  const today = useMemo<ISODate>(() => todayISODate(), []);
  const [weekOffset, setWeekOffset] = useState(0);
  const anchor = useMemo(() => addDays(today, weekOffset * 7), [today, weekOffset]);
  const week = useMemo(() => weekWindow(anchor), [anchor]);
  const { status, dataset, fallbackReason, error, reload } = useStatsData(week, today);
  const [exportFeedback, setExportFeedback] = useState<ExportFeedback | null>(null);
  const [copyFallback, setCopyFallback] = useState<{ filename: string; text: string } | null>(null);

  const tasks = dataset?.tasks ?? [];
  const taskTypes = dataset?.taskTypes ?? [];

  const weekStats = useMemo(() => computeWeekCompletion(tasks, week, today), [tasks, week, today]);
  const overview = useMemo(
    () => computeOverview(tasks, { today, taskTypes, weeks: TREND_WEEKS }),
    [tasks, taskTypes, today],
  );
  const duration = useMemo(() => computeTypeDuration(tasks, taskTypes), [tasks, taskTypes]);
  const quality = useMemo(() => computeDataQuality(tasks, taskTypes), [tasks, taskTypes]);
  const counters = useMemo(
    () => summarizeCounters(dataset?.counters ?? []),
    [dataset?.counters],
  );

  const activeCount = useMemo(() => tasks.filter(isActiveTask).length, [tasks]);

  const trendPoints = useMemo<TrendPoint[]>(
    () => [
      ...overview.trend.map((item) => ({
        key: item.week.start,
        label: `${Number(item.week.start.slice(5, 7))}/${Number(item.week.start.slice(8, 10))}`,
        completionRate: item.completionRate,
        overdueRate: item.overdueRate,
      })),
      {
        // 历史窗口 + 当前窗口（若当前正在查看历史周，也把查看的周显示在图末端）
        key: week.start,
        label: `${Number(week.start.slice(5, 7))}/${Number(week.start.slice(8, 10))}`,
        completionRate: weekStats.completionRate,
        overdueRate: weekStats.overdueRate,
      },
    ].filter((point, index, list) => list.findIndex((item) => item.key === point.key) === index),
    [overview.trend, week, weekStats],
  );

  const trendPointCount = trendPoints.filter(
    (point) => point.completionRate !== null || point.overdueRate !== null,
  ).length;

  const handleExport = (kind: 'tasks' | 'summary'): void => {
    try {
      const options = { week, today, taskTypes };
      const text =
        kind === 'tasks' ? buildWeeklyTaskCsv(tasks, options) : buildWeeklySummaryCsv(tasks, options);
      const filename = weeklyCsvFilename(kind, week);
      const result = downloadTextFile(filename, text);
      if (result.ok) {
        setCopyFallback(null);
        setExportFeedback({ kind: 'ok', message: `已导出 ${filename}` });
        return;
      }
      setCopyFallback({ filename, text });
      setExportFeedback({
        kind: 'error',
        message: `下载被浏览器/WebView 拦截（${result.reason ?? '未知原因'}），已打开复制面板`,
      });
    } catch (cause) {
      setExportFeedback({
        kind: 'error',
        message: `导出失败：${cause instanceof Error ? cause.message : String(cause)}`,
      });
    }
  };

  if (status === 'loading' && !dataset) {
    return (
      <div className={styles.page}>
        <Banner>正在读取统计数据…</Banner>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className={styles.page}>
        <Banner tone="error">统计数据读取失败：{error}</Banner>
        <div className={styles.exportRow}>
          <button type="button" className="ui-btn-ghost" onClick={reload}>
            重试
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className="ui-page-head" style={{ margin: 0 }}>
          <h1 className="ui-page-title">统计</h1>
        </div>
        <div className={styles.toolbar}>
          <span
            className={`${styles.badge} ${dataset?.source === 'mock' ? styles.badgeMock : styles.badgeOk}`}
            title={dataset?.source === 'mock' ? '浏览器预览：fixtures 演示数据' : '数据保存在本机 SQLite，不会自动上传'}
          >
            {dataset?.source === 'mock' ? '演示数据' : '本机数据'}
          </span>
          <div className={styles.weekNav} role="group" aria-label="统计周切换">
            <button
              type="button"
              className="ui-btn-ghost"
              style={weekNavBtnStyle}
              onClick={() => setWeekOffset((value) => value - 1)}
              aria-label="上一周"
            >
              ‹
            </button>
            <span className={styles.weekLabel}>
              {weekOffset === 0 ? '本周 ' : ''}
              {weekOffset === 1 ? '下周 ' : ''}
              {formatWeekLabel(week)}
            </span>
            <button
              type="button"
              className="ui-btn-ghost"
              style={weekNavBtnStyle}
              onClick={() => setWeekOffset((value) => value + 1)}
              aria-label="下一周"
            >
              ›
            </button>
          </div>
          <button type="button" className="ui-btn-ghost" onClick={reload}>
            刷新
          </button>
        </div>
      </header>

      {fallbackReason ? <Banner>{fallbackReason}</Banner> : null}
      {dataset?.warnings.map((warning) => (
        <Banner key={warning}>{warning}</Banner>
      ))}

      <section className={styles.grid} aria-label="本周概览">
        <MetricCard
          label="本周完成率"
          value={formatPercent(weekStats.completionRate)}
          caption={`完成 ${formatRatioCaption(weekStats.completedCount, weekStats.dueCount)}（截止在本周）`}
          insufficient={weekStats.completionRate === null}
          insufficientHint="本周没有截止任务，完成率无法计算"
        />
        <MetricCard
          label="本周截止任务"
          value={`${weekStats.dueCount} 个`}
          caption={`本周新增 ${weekStats.createdCount} 个任务`}
          tone="muted"
        />
        <MetricCard
          label="当前逾期"
          value={`${overview.overdueTotalCount} 个`}
          caption={`本周截止中已逾期 ${weekStats.overdueCount} 个`}
          tone={overview.overdueTotalCount > 0 ? 'danger' : 'success'}
        />
        <MetricCard
          label="已填写时长的任务"
          value={`${duration.measuredTaskCount} / ${activeCount}`}
          caption={
            duration.estimatedTaskCount > 0
              ? `其中 ${duration.estimatedTaskCount} 个按中位数「估算」，不计入占比`
              : '全部计划时长均来自手动/ AI 填写'
          }
          tone="muted"
        />
      </section>

      <div className={styles.columns}>
        <section className={styles.card} aria-label="计划时长类型分布">
          <header className={styles.cardHeader}>
            <h3 className={styles.cardTitle}>计划时长类型分布</h3>
          </header>
          {!duration.hasEnoughData ? (
            <EmptyState
              title="数据不足"
              hint={`真实填写计划时长的任务少于 ${MIN_MEASURED_TASKS} 个，暂不生成占比图（避免把估算当成事实）。`}
            />
          ) : (
            <>
              <div className={styles.chartRow}>
                <DonutChart
                  slices={duration.slices
                    .filter((slice) => slice.minutes > 0)
                    .map((slice) => ({
                      key: slice.typeId,
                      label: slice.typeName,
                      value: slice.minutes,
                      color: slice.color,
                    }))}
                  centerMain={formatMinutes(duration.measuredMinutes)}
                  centerSub="已填写合计"
                  ariaLabel="计划时长按任务类型的环形占比图"
                />
                <HorizontalBars
                  ariaLabel="计划时长占比条形图"
                  items={duration.slices
                    .filter((slice) => slice.minutes > 0)
                    .map((slice) => ({
                      key: slice.typeId,
                      label: slice.typeName,
                      valueText: `${formatPercent(slice.ratio)} · ${formatMinutes(slice.minutes)}`,
                      ratio: slice.ratio,
                      color: slice.color,
                    }))}
                />
              </div>
              <DurationCaption
                measuredMinutes={duration.measuredMinutes}
                estimatedMinutes={duration.estimatedMinutes}
                estimatedTaskCount={duration.estimatedTaskCount}
                missingTaskCount={duration.missingTaskCount}
              />
            </>
          )}
        </section>

        <section className={styles.card} aria-label="近四周趋势">
          <header className={styles.cardHeader}>
            <h3 className={styles.cardTitle}>近 {TREND_WEEKS} 周趋势</h3>
          </header>
          {trendPointCount < MIN_TREND_POINTS ? (
            <EmptyState
              title="数据不足"
              hint={`最近 ${TREND_WEEKS} 周只有 ${trendPointCount} 周存在截止任务，至少需要 ${MIN_TREND_POINTS} 周才能画趋势线。`}
            />
          ) : (
            <TrendChart points={trendPoints} ariaLabel="近四周完成率与逾期率趋势折线图" />
          )}
        </section>
      </div>

      <section className={styles.card} aria-label="逾期任务">
        <header className={styles.cardHeader}>
          <h3 className={styles.cardTitle}>逾期任务</h3>
        </header>
        <OverdueTable items={overview.overdue} total={overview.overdueTotalCount} today={today} />
      </section>

      <section className={styles.card} aria-label="本地使用计数">
        <header className={styles.cardHeader}>
          <h3 className={styles.cardTitle}>本地使用计数</h3>
        </header>
        <CounterPanel summary={counters} rangeDays={30} />
      </section>

      <section className={styles.card} aria-label="导出周报">
        <header className={styles.cardHeader}>
          <h3 className={styles.cardTitle}>导出周报数据</h3>
        </header>
        <div className={styles.exportRow}>
          <button
            type="button"
            className="ui-btn-primary"
            onClick={() => handleExport('tasks')}
          >
            导出任务明细 CSV
          </button>
          <button type="button" className="ui-btn-ghost" onClick={() => handleExport('summary')}>
            导出周报汇总 CSV
          </button>
          {exportFeedback ? (
            <span
              className={`${styles.exportStatus} ${
                exportFeedback.kind === 'error' ? styles.exportStatusError : ''
              }`}
              role="status"
            >
              {exportFeedback.message}
            </span>
          ) : null}
        </div>
      </section>

      {/* 数据质量：弱化展示，固定在页面最底部（口径见帮助中心） */}
      <section className={styles.card} aria-label="数据质量">
        <header className={styles.cardHeader}>
          <h3 className={styles.cardTitle}>数据质量提示</h3>
          <span className={styles.cardHint}>共 {quality.totalTasks} 个任务</span>
        </header>
        <QualityHints quality={quality} />
      </section>

      {copyFallback ? (
        <div className={styles.modalBackdrop} role="dialog" aria-modal="true" aria-label="手动复制 CSV">
          <div className={styles.modal}>
            <h3 className={styles.cardTitle}>下载被拦截，请手动复制</h3>
            <p className={styles.footnote}>
              文件名：{copyFallback.filename}（全选文本框内容，Ctrl+C 复制后保存为 .csv）
            </p>
            <textarea
              className={styles.textarea}
              readOnly
              value={copyFallback.text}
              aria-label="CSV 内容"
              onFocus={(event) => event.currentTarget.select()}
            />
            <div className={styles.exportRow}>
              <button
                type="button"
                className="ui-btn-ghost"
                onClick={() => setCopyFallback(null)}
              >
                关闭
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
