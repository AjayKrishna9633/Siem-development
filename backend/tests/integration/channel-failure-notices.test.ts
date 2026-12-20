import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'q4P8mY2v0xR5tK9wZ3nB7cF1hJ6lD0sG8aE2uI4oM5k=';
});

const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');
const { TelegramError } = await import('../../src/domain/errors/TelegramError.ts');

class FakeTelegram {
  sent: string[] = [];
  failWith: Error | null = null;
  async sendMessage(_token: string, _chat: string, text: string): Promise<void> {
    if (this.failWith) throw this.failWith;
    this.sent.push(text);
  }
  async getMe() {
    return { username: 'acme_bot' };
  }
  async getUpdates() {
    return [];
  }
}
const telegram = new FakeTelegram();
container.bind(TYPES.TelegramClient).toConstantValue(telegram);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;
type Deliver =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IDeliverAlertNotificationsUseCase;
type Monitor =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IMonitorChannelHealthUseCase;

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
const SETTINGS = '/api/settings/alerts';
const deliver = () => container.get<Deliver>(TYPES.DeliverAlertNotificationsUseCase).execute();
const monitor = () => container.get<Monitor>(TYPES.MonitorChannelHealthUseCase).execute();
const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

// There is no mail server in tests, so email notifications fail by themselves: email is the
// channel that breaks, and Telegram, through the fake, carries the notice.
describe('telling people when a channel stops delivering', () => {
  let admin: ISignedInUser;

  const setting = (on: boolean) =>
    AppDataSource.query('UPDATE alert_settings SET notify_channel_failures = $1', [on]);

  const newNotification = async (channel: string, status = 'pending') => {
    const [alert] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
         mitre_ids, first_seen, last_seen, last_event_id, last_event_time, notified_at)
       VALUES ('5712', 12, 'sshd: brute force', 'high', '001', 'web-01', '{T1110}',
               now(), now(), 1, now(), now())
       RETURNING id`,
    );
    const [row] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alert_notifications (alert_id, channel, status, sent_at)
       VALUES ($1, $2, $3::varchar, CASE WHEN $3::varchar = 'sent' THEN now() END) RETURNING id`,
      [alert!.id, channel, status],
    );
    return row!.id;
  };

  // Email gives up after its retries: four deliveries, each made due again.
  const breakEmail = async () => {
    const id = await newNotification('email');
    for (let i = 0; i < 4; i += 1) {
      await deliver();
      await AppDataSource.query(
        `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 second' WHERE id = $1`,
        [id],
      );
    }
  };

  const incidents = () =>
    AppDataSource.query<{ channel: string; notice_sent_at: Date | null }[]>(
      'SELECT channel, notice_sent_at FROM alert_channel_state',
    );

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    const current = (await request(app).get(SETTINGS).set(as(admin)).expect(200)).body.data;
    await request(app)
      .put(SETTINGS)
      .set(as(admin))
      .send({
        minLevel: 10,
        groupWindowMinutes: 15,
        notifyCooldownMinutes: 30,
        notifyMinSeverity: 'high',
        notifyEvents: ['escalated', 'reopened'],
        notifyChannelFailures: true,
        notifyDigest: true,
        digestThreshold: 5,
        emailEnabled: true,
        emailRecipients: ['soc@example.com'],
        telegramEnabled: true,
        telegramChatId: '-1001234567890',
        telegramToken: TOKEN,
        version: current.version,
      })
      .expect(200);
  });

  afterAll(closeDatabase);

  beforeEach(async () => {
    telegram.sent = [];
    telegram.failWith = null;
    await setting(true);
    await AppDataSource.query('DELETE FROM alert_notifications');
    await AppDataSource.query('DELETE FROM alert_channel_checks');
    await AppDataSource.query('DELETE FROM alert_channel_state');
  });

  it('says nothing while the channels work', async () => {
    await newNotification('telegram', 'sent');
    await deliver();
    expect(await monitor()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
    expect(telegram.sent).toEqual([]);
  });

  it('announces a broken email channel on Telegram, once', async () => {
    await breakEmail();
    telegram.sent = [];

    expect(await monitor()).toEqual({ opened: 1, closed: 0, noticesSent: 1 });
    expect(telegram.sent).toHaveLength(1);
    expect(telegram.sent[0]).toContain(
      'SIEMple: Email alert notifications are not being delivered.',
    );
    expect(telegram.sent[0]).toContain('/settings/alerts');
    expect(telegram.sent[0]).not.toContain(TOKEN);
    expect(await incidents()).toEqual([
      expect.objectContaining({ channel: 'email', notice_sent_at: expect.any(Date) }),
    ]);

    expect(await monitor()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
    expect(await monitor()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
    expect(telegram.sent).toHaveLength(1);
  });

  it('says it is delivering again once a real notification goes through', async () => {
    await breakEmail();
    telegram.sent = [];
    await monitor();

    await newNotification('email', 'sent');
    expect(await monitor()).toEqual({ opened: 0, closed: 1, noticesSent: 1 });
    expect(telegram.sent[1]).toContain('Email alert notifications are being delivered again.');
    expect(await incidents()).toEqual([]);
    expect(await monitor()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
  });

  it('tries again when the notice could not be sent', async () => {
    await breakEmail();
    telegram.sent = [];
    telegram.failWith = new TelegramError('Telegram could not be reached', null);
    expect(await monitor()).toMatchObject({ opened: 1, noticesSent: 0 });
    expect((await incidents())[0]?.notice_sent_at).toBeNull();

    telegram.failWith = null;
    expect(await monitor()).toMatchObject({ opened: 0, noticesSent: 1 });
    expect(telegram.sent).toHaveLength(1);
  });

  it('opens the break but stays quiet while the setting is off', async () => {
    await setting(false);
    await breakEmail();
    telegram.sent = [];
    expect(await monitor()).toMatchObject({ opened: 1, noticesSent: 0 });
    expect(telegram.sent).toEqual([]);

    await setting(true);
    expect(await monitor()).toMatchObject({ noticesSent: 1 });
  });

  it('closes quietly when the channel is turned off', async () => {
    await breakEmail();
    await monitor();
    telegram.sent = [];
    await AppDataSource.query('UPDATE alert_settings SET email_enabled = false');
    expect(await monitor()).toEqual({ opened: 0, closed: 1, noticesSent: 0 });
    expect(telegram.sent).toEqual([]);
    await AppDataSource.query('UPDATE alert_settings SET email_enabled = true');
  });

  it('does not announce a Telegram test that failed on a channel with no failed notifications', async () => {
    telegram.failWith = new TelegramError(
      'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
      400,
    );
    await request(app).post(`${SETTINGS}/test`).set(as(admin)).expect(200);
    expect(await monitor()).toEqual({ opened: 0, closed: 0, noticesSent: 0 });
    expect(await incidents()).toEqual([]);
  });

  it('leaves a Telegram break waiting when no other channel can carry the notice', async () => {
    telegram.failWith = new TelegramError(
      'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
      400,
    );
    // Telegram breaks for real: its notification gives up. Email, which fails by itself here,
    // can't carry the notice, so this only opens the break.
    const id = await newNotification('telegram');
    for (let i = 0; i < 4; i += 1) {
      await deliver();
      await AppDataSource.query(
        `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 second' WHERE id = $1`,
        [id],
      );
    }
    expect(await monitor()).toMatchObject({ opened: 1, noticesSent: 0 });
    const [row] = await incidents();
    expect(row).toMatchObject({ channel: 'telegram', notice_sent_at: null });
  });
});
