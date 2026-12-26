import type { IAlertDigest } from '../../../application/types/use-case/alert-settings.types.ts';
import { MESSAGE_LAYOUT } from '../../../domain/constants/message-layout.ts';
import { alertRuleLabel } from '../../../domain/policies/alert-label.policy.ts';
import { trimText, withoutFinalStop } from './format.ts';
import type { ISecurityEmailInput } from './security-email.types.ts';

const headline = (d: IAlertDigest): string =>
  `${d.count} more ${d.count === 1 ? 'alert' : 'alerts'} came in during a burst`;

const severities = (d: IAlertDigest): string =>
  d.bySeverity.map((s) => `${s.count} ${s.severity}`).join(', ');

type DigestRule = IAlertDigest['topRules'][number];

// Where and how often: "host-805", "host-805 (3 alerts)" or "9 alerts on 9 agents".
const where = (r: DigestRule): string | null => {
  if (r.agents > 1) return `${r.alerts} alerts on ${r.agents} agents`;
  if (r.alerts > 1)
    return r.agentName ? `${r.agentName} (${r.alerts} alerts)` : `${r.alerts} alerts`;
  return r.agentName;
};

// Rule 5712 · sshd: brute force · 9 alerts on 9 agents
const ruleText = (r: DigestRule): string =>
  [
    alertRuleLabel(r),
    ...(r.ruleDescription ? [withoutFinalStop(trimText(r.ruleDescription, 80))] : []),
    ...(where(r) ? [where(r)!] : []),
  ].join(MESSAGE_LAYOUT.SEPARATOR);

export const digestSubject = (d: IAlertDigest): string => `SIEMple: ${headline(d)}`;

// 14 more alerts during a burst
// 9 high · 5 medium
//
// Most frequent
// • Rule 5712 · sshd: brute force · 9 alerts on 9 agents
const telegramRuleLine = (r: DigestRule): string => `${MESSAGE_LAYOUT.BULLET} ${ruleText(r)}`;

export const digestTelegramText = (d: IAlertDigest): string =>
  [
    `${d.count} more ${d.count === 1 ? 'alert' : 'alerts'} during a burst`,
    d.bySeverity.map((s) => `${s.count} ${s.severity}`).join(MESSAGE_LAYOUT.SEPARATOR),
    '',
    'Most frequent',
    ...d.topRules.map(telegramRuleLine),
    ...(d.url ? ['', `Open: ${d.url}`] : []),
  ].join('\n');

// Rendered with the security email template, which escapes every value.
export const digestEmail = (d: IAlertDigest): ISecurityEmailInput => ({
  eyebrow: 'Alert digest',
  heading: headline(d),
  paragraphs: [severities(d), 'Most frequent:', ...d.topRules.map(ruleText)],
  ...(d.url && { action: { label: 'Open the alert queue', url: d.url } }),
  footnote:
    'These alerts were grouped because many came in at once. Critical alerts are always sent on their own. The threshold is in Settings → Alerts.',
});
