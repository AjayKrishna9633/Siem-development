import type { IRuleHit } from '../types/detection-rule.types.ts';

// Counts the hits in a moving window. The same line can reach us from two logs of one host (journald
// and auth.log), so each agent counts as its busiest single log, and agents add up.
class WindowCount {
  private readonly _byAgent = new Map<string, Map<string, number>>();
  private _total = 0;

  get total(): number {
    return this._total;
  }

  change({ agentId, location }: IRuleHit, by: 1 | -1): void {
    const agent = agentId ?? '';
    const logs = this._byAgent.get(agent) ?? new Map<string, number>();
    this._byAgent.set(agent, logs);
    const before = Math.max(0, ...logs.values());
    const count = (logs.get(location) ?? 0) + by;
    if (count > 0) logs.set(location, count);
    else logs.delete(location);
    this._total += Math.max(0, ...logs.values()) - before;
  }
}

export const countHits = (hits: readonly IRuleHit[]): number => {
  const count = new WindowCount();
  for (const hit of hits) count.change(hit, 1);
  return count.total;
};

export interface IWindowSearch {
  threshold: number;
  // Microseconds, inclusive: hits exactly this far apart are in one window.
  window: number;
  // Hits before this index are left out.
  from: number;
  // A window of only old hits doesn't count: they were judged when they were new, or they are from
  // before the rule was turned on.
  isNew: (hit: IRuleHit) => boolean;
}

// The first window, by its last hit, that reaches the threshold and holds a new hit, as indexes
// into hits (end included). Hits must be in time order.
export const findThresholdWindow = (
  hits: readonly IRuleHit[],
  { threshold, window, from, isNew }: IWindowSearch,
): { start: number; end: number } | null => {
  const count = new WindowCount();
  let start = from;
  let newestNew = -1;
  for (let end = from; end < hits.length; end++) {
    const hit = hits[end];
    if (!hit) break;
    count.change(hit, 1);
    if (isNew(hit)) newestNew = end;
    for (let first = hits[start]; first && hit.at - first.at > window; first = hits[start]) {
      count.change(first, -1);
      start++;
    }
    if (count.total >= threshold && newestNew >= start) return { start, end };
  }
  return null;
};
