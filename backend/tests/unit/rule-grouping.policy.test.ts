import { describe, expect, it } from 'vitest';
import {
  byTime,
  joinOpenAlerts,
  matchAlerts,
  mergedSpans,
  thresholdAlerts,
} from '../../src/domain/policies/rule-grouping.policy.ts';
import type { IRuleHit } from '../../src/domain/types/detection-rule.types.ts';

// Times are plain numbers here; the policy only adds and compares them.
let seq = 0;
const hit = (at: number, id = `x${++seq}`): IRuleHit => ({
  id,
  key: '203.0.113.7',
  at,
  agentId: '001',
  agentName: 'web-01',
  location: '/var/log/auth.log',
});
const times = (alerts: IRuleHit[][]) => alerts.map((a) => a.map((h) => h.at));
const everyHitNew = (threshold: number, window: number) => ({
  threshold,
  window,
  isNew: () => true,
});

describe('byTime', () => {
  it('orders by time first', () => {
    expect(byTime(hit(1), hit(2))).toBeLessThan(0);
    expect(byTime(hit(2), hit(1))).toBeGreaterThan(0);
  });

  it('breaks a tie on time by id, shorter ids first, so id 9 comes before id 10', () => {
    expect(byTime(hit(5, '9'), hit(5, '10'))).toBeLessThan(0);
    expect(byTime(hit(5, '10'), hit(5, '9'))).toBeGreaterThan(0);
  });

  it('breaks a tie on time and id length alphabetically', () => {
    expect(byTime(hit(5, 'a'), hit(5, 'b'))).toBe(-1);
    expect(byTime(hit(5, 'b'), hit(5, 'a'))).toBe(1);
  });

  it('is 0 for the same time and id', () => {
    expect(byTime(hit(5, 'a'), hit(5, 'a'))).toBe(0);
  });
});

describe('mergedSpans', () => {
  it('is empty without hits', () => {
    expect(mergedSpans([], 5)).toEqual([]);
  });

  it('gives one hit the window on each side', () => {
    expect(mergedSpans([hit(10)], 5)).toEqual([{ first: 5, last: 15 }]);
  });

  it('merges hits whose windows overlap', () => {
    // 10 covers 5..15; 18 covers 13..23, which starts inside it.
    expect(mergedSpans([hit(10), hit(18)], 5)).toEqual([{ first: 5, last: 23 }]);
  });

  it('merges windows that only touch', () => {
    // 10 covers 5..15; 20 covers 15..25.
    expect(mergedSpans([hit(10), hit(20)], 5)).toEqual([{ first: 5, last: 25 }]);
  });

  it('keeps windows with a gap between them apart', () => {
    // 10 covers 5..15; 21 covers 16..26.
    expect(mergedSpans([hit(10), hit(21)], 5)).toEqual([
      { first: 5, last: 15 },
      { first: 16, last: 26 },
    ]);
  });

  it('sorts the hits first', () => {
    // In time order: 10 (5..15), 12 (7..17, merged), 30 (25..35, apart).
    expect(mergedSpans([hit(30), hit(10), hit(12)], 5)).toEqual([
      { first: 5, last: 17 },
      { first: 25, last: 35 },
    ]);
  });

  it('merges into the latest span, not the first', () => {
    // 0 (-5..5), 20 (15..25), 28 (23..33) joins the second span.
    expect(mergedSpans([hit(0), hit(20), hit(28)], 5)).toEqual([
      { first: -5, last: 5 },
      { first: 15, last: 33 },
    ]);
  });
});

describe('matchAlerts', () => {
  it('sorts the hits before chaining them', () => {
    // In time order 0, 5, 10 each join the one before within 5.
    expect(times(matchAlerts([hit(10), hit(0), hit(5)], 5))).toEqual([[0, 5, 10]]);
  });
});

describe('thresholdAlerts', () => {
  it('lets each joined hit stretch the alert for the next one', () => {
    // 0 and 1 reach 2 within 1. 5 joins (within 5 of 1), and then 9 joins (within 5 of 5).
    const alerts = thresholdAlerts([hit(0), hit(1), hit(5), hit(9)], everyHitNew(2, 1), 5);
    expect(times(alerts)).toEqual([[0, 1, 5, 9]]);
  });

  it('starts the join window at the last hit of the threshold window', () => {
    // 0 and 8 reach 2 within 10, so the alert runs to 8, and 11 is within 3 of it.
    const alerts = thresholdAlerts([hit(0), hit(8), hit(11)], everyHitNew(2, 10), 3);
    expect(times(alerts)).toEqual([[0, 8, 11]]);
  });
});

describe('joinOpenAlerts', () => {
  const open = (first: number, last: number) => ({ first, last, name: `${first}-${last}` });

  it('joins a hit exactly the join window before or after an open alert', () => {
    const alert = open(10, 10);
    const { joined, left } = joinOpenAlerts([hit(5), hit(15)], [alert], 5);
    expect(joined).toHaveLength(1);
    expect(joined[0]?.alert).toBe(alert);
    expect(joined[0]?.hits.map((h) => h.at)).toEqual([5, 15]);
    expect(left).toEqual([]);
  });

  it('leaves a hit just outside the join window', () => {
    const { joined, left } = joinOpenAlerts([hit(4), hit(16)], [open(10, 10)], 5);
    expect(joined).toEqual([]);
    expect(left.map((h) => h.at)).toEqual([4, 16]);
  });

  it('reports only the alerts that something joined', () => {
    const quiet = open(100, 100);
    const busy = open(10, 10);
    const { joined } = joinOpenAlerts([hit(12)], [quiet, busy], 5);
    expect(joined.map((j) => j.alert)).toEqual([busy]);
  });

  it('takes the hits in time order, each join stretching the alert', () => {
    // 15 joins (within 5 of 10) and stretches it to 15, so 20 joins too.
    const { joined, left } = joinOpenAlerts([hit(20), hit(15)], [open(10, 10)], 5);
    expect(joined[0]?.hits.map((h) => h.at)).toEqual([15, 20]);
    expect(left).toEqual([]);
  });
});
