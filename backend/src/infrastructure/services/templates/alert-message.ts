import type { IAlertNotice } from '../../../application/types/use-case/alert-settings.types.ts';
import { LIFECYCLE_PHRASES } from '../../../domain/constants/alerts.ts';
import { AlertStatus } from '../../../domain/enums/AlertStatus.ts';
import { MESSAGE_LAYOUT, SEVERITY_MARKERS } from '../../../domain/constants/message-layout.ts';
import { alertRuleLabel } from '../../../domain/policies/alert-label.policy.ts';
import { capitalize, formatUtc, trimText } from './format.ts';
import type { ISecurityEmailInput } from './security-email.types.ts';

// What happened to the alert, e.g. "escalated to Tier 2 by Alice". Empty for a new alert.
const happened = (n: IAlertNotice): string => {
  const by = n.context?.actorName ? ` by ${n.context.actorName}` : '';
  switch (n.event) {
    case 'created':
      return '';
    case 'escalated':
      return `${LIFECYCLE_PHRASES.escalated}${by}`;
    case 'reopened':
      return `${LIFECYCLE_PHRASES.reopened}${by}`;
    case 'assigned':
      return `assigned to ${n.context?.assigneeName ?? 'someone'}${by}`;
    case 'closed': {
      const how =
        n.context?.status === AlertStatus.RESOLVED
          ? LIFECYCLE_PHRASES.closedResolved
          : n.context?.status === AlertStatus.FALSE_POSITIVE
            ? LIFECYCLE_PHRASES.closedFalsePositive
            : LIFECYCLE_PHRASES.closed;
      return `${how}${by}`;
    }
  }
};

const headline = (n: IAlertNotice): string =>
  n.event === 'created'
    ? `new ${n.severity.toUpperCase()} alert`
    : `${n.severity.toUpperCase()} alert ${happened(n)}`;

const agentText = (n: IAlertNotice): string =>
  n.agentName ? `${n.agentName}${n.agentId ? ` (${n.agentId})` : ''}` : (n.agentId ?? 'no agent');

const isOnAgent = (n: IAlertNotice): boolean => n.agentId !== null || n.agentName !== null;

// "rule 5712 on web-01 (001)", "SSH password guessing for 203.0.113.7"
const ruleAndPlace = (n: IAlertNotice): string => {
  const place = isOnAgent(n) || n.groupKey === null ? `on ${agentText(n)}` : `for ${n.groupKey}`;
  return `${n.ruleName ?? `rule ${n.ruleId}`} ${place}`;
};

// Its agent, and what a SIEMple rule grouped on unless that is the agent itself.
const placeLines = (n: IAlertNotice): string[] => [
  ...(isOnAgent(n) || n.groupKey === null ? [`Agent: ${agentText(n)}`] : []),
  ...(n.groupKey !== null && n.groupKey !== n.agentId ? [`Matched on: ${n.groupKey}`] : []),
];

const ruleLine = (n: IAlertNotice): string =>
  n.ruleName === null ? alertRuleLabel(n) : `Rule: ${n.ruleName}`;

export const alertSubject = (n: IAlertNotice, test: boolean): string =>
  test
    ? 'SIEMple: test alert notification'
    : n.event === 'created'
      ? `SIEMple: ${n.severity} alert, ${ruleAndPlace(n)}`
      : `SIEMple: ${n.severity} alert ${happened(n)}, ${ruleAndPlace(n)}`;

const LATE = 'Sent late: it could not be delivered when it was raised.';

const lines = (n: IAlertNotice): string[] => [
  // The description is the email's heading already; repeating it here only adds noise.
  n.ruleLevel === null ? ruleLine(n) : `${ruleLine(n)} (level ${n.ruleLevel})`,
  ...placeLines(n),
  `First seen: ${formatUtc(n.firstSeen)}. Events so far: ${n.count}.`,
  ...(n.mitreIds.length ? [`MITRE ATT&CK: ${n.mitreIds.join(', ')}`] : []),
  ...(n.context?.resent ? [LATE] : []),
];

// Severity first, so it shows in the notification preview; then what happened, then the facts.
//   🟠 HIGH · New alert
//   sshd: brute force
//
//   Rule 5712 · level 12
//   Agent: web-01 (001)
//   Events: 7 · first seen 2026-12-12 09:00 UTC
const telegramHeader = (n: IAlertNotice): string =>
  [
    SEVERITY_MARKERS[n.severity],
    [
      n.severity.toUpperCase(),
      n.event === 'created' ? MESSAGE_LAYOUT.NEW_ALERT : capitalize(happened(n)),
    ].join(MESSAGE_LAYOUT.SEPARATOR),
  ].join(' ');

export const alertTelegramText = (n: IAlertNotice, test: boolean): string => {
  const link = n.url ? ['', `Open: ${n.url}`] : [];
  if (test) {
    return [
      `${MESSAGE_LAYOUT.OK} SIEMple test notification: alerts will arrive in this chat.`,
      ...link,
    ].join('\n');
  }
  const sep = MESSAGE_LAYOUT.SEPARATOR;
  return [
    telegramHeader(n),
    ...(n.context?.resent ? [LATE] : []),
    ...(n.ruleDescription ? [trimText(n.ruleDescription)] : []),
    '',
    n.ruleLevel === null ? ruleLine(n) : `${ruleLine(n)}${sep}level ${n.ruleLevel}`,
    ...placeLines(n),
    `Events: ${n.count}${sep}first seen ${formatUtc(n.firstSeen)}`,
    ...(n.mitreIds.length ? [`MITRE ATT&CK: ${n.mitreIds.join(', ')}`] : []),
    ...link,
  ].join('\n');
};

// Rendered with the security email template, which escapes every value.
export const alertEmail = (n: IAlertNotice, test: boolean): ISecurityEmailInput =>
  test
    ? {
        eyebrow: 'Test notification',
        heading: 'Alert notifications reach this address',
        paragraphs: [
          'An administrator sent this test from Settings → Alerts. New high and critical alerts will be emailed here.',
        ],
        ...(n.url && { action: { label: 'Open the alert queue', url: n.url } }),
        footnote: 'You get this because your address is on the alert recipient list in SIEMple.',
      }
    : {
        eyebrow: n.event === 'created' ? `New ${n.severity} alert` : `Alert ${happened(n)}`,
        heading: n.ruleDescription ?? alertRuleLabel(n),
        paragraphs: lines(n),
        ...(n.url && { action: { label: 'Open the alert', url: n.url } }),
        footnote:
          n.event === 'created'
            ? 'You get this because your address is on the alert recipient list in SIEMple. Repeats of this alert are grouped and not emailed again.'
            : 'You get this because your address is on the alert recipient list in SIEMple. Which updates are sent is set in Settings → Alerts.',
      };
