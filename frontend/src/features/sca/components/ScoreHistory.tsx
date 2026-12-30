import React, { Suspense, lazy } from 'react';
import { Button } from '@/components/ui/Button.tsx';
import { Segmented } from '@/components/ui/Form.tsx';
import { MonoLabel } from '@/components/ui/Panel.tsx';
import type { IScoreHistoryView } from '../hooks/useScoreHistory.ts';
import { HISTORY_RANGES, type HistoryRange } from '../types/sca.types.ts';
import { chartRows, formatDay, historySummary } from '../utils/history.ts';

// Loaded on first use: it carries the whole chart library.
const ScoreChart = lazy(() => import('./ScoreChart.tsx').then((m) => ({ default: m.ScoreChart })));

const Note: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-sm text-muted">{children}</p>
);

const Loading = () => (
  <p className="flex h-40 items-center font-mono text-xs text-muted">LOADING SCORES...</p>
);

const RANGES = Object.keys(HISTORY_RANGES) as HistoryRange[];

// The chosen policy's score over time, from the scans SIEMple saved.
export const ScoreHistory: React.FC<{ view: IScoreHistoryView }> = ({ view }) => {
  const { range, setRange, history, from, loading, error, reload } = view;

  const content = () => {
    if (error)
      return (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-high">
            {error}
          </p>
          <Button size="sm" variant="outline" onClick={reload} disabled={loading}>
            Try again
          </Button>
        </div>
      );
    if (!history) return <Loading />;
    const { points } = history;
    const only = points[0];
    if (!only) return <Note>No scores saved for this policy yet. They are saved from now on.</Note>;
    if (points.length === 1)
      return new Date(only.scanAt).getTime() < from ? (
        <Note>
          No new scan in this time. The last one, on {formatDay(only.scanAt)}, gave {only.score}%.
        </Note>
      ) : (
        <Note>Scans from only one day so far. The chart starts with the next day's scan.</Note>
      );
    return (
      <>
        <p className="mb-2 text-sm text-muted">{historySummary(points)}</p>
        <div role="group" aria-label="Score chart" className={loading ? 'opacity-60' : undefined}>
          <Suspense fallback={<Loading />}>
            <ScoreChart rows={chartRows(history, from)} />
          </Suspense>
        </div>
      </>
    );
  };

  return (
    <section aria-label="Score over time" className="space-y-3 border-b border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonoLabel>Score over time</MonoLabel>
        <Segmented options={RANGES} value={range} onChange={setRange} />
      </div>
      {content()}
    </section>
  );
};
