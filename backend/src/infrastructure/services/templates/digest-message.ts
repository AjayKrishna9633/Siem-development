import type { IAlertDigest } from '../../../application/types/use-case/alert-settings.types.ts';
import { MESSAGE_LAYOUT } from '../../../domain/constants/message-layout.ts';
import type { ISecurityEmailInput } from './security-email.ts';
import { trimText } from './format.ts';

const headline = (d: IAlertDigest): string =>
  `${d.count} more ${d.count === 1 ? 'alert' : 'alerts'} came in during a burst`;

const severities = (d: IAlertDigest): string =>
  d.bySeverity.map((s) => `${s.count} ${s.severity}`).join(', ');

const ruleLine = (r: IAlertDigest['topRules'][number]): string =>
  `Rule ${r.ruleId}${r.ruleDescription ? `, ${r.ruleDescription}` : ''}${
    r.agentName ? `, on ${r.agentName}` : ''
  }: ${r.count}`;

export const digestSubject = (d: IAlertDigest): string => `SIEMple: ${headline(d)}`;

// 14 more alerts during a burst
// 9 high · 5 medium
//
// Most frequent
// • Rule 5712 · sshd: brute force · web-01 (6)
const telegramRuleLine = (r: IAlertDigest['topRules'][number]): string => {
  const parts = [
    `Rule ${r.ruleId}`,
    ...(r.ruleDescription ? [trimText(r.ruleDescription, 80)] : []),
    ...(r.agentName ? [r.agentName] : []),
  ];
  return `${MESSAGE_LAYOUT.BULLET} ${parts.join(MESSAGE_LAYOUT.SEPARATOR)} (${r.count})`;
};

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
  paragraphs: [severities(d), 'Most frequent:', ...d.topRules.map(ruleLine)],
  ...(d.url && { action: { label: 'Open the alert queue', url: d.url } }),
  footnote:
    'These alerts were grouped because many came in at once. Critical alerts are always sent on their own. The threshold is in Settings → Alerts.',
});
