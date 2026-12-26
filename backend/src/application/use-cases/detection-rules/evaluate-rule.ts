import type { IRuleEventReader } from '../../interfaces/repositories/rule-evaluation.repository.interface.ts';
import type {
  IRuleOutcome,
  IStoredRule,
  RuleRange,
} from '../../types/use-case/detection-rule.types.ts';
import { RuleType } from '../../../domain/enums/DetectionRule.ts';
import { MICROS_PER_MINUTE } from '../../../domain/policies/micro-time.policy.ts';
import {
  joinOpenAlerts,
  matchAlerts,
  mergedSpans,
  thresholdAlerts,
} from '../../../domain/policies/rule-grouping.policy.ts';
import type { IRuleHit } from '../../../domain/types/detection-rule.types.ts';

const byKey = (hits: readonly IRuleHit[]): Map<string, IRuleHit[]> => {
  const groups = new Map<string, IRuleHit[]>();
  for (const hit of hits) {
    const group = groups.get(hit.key);
    if (group) group.push(hit);
    else groups.set(hit.key, [hit]);
  }
  return groups;
};

const lookBack = async (
  reader: IRuleEventReader,
  rule: IStoredRule,
  range: RuleRange,
  left: ReadonlyMap<string, IRuleHit[]>,
  window: number,
): Promise<Map<string, IRuleHit[]>> => {
  const keys = [...left.keys()];
  const found: IRuleHit[] = [];
  // Usually one span. A hit from last week and one from now give two, not the week between.
  for (const span of mergedSpans([...left.values()].flat(), window)) {
    found.push(...(await reader.lookBack(rule, range, keys, span)));
  }
  return byKey(found);
};

// What a rule makes of a range: which open alerts grow and which new ones it raises. It only
// reads, so it can also be used to preview a rule.
export const evaluateRule = async (
  reader: IRuleEventReader,
  rule: IStoredRule,
  range: RuleRange,
  groupWindowMinutes: number,
): Promise<IRuleOutcome[]> => {
  const fresh = await reader.readHits(rule, range);
  if (fresh.length === 0) return [];

  const window = (rule.windowMinutes ?? 0) * MICROS_PER_MINUTE;
  // With the grouping window alone, a slow attack would open an alert per event.
  const joinWindow = Math.max(groupWindowMinutes * MICROS_PER_MINUTE, window);
  const isThreshold = rule.type === RuleType.THRESHOLD;
  const groups = byKey(fresh);
  const keys = [...groups.keys()];

  const times = fresh.map((h) => h.at);
  const reach = {
    first: times.reduce((a, b) => Math.min(a, b)) - joinWindow,
    last: times.reduce((a, b) => Math.max(a, b)) + joinWindow,
  };
  // Open before closed: the open ones are then locked, and one closed just before shows up as
  // closed. The other way round, it could be missed by both.
  const open = await reader.openAlerts(rule.id, keys, reach);
  // What a threshold rule counted for a closed alert must not count again. A match rule counts
  // nothing, so every event it hasn't seen yet is news.
  const closed = isThreshold ? await reader.lastClosed(rule.id, keys) : new Map<string, number>();
  const isLive = (hit: IRuleHit) => hit.at > (closed.get(hit.key) ?? -Infinity);

  const left = new Map<string, IRuleHit[]>();
  const outcomes = new Map<string, IRuleOutcome>();
  for (const [key, hits] of groups) {
    const result = joinOpenAlerts(
      hits.filter(isLive),
      open.filter((a) => a.key === key),
      joinWindow,
    );
    outcomes.set(key, { key, extend: result.joined, create: [] });
    if (result.left.length > 0) left.set(key, result.left);
  }

  const nearby = isThreshold ? await lookBack(reader, rule, range, left, window) : null;
  for (const [key, hits] of left) {
    const outcome = outcomes.get(key);
    if (!outcome) continue;
    if (!nearby) {
      outcome.create = matchAlerts(hits, joinWindow);
      continue;
    }
    const isNew = new Set(hits.map((h) => h.id));
    const spans = mergedSpans(hits, window);
    // Another key's span can bring in rows too far from this key's hits to matter.
    const older = (nearby.get(key) ?? []).filter(
      (h) => !isNew.has(h.id) && isLive(h) && spans.some((s) => h.at >= s.first && h.at <= s.last),
    );
    outcome.create = thresholdAlerts(
      [...hits, ...older],
      { threshold: rule.thresholdCount ?? Infinity, window, isNew: (h) => isNew.has(h.id) },
      joinWindow,
    );
  }
  return [...outcomes.values()].filter((o) => o.extend.length > 0 || o.create.length > 0);
};
