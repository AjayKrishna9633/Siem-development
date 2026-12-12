import type { IAlertNotice } from '../../../application/types/use-case/alert-settings.types.ts';
import type { ISecurityEmailInput } from './security-email.ts';

const agentText = (n: IAlertNotice): string =>
  n.agentName ? `${n.agentName}${n.agentId ? ` (${n.agentId})` : ''}` : (n.agentId ?? 'no agent');

export const alertSubject = (n: IAlertNotice, test: boolean): string =>
  test
    ? 'SIEMple: test alert notification'
    : `SIEMple: ${n.severity} alert, rule ${n.ruleId} on ${agentText(n)}`;

const lines = (n: IAlertNotice): string[] => [
  `Rule ${n.ruleId} (level ${n.ruleLevel}): ${n.ruleDescription ?? 'no description'}`,
  `Agent: ${agentText(n)}`,
  `First seen: ${n.firstSeen}. Events so far: ${n.count}.`,
  ...(n.mitreIds.length ? [`MITRE ATT&CK: ${n.mitreIds.join(', ')}`] : []),
];

export const alertTelegramText = (n: IAlertNotice, test: boolean): string =>
  [
    test
      ? 'SIEMple test notification: alerts will arrive in this chat.'
      : `SIEMple: new ${n.severity.toUpperCase()} alert`,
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
        eyebrow: `New ${n.severity} alert`,
        heading: n.ruleDescription ?? `Rule ${n.ruleId}`,
        paragraphs: lines(n),
        ...(n.url && { action: { label: 'Open the alert', url: n.url } }),
        footnote:
          'You get this because your address is on the alert recipient list in SIEMple. Repeats of this alert are grouped and not emailed again.',
      };
