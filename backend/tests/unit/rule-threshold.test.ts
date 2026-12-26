import { describe, expect, it } from 'vitest';
import {
  MICROS_PER_MINUTE,
  microsOf,
  microsText,
} from '../../src/domain/policies/micro-time.policy.ts';
import { countHits } from '../../src/domain/policies/rule-threshold.policy.ts';
import {
  byTime,
  joinOpenAlerts,
  matchAlerts,
  thresholdAlerts,
} from '../../src/domain/policies/rule-grouping.policy.ts';
import type { IRuleHit } from '../../src/domain/types/detection-rule.types.ts';

const MIN = MICROS_PER_MINUTE;
let seq = 0;
const hit = (minute: number, over: Partial<IRuleHit> = {}): IRuleHit => ({
  id: String(++seq),
  key: '203.0.113.7',
  at: minute * MIN,
  agentId: '001',
  agentName: 'web-01',
  location: '/var/log/auth.log',
  ...over,
});
const hits = (...minutes: number[]) => minutes.map((m) => hit(m));
const minutes = (alerts: IRuleHit[][]) => alerts.map((a) => a.map((h) => h.at / MIN));
const search = (threshold: number, window: number) => ({
  threshold,
  window: window * MIN,
  isNew: () => true,
});

describe('microsecond times', () => {
  it('keeps every digit both ways', () => {
    const text = '2026-12-12T10:00:00.123456Z';
    expect(microsText(microsOf(text))).toBe(text);
    expect(microsOf('2026-12-12T10:00:00.123457Z') - microsOf(text)).toBe(1);
    expect(microsText(microsOf('2026-12-12T10:00:00.000001Z'))).toBe('2026-12-12T10:00:00.000001Z');
  });

  it('refuses a time without microseconds', () => {
    expect(() => microsOf('2026-12-12T10:00:00.123Z')).toThrow(/microseconds/);
  });
});

describe('counting a window', () => {
  it('counts the same lines from two logs of one host once', () => {
    const both = [0, 1, 2, 3, 4].flatMap((m) => [hit(m), hit(m, { location: 'journald' })]);
    expect(countHits(both)).toBe(5);
  });

  it('adds hosts up, whatever their logs are called', () => {
    const other = [0, 1, 2].map((m) => hit(m, { agentId: '002', location: '/var/log/secure' }));
    expect(countHits([...hits(0, 1, 2), ...other])).toBe(6);
  });
});

describe('threshold rules', () => {
  it('needs the count, inside the window', () => {
    expect(thresholdAlerts(hits(0, 1, 2, 3), search(5, 10), 15 * MIN)).toEqual([]);
    expect(minutes(thresholdAlerts(hits(0, 1, 2, 3, 4), search(5, 10), 15 * MIN))).toEqual([
      [0, 1, 2, 3, 4],
    ]);
    expect(thresholdAlerts(hits(0, 3, 6, 9, 12), search(5, 10), 15 * MIN)).toEqual([]);
  });

  it('counts hits exactly one window apart, and not a microsecond more', () => {
    const edge = [...hits(0, 1, 2, 3), hit(10)];
    expect(thresholdAlerts(edge, search(5, 10), 15 * MIN)).toHaveLength(1);
    const past = [...hits(0, 1, 2, 3), hit(0, { at: 10 * MIN + 1 })];
    expect(thresholdAlerts(past, search(5, 10), 15 * MIN)).toEqual([]);
  });

  it('puts what follows within the join window in the same alert', () => {
    expect(minutes(thresholdAlerts(hits(0, 1, 2, 3, 25, 45), search(5, 60), 60 * MIN))).toEqual([
      [0, 1, 2, 3, 25, 45],
    ]);
  });

  it('raises a second alert for a burst past the join window', () => {
    expect(minutes(thresholdAlerts(hits(0, 1, 2, 60, 61, 62), search(3, 10), 15 * MIN))).toEqual([
      [0, 1, 2],
      [60, 61, 62],
    ]);
  });

  it('leaves out hits that fell out of the window before it filled', () => {
    expect(minutes(thresholdAlerts(hits(0, 12, 13, 14), search(3, 5), 15 * MIN))).toEqual([
      [12, 13, 14],
    ]);
  });

  it('needs a new hit in the window: old ones alone raise nothing', () => {
    const old = hits(0, 1, 2);
    const late = hit(30);
    const isNew = (h: IRuleHit) => h === late;
    expect(thresholdAlerts([...old, late], { ...search(3, 10), isNew }, 15 * MIN)).toEqual([]);
    const near = hit(3);
    expect(
      minutes(
        thresholdAlerts([...old, near], { ...search(3, 10), isNew: (h) => h === near }, 15 * MIN),
      ),
    ).toEqual([[0, 1, 2, 3]]);
  });

  it('counts duplicates once when it decides, and keeps them in the alert', () => {
    const twice = (ms: number[]) => ms.flatMap((m) => [hit(m), hit(m, { location: 'journald' })]);
    expect(thresholdAlerts(twice([0, 1, 2, 3]), search(5, 10), 15 * MIN)).toEqual([]);
    expect(thresholdAlerts(twice([0, 1, 2, 3, 4]), search(5, 10), 15 * MIN)[0]).toHaveLength(10);
  });
});

describe('match rules and open alerts', () => {
  it('raises an alert for the first hit and groups repeats', () => {
    expect(minutes(matchAlerts(hits(0, 10, 24, 60), 15 * MIN))).toEqual([[0, 10, 24], [60]]);
  });

  it('joins an open alert, each hit stretching it for the next', () => {
    const open = [{ id: 'a', first: 0, last: 5 * MIN }];
    const { joined, left } = joinOpenAlerts(hits(18, 30, 50), open, 15 * MIN);
    expect(joined.map((j) => [j.alert.id, j.hits.map((h) => h.at / MIN)])).toEqual([
      ['a', [18, 30]],
    ]);
    expect(left.map((h) => h.at / MIN)).toEqual([50]);
  });

  it('orders ids as numbers when times are equal', () => {
    const sorted = [hit(1, { id: '10' }), hit(1, { id: '9' })].sort(byTime);
    expect(sorted.map((h) => h.id)).toEqual(['9', '10']);
  });
});
