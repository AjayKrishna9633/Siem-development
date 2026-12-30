import { describe, expect, it } from 'vitest';
import type { IScaScorePoint } from '../types/sca.types.ts';
import { chartRows, formatDay, historySummary } from './history.ts';

const scan = (day: number, score: number): IScaScorePoint => ({
  scanAt: new Date(2026, 9, day, 12).toISOString(),
  score,
  passed: 1,
  failed: 1,
  notApplicable: 0,
  total: 2,
});
const time = (day: number) => new Date(2026, 9, day, 12).getTime();
const on = (day: number) => formatDay(time(day));

describe('chartRows', () => {
  it('starts an earlier score at the left edge, and holds the last one until it was last seen', () => {
    const points = [scan(1, 40), scan(12, 50)];
    const checkedAt = new Date(time(20)).toISOString();
    const rows = chartRows({ points, checkedAt }, time(10));
    expect(rows.map((r) => [r.time, r.score])).toEqual([
      [time(10), 40],
      [time(12), 50],
      [time(20), 50],
    ]);
    // The tooltip still names the real scan.
    expect(rows[0]!.point).toBe(points[0]);
    expect(rows[2]!.point).toBe(points[1]);
  });

  it('adds nothing when the last scan was only just seen, or there are none', () => {
    const point = scan(12, 50);
    expect(chartRows({ points: [point], checkedAt: point.scanAt }, time(10))).toHaveLength(1);
    expect(chartRows({ points: [], checkedAt: null }, time(10))).toEqual([]);
  });
});

describe('historySummary', () => {
  it('tells a steady score, a change, and a swing in between', () => {
    expect(historySummary([scan(1, 49), scan(5, 49)])).toBe(`49% in every scan since ${on(1)}.`);
    expect(historySummary([scan(1, 49), scan(5, 41)])).toBe(
      `From 49% on ${on(1)} to 41% on ${on(5)}.`,
    );
    expect(historySummary([scan(1, 49), scan(3, 20), scan(5, 49)])).toBe(
      `From 49% on ${on(1)} to 49% on ${on(5)}. Lowest: 20%.`,
    );
    expect(historySummary([scan(1, 58), scan(2, 20), scan(3, 63), scan(5, 41)])).toBe(
      `From 58% on ${on(1)} to 41% on ${on(5)}. Lowest: 20%. Highest: 63%.`,
    );
  });
});
