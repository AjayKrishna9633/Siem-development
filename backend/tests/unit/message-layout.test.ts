import { describe, expect, it } from 'vitest';
import {
  capitalize,
  formatUtc,
  trimText,
} from '../../src/infrastructure/services/templates/format.ts';
import {
  alertEmail,
  alertSubject,
  alertTelegramText,
} from '../../src/infrastructure/services/templates/alert-message.ts';
import { digestTelegramText } from '../../src/infrastructure/services/templates/digest-message.ts';
import { SEVERITY_MARKERS } from '../../src/domain/constants/message-layout.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import type {
  IAlertDigest,
  IAlertNotice,
} from '../../src/application/types/use-case/alert-settings.types.ts';

describe('formatUtc', () => {
  it('shows a stored time to the minute, in UTC', () => {
    expect(formatUtc('2026-12-12T09:00:00.000000Z')).toBe('2026-12-12 09:00 UTC');
    expect(formatUtc('2026-12-12T23:59:59.999Z')).toBe('2026-12-12 23:59 UTC');
  });

  it('converts a time that has an offset', () => {
    expect(formatUtc('2026-12-12T10:30:00+01:00')).toBe('2026-12-12 09:30 UTC');
  });

  it('shows anything that is not a time as it came', () => {
    expect(formatUtc('yesterday')).toBe('yesterday');
    expect(formatUtc('')).toBe('');
  });
});

describe('trimText', () => {
  it('leaves short text alone, including text exactly at the limit', () => {
    expect(trimText('abc', 5)).toBe('abc');
    expect(trimText('abcde', 5)).toBe('abcde');
  });

  it('cuts longer text to the limit, ending with an ellipsis', () => {
    expect(trimText('abcdefgh', 5)).toBe('abcd…');
    expect(trimText('abcdefgh', 5)).toHaveLength(5);
  });

  it('does not leave a space before the ellipsis', () => {
    expect(trimText('abc defgh', 5)).toBe('abc…');
  });

  it('defaults to 200 characters', () => {
    expect(trimText('x'.repeat(500))).toHaveLength(200);
  });
});

describe('capitalize', () => {
  it('raises the first letter only', () => {
    expect(capitalize('escalated to Tier 2 by Alice')).toBe('Escalated to Tier 2 by Alice');
    expect(capitalize('')).toBe('');
  });
});

const notice = (patch: Partial<IAlertNotice> = {}): IAlertNotice => ({
  alertId: 'a1',
  event: 'created',
  context: null,
  severity: AlertSeverity.HIGH,
  ruleId: '5712',
  ruleName: null,
  groupKey: null,
  ruleLevel: 12,
  ruleDescription: 'sshd: brute force',
  agentId: '001',
  agentName: 'web-01',
  count: 7,
  firstSeen: '2026-12-12T09:00:00.000000Z',
  mitreIds: ['T1110'],
  url: 'https://siem.test/alerts?alert=a1',
  ...patch,
});

describe("a SIEMple rule's alert", () => {
  const RULE_UUID = '00000000-0000-4000-8000-000000000042';
  const byRule = (patch: Partial<IAlertNotice> = {}) =>
    notice({
      ruleId: RULE_UUID,
      ruleName: 'SSH password guessing',
      ruleLevel: null,
      ruleDescription: 'Many failed SSH logins from one address',
      agentId: null,
      agentName: null,
      groupKey: '203.0.113.7',
      ...patch,
    });

  it('goes by its name and what it matched on, on Telegram', () => {
    expect(alertTelegramText(byRule(), false)).toBe(
      [
        '🟠 HIGH · New alert',
        'Many failed SSH logins from one address',
        '',
        'Rule: SSH password guessing',
        'Matched on: 203.0.113.7',
        'Events: 7 · first seen 2026-12-12 09:00 UTC',
        'MITRE ATT&CK: T1110',
        '',
        'Open: https://siem.test/alerts?alert=a1',
      ].join('\n'),
    );
  });

  it('shows the agent too when there is one, but not twice', () => {
    const onAgent = { agentId: '001', agentName: 'web-01' };
    const both = alertTelegramText(byRule(onAgent), false);
    expect(both).toContain('Agent: web-01 (001)\nMatched on: 203.0.113.7');
    const same = alertTelegramText(byRule({ ...onAgent, groupKey: '001' }), false);
    expect(same).toContain('Agent: web-01 (001)');
    expect(same).not.toContain('Matched on');
  });

  it('says it in the email subject and body', () => {
    expect(alertSubject(byRule(), false)).toBe(
      'SIEMple: high alert, SSH password guessing for 203.0.113.7',
    );
    expect(alertEmail(byRule(), false).paragraphs.slice(0, 2)).toEqual([
      'Rule: SSH password guessing',
      'Matched on: 203.0.113.7',
    ]);
    expect(alertEmail(byRule({ ruleDescription: null }), false).heading).toBe(
      'SSH password guessing',
    );
  });

  it('never shows the rule id or an empty level', () => {
    for (const event of ['created', 'escalated', 'closed'] as const) {
      const n = byRule({ event, ruleDescription: null });
      const text = [
        alertSubject(n, false),
        alertTelegramText(n, false),
        JSON.stringify(alertEmail(n, false)),
      ].join('\n');
      expect(text).not.toContain(RULE_UUID);
      expect(text).not.toMatch(/null|level|no agent/);
    }
  });
});

describe('a new alert on Telegram', () => {
  it('leads with the severity, then what happened, then the facts, then the link', () => {
    expect(alertTelegramText(notice(), false)).toBe(
      [
        '🟠 HIGH · New alert',
        'sshd: brute force',
        '',
        'Rule 5712 · level 12',
        'Agent: web-01 (001)',
        'Events: 7 · first seen 2026-12-12 09:00 UTC',
        'MITRE ATT&CK: T1110',
        '',
        'Open: https://siem.test/alerts?alert=a1',
      ].join('\n'),
    );
  });

  it.each([
    [AlertSeverity.CRITICAL, '🔴 CRITICAL'],
    [AlertSeverity.HIGH, '🟠 HIGH'],
    [AlertSeverity.MEDIUM, '🟡 MEDIUM'],
    [AlertSeverity.LOW, '🔵 LOW'],
  ])('marks %s alerts so they can be told apart in a preview', (severity, expected) => {
    expect(alertTelegramText(notice({ severity }), false).split('\n')[0]).toBe(
      `${expected} · New alert`,
    );
  });

  it('has a marker for every severity, all different', () => {
    const markers = Object.values(SEVERITY_MARKERS);
    expect(markers).toHaveLength(4);
    expect(new Set(markers).size).toBe(4);
  });

  it('leaves out a line it has nothing for', () => {
    const text = alertTelegramText(
      notice({ ruleDescription: null, mitreIds: [], url: null, agentName: null }),
      false,
    );
    expect(text).not.toContain('MITRE');
    expect(text).not.toContain('Open:');
    expect(text.split('\n')[1]).toBe('');
    expect(text).toContain('Agent: 001');
  });

  it('keeps a long description from pushing the facts away', () => {
    const text = alertTelegramText(notice({ ruleDescription: 'x'.repeat(5000) }), false);
    const second = text.split('\n')[1]!;
    expect(second).toHaveLength(200);
    expect(second.endsWith('…')).toBe(true);
    expect(text.length).toBeLessThan(600);
  });

  it('shows markup in a description as it is, since there is no formatting to confuse it', () => {
    expect(
      alertTelegramText(notice({ ruleDescription: '<b>a</b> *b* _c_ [d](e)' }), false),
    ).toContain('\n<b>a</b> *b* _c_ [d](e)\n');
  });

  it('falls back to the stored text for a time it cannot read', () => {
    expect(alertTelegramText(notice({ firstSeen: 'soon' }), false)).toContain('first seen soon');
  });

  it('puts the late line under the header, before the description', () => {
    const lines = alertTelegramText(
      notice({
        context: { actorName: null, assigneeName: null, status: null, resent: true },
      }),
      false,
    ).split('\n');
    expect(lines.slice(0, 3)).toEqual([
      '🟠 HIGH · New alert',
      'Sent late: it could not be delivered when it was raised.',
      'sshd: brute force',
    ]);
  });

  it('keeps the test message recognisable in a shared chat', () => {
    expect(alertTelegramText(notice(), true)).toBe(
      '✓ SIEMple test notification: alerts will arrive in this chat.\n\nOpen: https://siem.test/alerts?alert=a1',
    );
    expect(alertTelegramText(notice({ url: null }), true)).toBe(
      '✓ SIEMple test notification: alerts will arrive in this chat.',
    );
  });
});

describe('a new alert by email', () => {
  it('has the description as its heading, and does not repeat it below', () => {
    const email = alertEmail(notice(), false);
    expect(email.heading).toBe('sshd: brute force');
    expect(email.paragraphs.join('\n')).not.toContain('sshd: brute force');
    expect(email.paragraphs[0]).toBe('Rule 5712 (level 12)');
  });

  it('falls back to the rule as its heading when there is no description', () => {
    const email = alertEmail(notice({ ruleDescription: null }), false);
    expect(email.heading).toBe('Rule 5712');
    expect(email.paragraphs[0]).toBe('Rule 5712 (level 12)');
  });

  it('shows the first-seen time as UTC to the minute', () => {
    expect(alertEmail(notice(), false).paragraphs.join('\n')).toContain(
      'First seen: 2026-12-12 09:00 UTC.',
    );
  });
});

describe('a digest on Telegram', () => {
  const digest = (patch: Partial<IAlertDigest> = {}): IAlertDigest => ({
    channel: 'telegram',
    count: 3,
    bySeverity: [{ severity: AlertSeverity.HIGH, count: 3 }],
    topRules: [
      { ruleId: '5712', ruleDescription: 'sshd', alerts: 3, agents: 1, agentName: 'web-01' },
    ],
    url: 'https://siem.test/alerts',
    ...patch,
  });

  it('lays out the count, the severities, the top rules and the link', () => {
    expect(digestTelegramText(digest())).toBe(
      [
        '3 more alerts during a burst',
        '3 high',
        '',
        'Most frequent',
        '• Rule 5712 · sshd · web-01 (3 alerts)',
        '',
        'Open: https://siem.test/alerts',
      ].join('\n'),
    );
  });

  it("drops the description's own full stop, so nothing reads 'system. · host'", () => {
    const text = digestTelegramText(
      digest({
        topRules: [
          {
            ruleId: '9',
            ruleDescription: 'Something happened.',
            alerts: 1,
            agents: 1,
            agentName: 'a-1',
          },
        ],
      }),
    );
    expect(text).toContain('• Rule 9 · Something happened · a-1');
  });

  it('shortens a long rule description, and leaves out what is missing', () => {
    const text = digestTelegramText(
      digest({
        topRules: [
          { ruleId: '1', ruleDescription: 'y'.repeat(300), alerts: 2, agents: 2, agentName: null },
          { ruleId: '2', ruleDescription: null, alerts: 1, agents: 1, agentName: 'db-01' },
        ],
        url: null,
      }),
    );
    const [long, short] = text.split('\n').slice(4, 6);
    expect(long).toContain(`${'y'.repeat(79)}…`);
    expect(long).not.toContain('y'.repeat(80));
    expect(long).toMatch(/2 alerts on 2 agents$/);
    expect(long).toContain('…');
    expect(short).toBe('• Rule 2 · db-01');
    expect(text).not.toContain('Open:');
  });
});
