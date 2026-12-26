import type { IHitSpan, IRuleHit } from '../types/detection-rule.types.ts';
import { findThresholdWindow, type IWindowSearch } from './rule-threshold.policy.ts';

export const byTime = (a: IRuleHit, b: IRuleHit): number =>
  a.at - b.at || a.id.length - b.id.length || (a.id < b.id ? -1 : Number(a.id > b.id));

const covers = (span: IHitSpan, hit: IRuleHit, window: number): boolean =>
  hit.at >= span.first - window && hit.at <= span.last + window;

const extend = (span: IHitSpan, hit: IRuleHit): void => {
  span.first = Math.min(span.first, hit.at);
  span.last = Math.max(span.last, hit.at);
};

// Hits that join an alert already open for their key, and those left over. In time order, each
// join stretching the alert for the next.
export const joinOpenAlerts = <A extends IHitSpan>(
  hits: readonly IRuleHit[],
  open: readonly A[],
  joinWindow: number,
): { joined: { alert: A; hits: IRuleHit[] }[]; left: IRuleHit[] } => {
  const groups = open.map((alert) => ({
    alert,
    span: { first: alert.first, last: alert.last },
    hits: [] as IRuleHit[],
  }));
  const left: IRuleHit[] = [];
  for (const hit of [...hits].sort(byTime)) {
    const group = groups.find((g) => covers(g.span, hit, joinWindow));
    if (!group) {
      left.push(hit);
      continue;
    }
    extend(group.span, hit);
    group.hits.push(hit);
  }
  return {
    joined: groups.filter((g) => g.hits.length > 0).map(({ alert, hits }) => ({ alert, hits })),
    left,
  };
};

// Match rules: every hit is an alert, or joins the one before it.
export const matchAlerts = (hits: readonly IRuleHit[], joinWindow: number): IRuleHit[][] => {
  const alerts: IRuleHit[][] = [];
  let span: IHitSpan | null = null;
  for (const hit of [...hits].sort(byTime)) {
    if (span && covers(span, hit, joinWindow)) {
      extend(span, hit);
      alerts.at(-1)?.push(hit);
    } else {
      span = { first: hit.at, last: hit.at };
      alerts.push([hit]);
    }
  }
  return alerts;
};

// Threshold rules: a window that reaches the count is an alert, and what follows within the join
// window belongs to it rather than to another.
export const thresholdAlerts = (
  hits: readonly IRuleHit[],
  search: Omit<IWindowSearch, 'from'>,
  joinWindow: number,
): IRuleHit[][] => {
  const sorted = [...hits].sort(byTime);
  const alerts: IRuleHit[][] = [];
  let from = 0;
  for (;;) {
    const found = findThresholdWindow(sorted, { ...search, from });
    const first = found && sorted[found.start];
    if (!found || !first) return alerts;
    const alert = sorted.slice(found.start, found.end + 1);
    const span = { first: first.at, last: sorted[found.end]?.at ?? first.at };
    from = found.end + 1;
    for (let next = sorted[from]; next && covers(span, next, joinWindow); next = sorted[from]) {
      extend(span, next);
      alert.push(next);
      from++;
    }
    alerts.push(alert);
  }
};

// The stretches of time within a window of any hit, overlapping ones merged.
export const mergedSpans = (hits: readonly IRuleHit[], window: number): IHitSpan[] => {
  const spans: IHitSpan[] = [];
  for (const { at } of [...hits].sort(byTime)) {
    const last = spans.at(-1);
    if (last && at - window <= last.last) last.last = at + window;
    else spans.push({ first: at - window, last: at + window });
  }
  return spans;
};
