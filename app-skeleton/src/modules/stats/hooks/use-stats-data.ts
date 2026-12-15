// 数据加载 hook：负责 loading / error / 回退原因，页面只关心渲染。
import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadStatsDataset, type StatsDataset } from '../data';
import type { ISODate } from '@contracts/types';
import type { WeekWindow } from '../lib/dates';

export interface StatsDataState {
  status: 'loading' | 'ready' | 'error';
  dataset: StatsDataset | null;
  fallbackReason: string | null;
  error: string | null;
  reload: () => void;
}

export function useStatsData(week: WeekWindow, today: ISODate): StatsDataState {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [dataset, setDataset] = useState<StatsDataset | null>(null);
  const [fallbackReason, setFallbackReason] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const reload = useCallback(() => {
    setReloadToken((token) => token + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);

    loadStatsDataset({ request: { week, today } })
      .then((result) => {
        if (cancelled) return;
        setDataset(result.dataset);
        setFallbackReason(result.fallbackReason);
        setStatus('ready');
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(cause instanceof Error ? cause.message : String(cause));
        setStatus('error');
      });

    return () => {
      cancelled = true;
    };
  }, [week, today, reloadToken]);

  return useMemo(
    () => ({ status, dataset, fallbackReason, error, reload }),
    [status, dataset, fallbackReason, error, reload],
  );
}
