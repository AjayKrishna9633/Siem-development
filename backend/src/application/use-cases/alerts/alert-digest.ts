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

  const rules = new Map<string, IAlertDigest['topRules'][number]>();
  for (const n of notices) {
    const key = `${n.ruleId}\u0000${n.agentId ?? ''}`;
    const known = rules.get(key);
    if (known) known.count += 1;
    else {
      rules.set(key, {
        ruleId: n.ruleId,
        ruleDescription: n.ruleDescription,
        agentName: n.agentName ?? n.agentId,
        count: 1,
      });
    }
  }
  const topRules = [...rules.values()]
    .sort((a, b) => b.count - a.count || a.ruleId.localeCompare(b.ruleId))
    .slice(0, ALERT_DIGEST.TOP_RULES);

  return { channel, count: notices.length, bySeverity, topRules, url };
};
