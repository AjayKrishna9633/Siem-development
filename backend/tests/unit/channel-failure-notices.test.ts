import { describe, expect, it } from 'vitest';
import 'reflect-metadata';
import { incidentStep, noticeRoute } from '../../src/domain/policies/alert-notification.policy.ts';
import {
  channelNoticeEmail,
  channelNoticeSubject,
  channelNoticeTelegramText,
} from '../../src/infrastructure/services/templates/channel-notice-message.ts';
import { MonitorChannelHealthUseCase } from '../../src/application/use-cases/alert-settings/monitor-channel-health.usecase.ts';
import { DELIVERY_ERROR_TEXT } from '../../src/domain/constants/delivery-errors.ts';
import type {
  IAlertChannelStateRepository,
  IChannelIncident,
} from '../../src/application/interfaces/repositories/alert-channel-state.repository.interface.ts';
import type { IChannelDeliveryTotals } from '../../src/application/interfaces/repositories/alert-notification.repository.interface.ts';
import type { IChannelCheck } from '../../src/application/interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IChannelNotice } from '../../src/application/types/use-case/alert-settings.types.ts';
import type { AlertChannel, IAlertSettings } from '../../src/domain/types/alert.types.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';

describe('incidentStep', () => {
  const base = { enabled: true, open: false, realDeliveriesFailing: false, failing: false };

  it('opens when real notifications gave up and the channel is failing', () => {
    expect(incidentStep({ ...base, realDeliveriesFailing: true, failing: true })).toBe('open');
  });

  it('does not open for a failed test alone', () => {
    expect(incidentStep({ ...base, failing: true })).toBe('keep');
  });

  it('does not open again when a test went through, though the outbox still shows the failure', () => {
    expect(incidentStep({ ...base, realDeliveriesFailing: true, failing: false })).toBe('keep');
  });

  it('stays open while the channel is failing, and closes when it is not', () => {
    expect(incidentStep({ ...base, open: true, failing: true })).toBe('keep');
    expect(incidentStep({ ...base, open: true, failing: false })).toBe('close');
  });

  it('closes quietly when the channel is turned off, and does nothing for one that never broke', () => {
    expect(incidentStep({ ...base, enabled: false, open: true })).toBe('close');
    expect(incidentStep({ ...base, enabled: false })).toBe('keep');
  });
});

describe('noticeRoute', () => {
  const on = (channel: AlertChannel, failing = false) => ({ channel, enabled: true, failing });

  it('uses the other channel when it is turned on and not failing', () => {
    expect(noticeRoute('telegram', [on('email'), on('telegram', true)], false)).toBe('email');
  });

  it('uses nothing when the other channel is off or failing too', () => {
    expect(noticeRoute('telegram', [on('telegram', true)], false)).toBeNull();
    expect(
      noticeRoute('telegram', [{ channel: 'email', enabled: false, failing: false }], false),
    ).toBeNull();
    expect(noticeRoute('telegram', [on('email', true), on('telegram', true)], false)).toBeNull();
  });

  it('lets a recovery use the recovered channel when there is no other', () => {
    expect(noticeRoute('telegram', [on('telegram')], true)).toBe('telegram');
    expect(noticeRoute('telegram', [on('telegram')], false)).toBeNull();
  });
});

describe('channel notice wording', () => {
  const failing: IChannelNotice = {
    kind: 'failing',
    channel: 'telegram',
    explanation: DELIVERY_ERROR_TEXT.CHAT_NOT_FOUND,
    url: 'https://siem.test/settings/alerts',
  };

  it('says what broke, why, and what to do, on Telegram', () => {
    const text = channelNoticeTelegramText(failing);
    expect(text.split('\n')[0]).toBe('⚠ Telegram alert notifications are not being delivered');
    expect(text).toContain('Cause: Chat not found\n');
    expect(text).toContain('What to do: ');
    expect(text).toContain('Open: https://siem.test/settings/alerts');
  });

  it('says it by email, with a link and how to turn it off', () => {
    expect(channelNoticeSubject(failing)).toBe(
      'SIEMple: Telegram alert notifications are not being delivered',
    );
    const email = channelNoticeEmail(failing);
    expect(email.eyebrow).toBe('Notifications not delivered');
    expect(email.paragraphs.join(' ')).toContain('Cause: Chat not found.');
    expect(email.action?.url).toBe('https://siem.test/settings/alerts');
    expect(email.footnote).toMatch(/Settings → Alerts/);
  });

  it('points at the Delivery panel when the cause is not recognised', () => {
    const text = channelNoticeTelegramText({ ...failing, explanation: null });
    expect(text).toContain('Delivery panel');
    expect(text).not.toContain('Cause:');
  });

  it('says it is back, with no cause', () => {
    const recovered: IChannelNotice = { ...failing, kind: 'recovered', explanation: null };
    expect(channelNoticeTelegramText(recovered).split('\n')[0]).toBe(
      '✓ Telegram alert notifications are being delivered again',
    );
    expect(channelNoticeEmail(recovered).eyebrow).toBe('Notifications recovered');
    expect(channelNoticeTelegramText(recovered)).not.toContain('Cause:');
  });
});

const NOW = new Date('2026-12-01T10:00:00Z');
const at = (iso: string) => new Date(`2026-12-01T${iso}:00Z`);

class FakeState implements IAlertChannelStateRepository {
  rows = new Map<AlertChannel, IChannelIncident>();
  async list() {
    return [...this.rows.values()].map((r) => ({ ...r }));
  }
  async open(channel: AlertChannel) {
    if (this.rows.has(channel)) return false;
    this.rows.set(channel, { channel, failingSince: NOW, noticeSentAt: null });
    return true;
  }
  async claimNotice(channel: AlertChannel) {
    const row = this.rows.get(channel);
    if (!row || row.noticeSentAt) return false;
    row.noticeSentAt = NOW;
    return true;
  }
  async releaseNotice(channel: AlertChannel) {
    const row = this.rows.get(channel);
    if (row) row.noticeSentAt = null;
  }
  async close(channel: AlertChannel) {
    const row = this.rows.get(channel) ?? null;
    this.rows.delete(channel);
    return row;
  }
}

const totals = (channel: AlertChannel, state: 'failing' | 'healthy'): IChannelDeliveryTotals =>
  state === 'failing'
    ? {
        channel,
        sent: 0,
        failed: 1,
        retrying: 0,
        held: 0,
        lastSentAt: null,
        lastFailedAt: at('09:00'),
        lastError: 'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
      }
    : {
        channel,
        sent: 3,
        failed: 0,
        retrying: 0,
        held: 0,
        lastSentAt: at('09:30'),
        lastFailedAt: null,
        lastError: null,
      };

interface IScenario {
  email: boolean;
  telegram: boolean;
  notifyChannelFailures: boolean;
  totals: IChannelDeliveryTotals[];
  checks: IChannelCheck[];
  sendFails: boolean;
}

const harness = (initial: Partial<IScenario> = {}) => {
  const scenario: IScenario = {
    email: true,
    telegram: true,
    notifyChannelFailures: true,
    totals: [totals('email', 'healthy'), totals('telegram', 'failing')],
    checks: [],
    sendFails: false,
    ...initial,
  };
  const state = new FakeState();
  const sent: { via: AlertChannel; notice: IChannelNotice }[] = [];
  const settings = (): IAlertSettings => ({
    minLevel: 10,
    groupWindowMinutes: 15,
    notifyCooldownMinutes: 30,
    notifyMinSeverity: AlertSeverity.HIGH,
    notifyEvents: ['escalated', 'reopened'],
    notifyChannelFailures: scenario.notifyChannelFailures,
    notifyDigest: true,
    digestThreshold: 5,
    emailEnabled: scenario.email,
    emailRecipients: scenario.email ? ['soc@example.com'] : [],
    telegramEnabled: scenario.telegram,
    telegramChatId: '-1001234567890',
    telegramTokenSet: scenario.telegram,
    telegramBotUsername: null,
    version: 1,
    updatedBy: null,
    updatedAt: NOW,
  });
  const logger = { child: () => logger, info() {}, warn() {}, error() {} };
  const monitor = new MonitorChannelHealthUseCase(
    { get: async () => settings() } as never,
    { deliveryTotals: async () => scenario.totals } as never,
    { latestSince: async () => scenario.checks } as never,
    state,
    { get: async () => ({ baseUrl: 'https://siem.test/' }) } as never,
    {
      sendChannelNotice: async (via: AlertChannel, notice: IChannelNotice) => {
        if (scenario.sendFails) throw new Error('mail server down');
        sent.push({ via, notice });
      },
    } as never,
    { now: () => NOW },
    logger as never,
  );
  return { scenario, state, sent, run: () => monitor.execute() };
};

describe('MonitorChannelHealthUseCase', () => {
  it('announces a broken channel once, through the other channel', async () => {
    const h = harness();
    expect(await h.run()).toEqual({ opened: 1, closed: 0, noticesSent: 1 });
    expect(h.sent).toHaveLength(1);
    expect(h.sent[0]).toMatchObject({
      via: 'email',
      notice: {
        kind: 'failing',
        channel: 'telegram',
        url: 'https://siem.test/settings/alerts',
        explanation: { cause: 'Chat not found' },
      },
    });
    expect(await h.run()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
    expect(await h.run()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
    expect(h.sent).toHaveLength(1);
  });

  it('tries again next run when the notice could not be sent', async () => {
    const h = harness({ sendFails: true });
    expect(await h.run()).toMatchObject({ opened: 1, noticesSent: 0 });
    expect((await h.state.list())[0]?.noticeSentAt).toBeNull();
    h.scenario.sendFails = false;
    expect(await h.run()).toMatchObject({ opened: 0, noticesSent: 1 });
    expect(h.sent).toHaveLength(1);
  });

  it('keeps the notice waiting while there is no other channel, and sends it once there is', async () => {
    const h = harness({ email: false, totals: [totals('telegram', 'failing')] });
    expect(await h.run()).toMatchObject({ opened: 1, noticesSent: 0 });
    expect(await h.run()).toMatchObject({ noticesSent: 0 });
    h.scenario.email = true;
    h.scenario.totals = [totals('email', 'healthy'), totals('telegram', 'failing')];
    expect(await h.run()).toMatchObject({ noticesSent: 1 });
  });

  it('sends nothing when both channels are broken', async () => {
    const h = harness({ totals: [totals('email', 'failing'), totals('telegram', 'failing')] });
    expect(await h.run()).toMatchObject({ opened: 2, noticesSent: 0 });
    expect(h.sent).toEqual([]);
  });

  it('says it is back, once, after the break was announced', async () => {
    const h = harness();
    await h.run();
    h.scenario.totals = [totals('email', 'healthy'), totals('telegram', 'healthy')];
    expect(await h.run()).toEqual({ opened: 0, closed: 1, noticesSent: 1 });
    expect(h.sent[1]).toMatchObject({
      via: 'email',
      notice: { kind: 'recovered', channel: 'telegram' },
    });
    expect(await h.run()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
  });

  it('says nothing about recovery when the break was never announced', async () => {
    const h = harness({ email: false, totals: [totals('telegram', 'failing')] });
    await h.run();
    h.scenario.totals = [totals('telegram', 'healthy')];
    expect(await h.run()).toEqual({ opened: 0, closed: 1, noticesSent: 0 });
    expect(h.sent).toEqual([]);
  });

  it('closes quietly when the channel is turned off', async () => {
    const h = harness();
    await h.run();
    h.scenario.telegram = false;
    expect(await h.run()).toEqual({ opened: 0, closed: 1, noticesSent: 0 });
    expect(h.sent).toHaveLength(1);
  });

  it('does not count a failed test on a healthy channel', async () => {
    const h = harness({
      totals: [totals('email', 'healthy'), totals('telegram', 'healthy')],
      checks: [{ channel: 'telegram', ok: false, error: 'x', checkedAt: at('09:45') }],
    });
    expect(await h.run()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
  });

  it('closes when a test goes through, and does not reopen though the outbox still shows the failure', async () => {
    const h = harness();
    await h.run();
    h.scenario.checks = [{ channel: 'telegram', ok: true, error: null, checkedAt: at('09:50') }];
    expect(await h.run()).toEqual({ opened: 0, closed: 1, noticesSent: 1 });
    expect(await h.run()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
  });

  it('opens the break but says nothing while the setting is off, then says it when it is turned on', async () => {
    const h = harness({ notifyChannelFailures: false });
    expect(await h.run()).toMatchObject({ opened: 1, noticesSent: 0 });
    h.scenario.notifyChannelFailures = true;
    expect(await h.run()).toMatchObject({ noticesSent: 1 });
  });

  it('says nothing about a channel that has no history', async () => {
    const h = harness({ totals: [] });
    expect(await h.run()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
  });
});
