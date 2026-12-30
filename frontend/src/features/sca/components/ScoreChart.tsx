import React from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipContentProps,
} from 'recharts';
import { formatDay, type IChartRow } from '../utils/history.ts';

const TICK = { fill: 'var(--color-muted)', fontSize: 11 };

const ScanTooltip: React.FC<Partial<TooltipContentProps>> = ({ active, payload }) => {
  const row = payload?.[0]?.payload as IChartRow | undefined;
  if (!active || !row) return null;
  const { scanAt, score, passed, failed, notApplicable, total } = row.point;
  return (
    <div className="rounded border border-line-strong bg-raised px-3 py-2 text-xs text-muted shadow-lg">
      <p className="text-sm font-semibold text-ink">{score}%</p>
      <p>Scan of {formatDay(scanAt)}</p>
      <p>
        {passed} passed, {failed} failed, {notApplicable} N/A
      </p>
      {/* A new policy version changes this, and the score with it. */}
      <p>{total} checks</p>
    </div>
  );
};

// Steps, because a score holds until the next scan. Always 0 to 100, so a change of one point
// looks small. The lines at 50 and 80 are where the score's color changes.
export const ScoreChart: React.FC<{ rows: IChartRow[] }> = ({ rows }) => (
  <ResponsiveContainer width="100%" height={160}>
    <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
      <CartesianGrid vertical={false} stroke="var(--color-line-strong)" strokeOpacity={0.6} />
      <XAxis
        dataKey="time"
        type="number"
        scale="time"
        domain={['dataMin', 'dataMax']}
        tickFormatter={(time: number) =>
          new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
        }
        tick={TICK}
        tickLine={false}
        axisLine={{ stroke: 'var(--color-line-strong)' }}
        minTickGap={48}
      />
      <YAxis
        domain={[0, 100]}
        ticks={[0, 50, 80, 100]}
        interval={0}
        width={40}
        tick={TICK}
        tickLine={false}
        axisLine={false}
        unit="%"
      />
      <Tooltip
        content={<ScanTooltip />}
        cursor={{ stroke: 'var(--color-muted)', strokeWidth: 1 }}
        isAnimationActive={false}
      />
      <Line
        dataKey="score"
        type="stepAfter"
        stroke="var(--color-accent)"
        strokeWidth={2}
        dot={false}
        activeDot={{ r: 4, stroke: 'var(--color-surface)', strokeWidth: 2 }}
        isAnimationActive={false}
      />
    </LineChart>
  </ResponsiveContainer>
);
