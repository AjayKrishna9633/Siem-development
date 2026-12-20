import type { IAlertDigest, IAlertNotice } from '../../types/use-case/alert-settings.types.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import { ALERT_DIGEST } from '../../../domain/constants/alerts.ts';

const SEVERITY_ORDER: readonly AlertSeverity[] = [
  AlertSeverity.CRITICAL,
  AlertSeverity.HIGH,
  AlertSeverity.MEDIUM,
  AlertSeverity.LOW,
];

// One message for the alerts held during a burst: how many of each severity and which rules came
// up most, never every alert, so it stays short whatever the size of the burst.
export const buildAlertDigest = (
  channel: AlertChannel,
  notices: readonly Omit<IAlertNotice, 'url'>[],
  url: string | null,
): IAlertDigest => {
  const bySeverity = SEVERITY_ORDER.map((severity) => ({
    severity,
    count: notices.filter((n) => n.severity === severity).length,
  })).filter((s) => s.count > 0);

  // One line per rule: a burst of the same rule on many agents is one thing, not many.
  const rules = new Map<string, IAlertDigest['topRules'][number] & { seen: Set<string> }>();
  for (const n of notices) {
    const agent = n.agentId ?? n.agentName ?? '';
    const known = rules.get(n.ruleId);
    if (known) {
      known.alerts += 1;
      known.seen.add(agent);
    } else {
      rules.set(n.ruleId, {
        ruleId: n.ruleId,
        ruleDescription: n.ruleDescription,
        alerts: 1,
        agents: 1,
        agentName: n.agentName ?? n.agentId,
        seen: new Set([agent]),
      });
    }
  }
  const topRules = [...rules.values()]
    .map(({ seen, ...rule }) => ({
      ...rule,
      agents: seen.size,
      agentName: seen.size === 1 ? rule.agentName : null,
    }))
    .sort((a, b) => b.alerts - a.alerts || a.ruleId.localeCompare(b.ruleId))
    .slice(0, ALERT_DIGEST.TOP_RULES);

  return { channel, count: notices.length, bySeverity, topRules, url };
};
