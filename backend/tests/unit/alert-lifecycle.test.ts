import { describe, expect, it } from 'vitest';
import {
  isLifecycleNotified,
  statusChangeEvent,
} from '../../src/domain/policies/alert-notification.policy.ts';
import {
  alertEmail,
  alertSubject,
  alertTelegramText,
} from '../../src/infrastructure/services/templates/alert-message.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import { AlertStatus } from '../../src/domain/enums/AlertStatus.ts';
import type { IAlertNotice } from '../../src/application/types/use-case/alert-settings.types.ts';
import type { AlertLifecycleEvent, IAlertSettings } from '../../src/domain/types/alert.types.ts';

const settings = (events: AlertLifecycleEvent[], min = AlertSeverity.HIGH): IAlertSettings => ({
  minLevel: 10,
  groupWindowMinutes: 15,
  notifyCooldownMinutes: 30,
  notifyMinSeverity: min,
  notifyEvents: events,
  notifyChannelFailures: true,
  notifyDigest: true,
  digestThreshold: 5,
  emailEnabled: true,
  emailRecipients: ['a@example.com'],
  telegramEnabled: false,
  telegramChatId: null,
  telegramTokenSet: false,
  telegramBotUsername: null,
  version: 1,
  updatedBy: null,
  updatedAt: new Date('2026-12-01T10:00:00Z'),
});

describe('statusChangeEvent', () => {
  it('is a close when an alert moves into a closed status', () => {
    expect(statusChangeEvent(AlertStatus.NEW, AlertStatus.RESOLVED)).toBe('closed');
    expect(statusChangeEvent(AlertStatus.INVESTIGATING, AlertStatus.FALSE_POSITIVE)).toBe('closed');
  });

  it('is a reopen when it leaves a closed status', () => {
    expect(statusChangeEvent(AlertStatus.RESOLVED, AlertStatus.INVESTIGATING)).toBe('reopened');
  });

  it('is nothing for a move between open statuses', () => {
    expect(statusChangeEvent(AlertStatus.NEW, AlertStatus.ACKNOWLEDGED)).toBeNull();
    expect(statusChangeEvent(AlertStatus.ACKNOWLEDGED, AlertStatus.INVESTIGATING)).toBeNull();
  });
});

describe('isLifecycleNotified', () => {
  it('needs the event to be switched on', () => {
    expect(isLifecycleNotified('closed', AlertSeverity.CRITICAL, settings(['escalated']))).toBe(
      false,
    );
    expect(isLifecycleNotified('closed', AlertSeverity.CRITICAL, settings(['closed']))).toBe(true);
  });

  it('announces an escalation whatever the severity', () => {
    expect(isLifecycleNotified('escalated', AlertSeverity.LOW, settings(['escalated']))).toBe(true);
  });

  it('holds the other events to "Notify from"', () => {
    const s = settings(['reopened', 'assigned', 'closed']);
    expect(isLifecycleNotified('reopened', AlertSeverity.MEDIUM, s)).toBe(false);
    expect(isLifecycleNotified('reopened', AlertSeverity.HIGH, s)).toBe(true);
    expect(
      isLifecycleNotified('assigned', AlertSeverity.LOW, settings(['assigned'], AlertSeverity.LOW)),
    ).toBe(true);
  });
});

const notice = (patch: Partial<IAlertNotice>): IAlertNotice => ({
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
  count: 3,
  firstSeen: '2026-12-12T09:00:00.000000Z',
  mitreIds: [],
  url: 'https://siem.acme.test/alerts?alert=a1',
  ...patch,
});

const ctx = (patch: Partial<NonNullable<IAlertNotice['context']>> = {}) => ({
  actorName: 'Alice',
  assigneeName: null,
  status: null,
  resent: false,
  ...patch,
});

describe('lifecycle message wording', () => {
  it('keeps the new-alert wording', () => {
    expect(alertTelegramText(notice({}), false).split('\n')[0]).toBe('🟠 HIGH · New alert');
    expect(alertSubject(notice({}), false)).toBe('SIEMple: high alert, rule 5712 on web-01 (001)');
  });

  it.each([
    [notice({ event: 'escalated', context: ctx() }), '🟠 HIGH · Escalated to Tier 2 by Alice'],
    [notice({ event: 'reopened', context: ctx() }), '🟠 HIGH · Reopened by Alice'],
    [
      notice({ event: 'assigned', context: ctx({ assigneeName: 'Bob' }) }),
      '🟠 HIGH · Assigned to Bob by Alice',
    ],
    [
      notice({ event: 'closed', context: ctx({ status: 'resolved' }) }),
      '🟠 HIGH · Resolved by Alice',
    ],
    [
      notice({ event: 'closed', context: ctx({ status: 'false_positive' }) }),
      '🟠 HIGH · Closed as a false positive by Alice',
    ],
  ])('says what happened in Telegram: %#', (n, expected) => {
    const text = alertTelegramText(n, false);
    expect(text.split('\n')[0]).toBe(expected);
    expect(text).toContain('Open: https://siem.acme.test/alerts?alert=a1');
  });

  it('leaves out the actor when it is not known', () => {
    expect(alertTelegramText(notice({ event: 'reopened', context: null }), false)).toContain(
      '🟠 HIGH · Reopened\n',
    );
  });

  it('names the event in the email subject, eyebrow and footnote', () => {
    const n = notice({ event: 'escalated', context: ctx() });
    expect(alertSubject(n, false)).toBe(
      'SIEMple: high alert escalated to Tier 2 by Alice, rule 5712 on web-01 (001)',
    );
    const email = alertEmail(n, false);
    expect(email.eyebrow).toBe('Alert escalated to Tier 2 by Alice');
    expect(email.footnote).toMatch(/Settings → Alerts/);
    expect(email.footnote).not.toMatch(/not emailed again/);
  });

  it('keeps the grouping footnote for a new alert', () => {
    expect(alertEmail(notice({}), false).footnote).toMatch(/not emailed again/);
  });

  describe('a notice that is sent late', () => {
    const late = notice({ context: ctx({ actorName: null, resent: true }) });

    it('says so on Telegram and by email, and leaves the rest as it was', () => {
      const text = alertTelegramText(late, false);
      const lines = text.split('\n');
      expect(lines[0]).toBe('🟠 HIGH · New alert');
      expect(lines[1]).toBe('Sent late: it could not be delivered when it was raised.');
      expect(alertEmail(late, false).paragraphs).toContain(
        'Sent late: it could not be delivered when it was raised.',
      );
    });

    it('says nothing of the kind for an ordinary notice', () => {
      expect(alertTelegramText(notice({}), false)).not.toContain('Sent late');
      expect(alertTelegramText(notice({ context: ctx() }), false)).not.toContain('Sent late');
    });
  });
});
