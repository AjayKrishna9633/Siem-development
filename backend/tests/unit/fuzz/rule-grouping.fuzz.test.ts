import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { matchAlerts, thresholdAlerts } from '../../../src/domain/policies/rule-grouping.policy.ts';
import type { IRuleHit } from '../../../src/domain/types/detection-rule.types.ts';

// Few agents, logs and times, so windows and duplicates across logs are common.
const hitArb = fc.record({
  at: fc.integer({ min: 0, max: 300 }),
  agentId: fc.constantFrom('001', '002', null),
  location: fc.constantFrom('journald', '/var/log/auth.log'),
  isNew: fc.boolean(),
});

const hitsArb = fc.array(hitArb, { maxLength: 25 }).map((raw) =>
  raw.map(({ isNew, ...h }, i) => ({
    hit: { ...h, id: `h${i}`, key: 'k', agentName: h.agentId } satisfies IRuleHit,
    isNew,
  })),
);

// The spec, written out: per agent, its busiest log; agents add up.
const count = (hits: readonly IRuleHit[]): number => {
  const perAgent = new Map<string, Map<string, number>>();
  for (const { agentId, location } of hits) {
    const logs = perAgent.get(agentId ?? '') ?? new Map<string, number>();
    logs.set(location, (logs.get(location) ?? 0) + 1);
    perAgent.set(agentId ?? '', logs);
  }
  let total = 0;
  for (const logs of perAgent.values()) total += Math.max(...logs.values());
  return total;
};

// Brute force: some window [t, t + window] holds enough hits, at least one of them new.
const anyWindowReaches = (
  hits: readonly IRuleHit[],
  isNew: (h: IRuleHit) => boolean,
  threshold: number,
  window: number,
): boolean =>
  hits.some(({ at: t }) => {
    const inside = hits.filter((h) => h.at >= t && h.at <= t + window);
    return count(inside) >= threshold && inside.some(isNew);
  });

const ids = (alerts: IRuleHit[][]): string[] => alerts.flat().map((h) => h.id);

const shuffled = <T>(items: readonly T[], seed: number): T[] => {
  const out = [...items];
  let s = seed;
  for (let i = out.length - 1; i > 0; i--) {
    s = (s * 1103515245 + 12345) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
};

const searchArb = fc.record({
  threshold: fc.integer({ min: 1, max: 6 }),
  window: fc.integer({ min: 0, max: 60 }),
  joinWindow: fc.integer({ min: 0, max: 60 }),
});

describe('thresholdAlerts properties', () => {
  it('raises an alert exactly when some window reaches the threshold with a new hit', () =>
    fc.assert(
      fc.property(hitsArb, searchArb, (entries, { threshold, window, joinWindow }) => {
        const hits = entries.map((e) => e.hit);
        const fresh = new Set(entries.filter((e) => e.isNew).map((e) => e.hit.id));
        const isNew = (h: IRuleHit) => fresh.has(h.id);
        const alerts = thresholdAlerts(hits, { threshold, window, isNew }, joinWindow);
        expect(alerts.length > 0).toBe(anyWindowReaches(hits, isNew, threshold, window));
      }),
    ));

  it('never puts a hit in two alerts, and never raises one below the threshold', () =>
    fc.assert(
      fc.property(hitsArb, searchArb, (entries, { threshold, window, joinWindow }) => {
        const hits = entries.map((e) => e.hit);
        const alerts = thresholdAlerts(hits, { threshold, window, isNew: () => true }, joinWindow);
        const all = ids(alerts);
        expect(new Set(all).size).toBe(all.length);
        for (const alert of alerts) expect(count(alert)).toBeGreaterThanOrEqual(threshold);
      }),
    ));

  it('gives the same alerts whatever order the hits arrive in', () =>
    fc.assert(
      fc.property(
        hitsArb,
        searchArb,
        fc.nat(),
        (entries, { threshold, window, joinWindow }, seed) => {
          const hits = entries.map((e) => e.hit);
          const search = { threshold, window, isNew: () => true };
          const a = thresholdAlerts(hits, search, joinWindow).map((x) => x.map((h) => h.id));
          const b = thresholdAlerts(shuffled(hits, seed), search, joinWindow).map((x) =>
            x.map((h) => h.id),
          );
          expect(b).toEqual(a);
        },
      ),
    ));
});

describe('matchAlerts properties', () => {
  it('puts every hit in exactly one alert', () =>
    fc.assert(
      fc.property(hitsArb, fc.integer({ min: 0, max: 60 }), (entries, joinWindow) => {
        const hits = entries.map((e) => e.hit);
        const all = ids(matchAlerts(hits, joinWindow));
        expect([...all].sort()).toEqual(hits.map((h) => h.id).sort());
      }),
    ));
});
