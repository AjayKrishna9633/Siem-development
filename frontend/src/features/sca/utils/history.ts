import type { IScaScoreHistory, IScaScorePoint } from '../types/sca.types.ts';

export interface IChartRow {
  // Where the point stands on the time axis, in milliseconds.
  time: number;
  score: number;
  // The scan the score comes from.
  point: IScaScorePoint;
}

// The rows to draw. A score holds until the next scan: the one from before the range starts at the
// left edge, and the last one goes on until SIEMple last saw it.
export const chartRows = ({ points, checkedAt }: IScaScoreHistory, from: number): IChartRow[] => {
  const rows = points.map((point) => ({
    time: Math.max(from, new Date(point.scanAt).getTime()),
    score: point.score,
    point,
  }));
  const last = rows.at(-1);
  const until = checkedAt ? new Date(checkedAt).getTime() : NaN;
  if (last && until > last.time) rows.push({ ...last, time: until });
  return rows;
};

export const formatDay = (time: string | number): string =>
  new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

// The chart in one sentence, also for those who can't see it. Needs at least one point.
export const historySummary = (points: readonly IScaScorePoint[]): string => {
  const first = points[0]!;
  const last = points.at(-1)!;
  const scores = points.map((p) => p.score);
  const low = Math.min(...scores);
  const high = Math.max(...scores);
  // Not "unchanged since": the range may hide when the score last changed.
  if (low === high) return `${low}% in every scan since ${formatDay(first.scanAt)}.`;
  return [
    `From ${first.score}% on ${formatDay(first.scanAt)} to ${last.score}% on ${formatDay(last.scanAt)}.`,
    low < Math.min(first.score, last.score) && `Lowest: ${low}%.`,
    high > Math.max(first.score, last.score) && `Highest: ${high}%.`,
  ]
    .filter(Boolean)
    .join(' ');
};
