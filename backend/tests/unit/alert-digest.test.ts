import { describe, expect, it } from 'vitest';
import 'reflect-metadata';
import { shouldHoldForDigest } from '../../src/domain/policies/alert-notification.policy.ts';
import { buildAlertDigest } from '../../src/application/use-cases/alerts/alert-digest.ts';
import {
  digestEmail,
  digestSubject,
  digestTelegramText,
} from '../../src/infrastructure/services/templates/digest-message.ts';
import { DeliverAlertNotificationsUseCase } from '../../src/application/use-cases/alerts/deliver-alert-notifications.usecase.ts';
import { TelegramError } from '../../src/domain/errors/TelegramError.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import type {
  IAlertDigest,
  IAlertNotice,
  IDueAlertNotification,
} from '../../src/application/types/use-case/alert-settings.types.ts';
import type { AlertChannel, IAlertSettings } from '../../src/domain/types/alert.types.ts';

describe('shouldHoldForDigest', () => {
  const base = { enabled: true, severity: AlertSeverity.HIGH, queuedRecently: 5, threshold: 5 };

  it('lets the first alerts of a burst through, and holds the rest', () => {
    expect(shouldHoldForDigest({ ...base, queuedRecently: 4 })).toBe(false);
    expect(shouldHoldForDigest({ ...base, queuedRecently: 5 })).toBe(true);
    expect(shouldHoldForDigest({ ...base, queuedRecently: 40 })).toBe(true);
  });

  it('never holds a critical alert', () => {
    expect(shouldHoldForDigest({ ...base, severity: AlertSeverity.CRITICAL })).toBe(false);
  });

  it('holds high, medium and low alike', () => {
    for (const severity of [AlertSeverity.HIGH, AlertSeverity.MEDIUM, AlertSeverity.LOW]) {
      expect(shouldHoldForDigest({ ...base, severity })).toBe(true);
    }
  });

  it('holds nothing with the setting off, and follows the threshold', () => {
    expect(shouldHoldForDigest({ ...base, enabled: false, queuedRecently: 99 })).toBe(false);
    expect(shouldHoldForDigest({ ...base, threshold: 2, queuedRecently: 2 })).toBe(true);
    expect(shouldHoldForDigest({ ...base, threshold: 50, queuedRecently: 49 })).toBe(false);
  });
});

const notice = (patch: Partial<IAlertNotice> = {}): Omit<IAlertNotice, 'url'> => ({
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
  ...patch,
});

const RULE_UUID = '00000000-0000-4000-8000-000000000042';

describe('buildAlertDigest', () => {
  it('counts by severity, most serious first, leaving out the empty ones', () => {
    const digest = buildAlertDigest(
      'telegram',
      [
        notice({ severity: AlertSeverity.MEDIUM }),
        notice({ severity: AlertSeverity.HIGH }),
        notice({ severity: AlertSeverity.HIGH }),
      ],
      null,
    );
    expect(digest.count).toBe(3);
    expect(digest.bySeverity).toEqual([
      { severity: 'high', count: 2 },
      { severity: 'medium', count: 1 },
    ]);
  });

  it('lists the most frequent rules, at most five', () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      notice({ ruleId: `r${i}`, agentId: `00${i}`, agentName: `host-${i}` }),
    );
    const repeated = [notice({ ruleId: 'r0' }), notice({ ruleId: 'r0' }), notice({ ruleId: 'r0' })];
    const digest = buildAlertDigest('email', [...many, ...repeated], 'https://siem.test/alerts');
    expect(digest.topRules).toHaveLength(5);
    expect(digest.topRules[0]).toMatchObject({ ruleId: 'r0', alerts: 4, agents: 2 });
    expect(digest.url).toBe('https://siem.test/alerts');
  });

  it('counts one rule on many agents as one rule, with how many agents', () => {
    const digest = buildAlertDigest(
      'telegram',
      Array.from({ length: 9 }, (_, i) => notice({ agentId: `80${i}`, agentName: `host-80${i}` })),
      null,
    );
    expect(digest.topRules).toEqual([
      {
        ruleId: '5712',
        ruleDescription: 'sshd: brute force',
        alerts: 9,
        agents: 9,
        agentName: null,
      },
    ]);
  });

  it("keeps the agent's name when a rule fired on just one", () => {
    const digest = buildAlertDigest('telegram', [notice(), notice(), notice()], null);
    expect(digest.topRules).toEqual([
      {
        ruleId: '5712',
        ruleDescription: 'sshd: brute force',
        alerts: 3,
        agents: 1,
        agentName: 'web-01',
      },
    ]);
  });

  it('names a SIEMple rule, and does not count a missing agent as one', () => {
    const rule = { ruleId: RULE_UUID, ruleName: 'SSH password guessing', ruleLevel: null };
    const nowhere = notice({ ...rule, agentId: null, agentName: null, groupKey: '203.0.113.7' });
    const alone = buildAlertDigest('telegram', [nowhere, nowhere], null);
    expect(alone.topRules[0]).toMatchObject({ alerts: 2, agents: 0, agentName: null });
    expect(digestTelegramText(alone)).toContain(
      '• SSH password guessing · sshd: brute force · 2 alerts',
    );
    expect(digestTelegramText(alone)).not.toContain(RULE_UUID);

    // One of the two is on no agent, so naming web-01 for both would be wrong.
    const mixed = buildAlertDigest('telegram', [notice(rule), nowhere], null);
    expect(mixed.topRules[0]).toMatchObject({ alerts: 2, agents: 1, agentName: null });
  });

  it('sorts by how many alerts, then by rule', () => {
    const digest = buildAlertDigest(
      'email',
      [
        notice({ ruleId: 'b' }),
        notice({ ruleId: 'a' }),
        notice({ ruleId: 'c' }),
        notice({ ruleId: 'c' }),
      ],
      null,
    );
    expect(digest.topRules.map((r) => r.ruleId)).toEqual(['c', 'a', 'b']);
  });
});

describe('digest wording', () => {
  const digest: IAlertDigest = {
    channel: 'telegram',
    count: 14,
    bySeverity: [
      { severity: AlertSeverity.HIGH, count: 9 },
      { severity: AlertSeverity.MEDIUM, count: 5 },
    ],
    topRules: [
      {
        ruleId: '5712',
        ruleDescription: 'sshd: brute force.',
        alerts: 6,
        agents: 6,
        agentName: null,
      },
      { ruleId: '550', ruleDescription: null, alerts: 2, agents: 1, agentName: null },
    ],
    url: 'https://siem.test/alerts',
  };

  it('says how many, by severity, which rules, and where to look, on Telegram', () => {
    const text = digestTelegramText(digest);
    expect(text.split('\n').slice(0, 2)).toEqual([
      '14 more alerts during a burst',
      '9 high · 5 medium',
    ]);
    expect(text).toContain('Most frequent');
    expect(text).toContain('• Rule 5712 · sshd: brute force · 6 alerts on 6 agents');
    expect(text).toContain('• Rule 550 · 2 alerts');
    expect(text).toContain('Open: https://siem.test/alerts');
  });

  it('says it by email, with a link and why it was grouped', () => {
    expect(digestSubject(digest)).toBe('SIEMple: 14 more alerts came in during a burst');
    const email = digestEmail(digest);
    expect(email.eyebrow).toBe('Alert digest');
    expect(email.paragraphs).toContain('9 high, 5 medium');
    // No stray "system., on host": the description's own full stop is dropped.
    expect(email.paragraphs).toContain('Rule 5712 · sshd: brute force · 6 alerts on 6 agents');
    expect(email.paragraphs.join(' ')).not.toMatch(/\.[ ,·]/);
    expect(email.action?.url).toBe('https://siem.test/alerts');
    expect(email.footnote).toMatch(/Critical alerts are always sent on their own/);
  });

  it('says "alert" for one, and leaves out the link when there is none', () => {
    const one = { ...digest, count: 1, bySeverity: [digest.bySeverity[0]!], url: null };
    expect(digestTelegramText(one).split('\n')[0]).toBe('1 more alert during a burst');
    expect(digestTelegramText(one)).not.toContain('Open:');
    expect(digestEmail(one).action).toBeUndefined();
  });
});

const NOW = new Date('2026-12-01T10:00:00Z');

const due = (id: string, channel: AlertChannel, attempts = 1): IDueAlertNotification => ({
  id,
  channel,
  attempts,
  createdAt: new Date(NOW.getTime() - 3 * 60_000),
  notice: { ...notice({ alertId: `alert-${id}` }), url: undefined } as never,
});

interface IHarness {
  held: IDueAlertNotification[];
  normal: IDueAlertNotification[];
  digestsSent: IAlertDigest[];
  sentIndividually: string[];
  failWith: Error | null;
  telegram: boolean;
  email: boolean;
}

const harness = (init: Partial<IHarness> = {}) => {
  const h: IHarness = {
    held: [],
    normal: [],
    digestsSent: [],
    sentIndividually: [],
    failWith: null,
    telegram: true,
    email: true,
    ...init,
  };
  const calls = {
    sentMany: [] as string[][],
    sent: [] as string[],
    retry: [] as string[],
    failed: [] as string[],
    deferred: [] as string[],
  };
  const outbox = {
    claimDue: async (_l: number, _m: number, digest = false) => (digest ? h.held : h.normal),
    markSent: async (id: string) => void calls.sent.push(id),
    markSentMany: async (ids: readonly string[]) => void calls.sentMany.push([...ids]),
    markRetry: async (id: string) => void calls.retry.push(id),
    markFailed: async (id: string) => void calls.failed.push(id),
    defer: async (id: string) => void calls.deferred.push(id),
  };
  const settings = (): IAlertSettings =>
    ({
      emailEnabled: h.email,
      emailRecipients: h.email ? ['a@example.com'] : [],
      telegramEnabled: h.telegram,
      telegramChatId: '-1',
      telegramTokenSet: h.telegram,
    }) as IAlertSettings;
  const logger = { child: () => logger, info() {}, warn() {}, error() {} };
  const useCase = new DeliverAlertNotificationsUseCase(
    outbox as never,
    { get: async () => settings() } as never,
    { get: async () => ({ baseUrl: 'https://siem.test' }) } as never,
    {
      send: async (_c: AlertChannel, n: IAlertNotice) => {
        if (h.failWith) throw h.failWith;
        h.sentIndividually.push(n.alertId);
      },
      sendDigest: async (_c: AlertChannel, d: IAlertDigest) => {
        if (h.failWith) throw h.failWith;
        h.digestsSent.push(d);
      },
    } as never,
    { now: () => NOW },
    logger as never,
  );
  return { h, calls, run: () => useCase.execute() };
};

describe('delivering held notifications', () => {
  it('sends one digest per channel for all its held rows, and marks them all sent', async () => {
    const t = harness({
      held: [
        due('1', 'telegram', 0),
        due('2', 'telegram', 0),
        due('3', 'telegram', 0),
        due('4', 'email', 0),
      ],
    });
    expect(await t.run()).toEqual({ claimed: 4, sent: 4, retrying: 0, failed: 0 });
    expect(t.h.digestsSent.map((d) => [d.channel, d.count])).toEqual([
      ['email', 1],
      ['telegram', 3],
    ]);
    expect(t.calls.sentMany).toEqual([['4'], ['1', '2', '3']]);
    expect(t.h.digestsSent[1]?.url).toBe('https://siem.test/alerts');
  });

  it('still sends the ordinary notifications on their own', async () => {
    const t = harness({ normal: [due('9', 'telegram')], held: [due('1', 'telegram', 0)] });
    await t.run();
    expect(t.h.sentIndividually).toEqual(['alert-9']);
    expect(t.h.digestsSent).toHaveLength(1);
  });

  it('retries every notification in a digest that could not be sent', async () => {
    const t = harness({
      held: [due('1', 'telegram'), due('2', 'telegram')],
      failWith: new Error('Telegram could not be reached'),
    });
    expect(await t.run()).toMatchObject({ retrying: 2, failed: 0, sent: 0 });
    expect(t.calls.retry).toEqual(['1', '2']);
    expect(t.calls.sentMany).toEqual([]);
  });

  it('gives up on them together when their retries are used up', async () => {
    const t = harness({
      held: [due('1', 'telegram', 4), due('2', 'telegram', 4)],
      failWith: new Error('Telegram could not be reached'),
    });
    expect(await t.run()).toMatchObject({ failed: 2 });
  });

  it('puts them all back when Telegram says to slow down', async () => {
    const t = harness({
      held: [due('1', 'telegram'), due('2', 'telegram')],
      failWith: new TelegramError('Telegram refused the message (HTTP 429)', 429, 30),
    });
    expect(await t.run()).toMatchObject({ retrying: 2, failed: 0 });
    expect(t.calls.deferred).toEqual(['1', '2']);
  });

  it('fails them when their channel was turned off', async () => {
    const t = harness({ held: [due('1', 'telegram'), due('2', 'telegram')], telegram: false });
    expect(await t.run()).toMatchObject({ failed: 2 });
    expect(t.h.digestsSent).toEqual([]);
  });

  it('does nothing when nothing is due', async () => {
    expect(await harness().run()).toEqual({ claimed: 0, sent: 0, retrying: 0, failed: 0 });
  });
});
