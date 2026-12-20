import type { IAlertNotice } from '../../../application/types/use-case/alert-settings.types.ts';
import type { ISecurityEmailInput } from './security-email.ts';
import { LIFECYCLE_PHRASES } from '../../../domain/constants/alerts.ts';
import { AlertStatus } from '../../../domain/enums/AlertStatus.ts';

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

export const alertSubject = (n: IAlertNotice, test: boolean): string =>
  test
    ? 'SIEMple: test alert notification'
    : n.event === 'created'
      ? `SIEMple: ${n.severity} alert, rule ${n.ruleId} on ${agentText(n)}`
      : `SIEMple: ${n.severity} alert ${happened(n)}, rule ${n.ruleId} on ${agentText(n)}`;

const LATE = 'Sent late: it could not be delivered when it was raised.';

const lines = (n: IAlertNotice): string[] => [
  `Rule ${n.ruleId} (level ${n.ruleLevel}): ${n.ruleDescription ?? 'no description'}`,
  `Agent: ${agentText(n)}`,
  `First seen: ${n.firstSeen}. Events so far: ${n.count}.`,
  ...(n.mitreIds.length ? [`MITRE ATT&CK: ${n.mitreIds.join(', ')}`] : []),
  ...(n.context?.resent ? [LATE] : []),
];

export const alertTelegramText = (n: IAlertNotice, test: boolean): string =>
  [
    test
      ? 'SIEMple test notification: alerts will arrive in this chat.'
      : `SIEMple: ${headline(n)}`,
    ...(test ? [] : lines(n)),
    ...(n.url ? [`Open: ${n.url}`] : []),
  ].join('\n');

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
        heading: n.ruleDescription ?? `Rule ${n.ruleId}`,
        paragraphs: lines(n),
        ...(n.url && { action: { label: 'Open the alert', url: n.url } }),
        footnote:
          n.event === 'created'
            ? 'You get this because your address is on the alert recipient list in SIEMple. Repeats of this alert are grouped and not emailed again.'
            : 'You get this because your address is on the alert recipient list in SIEMple. Which updates are sent is set in Settings → Alerts.',
      };
