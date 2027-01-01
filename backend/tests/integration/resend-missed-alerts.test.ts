import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_TELEGRAM_TOKEN as TOKEN } from '../helpers/fake-secrets.ts';

vi.hoisted(() => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'q4P8mY2v0xR5tK9wZ3nB7cF1hJ6lD0sG8aE2uI4oM5k=';
});

const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');
const { TelegramError } = await import('../../src/domain/errors/TelegramError.ts');
const { UserRole } = await import('../../src/domain/enums/UserRole.ts');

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
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;
type Deliver =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IDeliverAlertNotificationsUseCase;
type Resend =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IResendMissedAlertsUseCase;

const SETTINGS = '/api/settings/alerts';
const RESEND = `${SETTINGS}/delivery/resend`;
const CHAT_NOT_FOUND = new TelegramError(
  'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
  400,
);
const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const deliver = () => container.get<Deliver>(TYPES.DeliverAlertNotificationsUseCase).execute();

describe('re-sending missed alerts', () => {
  let admin: ISignedInUser;
  let analyst: ISignedInUser;

  // Straight to the use case, since the endpoint allows only 3 a quarter of an hour.
  const resend = (channel: 'email' | 'telegram') =>
    container
      .get<Resend>(TYPES.ResendMissedAlertsUseCase)
      .execute({ actor: { userId: admin.id, role: UserRole.ADMIN }, channel });

  const alert = async (status = 'new') => {
    const [row] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
         mitre_ids, first_seen, last_seen, last_event_id, last_event_time, status, notified_at)
       VALUES ('5712', 12, 'sshd: brute force', 'high', '001', 'web-01', '{T1110}',
               now(), now(), 1, now(), $1, now())
       RETURNING id`,
      [status],
    );
    return row!.id;
  };

  // A notification that gave up, `minutesAgo` minutes after the alert was raised.
  const failed = async (
    opts: {
      channel?: string;
      event?: string;
      status?: string;
      minutesAgo?: number;
      alertStatus?: string;
    } = {},
  ) => {
    const alertId = await alert(opts.alertStatus);
    const [row] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alert_notifications
         (alert_id, channel, event, status, attempts, last_error, created_at, failed_at)
       VALUES ($1, $2, $3, $4, 4, 'Telegram refused the message (HTTP 400: chat not found)',
               now() - make_interval(mins => $5), now() - make_interval(mins => $5))
       RETURNING id`,
      [
        alertId,
        opts.channel ?? 'telegram',
        opts.event ?? 'created',
        opts.status ?? 'failed',
        opts.minutesAgo ?? 5,
      ],
    );
    return row!.id;
  };

  const row = async (id: string) =>
    (
      await AppDataSource.query<
        {
          status: string;
          attempts: number;
          last_error: string | null;
          failed_at: Date | null;
          context: Record<string, string> | null;
          next_attempt_at: Date;
        }[]
      >(
        `SELECT status, attempts, last_error, failed_at, context, next_attempt_at
           FROM alert_notifications WHERE id = $1`,
        [id],
      )
    )[0]!;

  const telegramState = async () => {
    const body = (await request(app).get(`${SETTINGS}/delivery`).set(as(admin)).expect(200)).body
      .data;
    return body.channels.find((c: { channel: string }) => c.channel === 'telegram') as {
      health: string;
      resendable: { willSend: number; open: number; closed: number };
    };
  };

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    analyst = await addActiveUser(app, admin, 'tier2@example.com', 't2_analyst');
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
        notifyChannelFailures: false,
        notifyDigest: true,
        digestThreshold: 5,
        emailEnabled: false,
        emailRecipients: [],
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
    await AppDataSource.query('DELETE FROM alert_notifications');
    await AppDataSource.query('DELETE FROM alert_channel_checks');
    // A test that went through, so a channel that failed earlier is allowed to be re-sent to.
    await AppDataSource.query(
      `INSERT INTO alert_channel_checks (channel, ok) VALUES ('telegram', true)`,
    );
  });

  it('shows how many missed alerts could be re-sent, and how many are skipped as closed', async () => {
    await failed();
    await failed();
    await failed({ alertStatus: 'resolved' });
    expect((await telegramState()).resendable).toEqual({ willSend: 2, open: 2, closed: 1 });
  });

  it('queues the open ones, marked as sent late, and leaves closed alerts alone', async () => {
    const open1 = await failed({ minutesAgo: 30 });
    const open2 = await failed({ minutesAgo: 10 });
    const closed = await failed({ alertStatus: 'false_positive' });

    expect(await resend('telegram')).toEqual({ queued: 2, skippedClosed: 1 });

    for (const id of [open1, open2]) {
      expect(await row(id)).toMatchObject({
        status: 'pending',
        attempts: 0,
        last_error: null,
        failed_at: null,
        context: { resent: 'true' },
      });
    }
    expect((await row(closed)).status).toBe('failed');
    // Oldest first, a second apart, so the chat reads in order.
    const first = (await row(open1)).next_attempt_at.getTime();
    const second = (await row(open2)).next_attempt_at.getTime();
    expect(second - first).toBeGreaterThanOrEqual(900);
  });

  it('sends them with a line saying they are late, and the panel counts follow', async () => {
    const id = await failed();
    await resend('telegram');
    await AppDataSource.query(
      `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 minute' WHERE id = $1`,
      [id],
    );
    expect(await deliver()).toMatchObject({ claimed: 1, sent: 1 });
    expect(telegram.sent).toHaveLength(1);
    expect(telegram.sent[0]).toContain('🟠 HIGH · New alert');
    expect(telegram.sent[0]).toContain('Sent late: it could not be delivered when it was raised.');
    expect((await row(id)).status).toBe('sent');
    expect(await telegramState()).toMatchObject({
      resendable: { willSend: 0, open: 0, closed: 0 },
    });
  });

  it('leaves out old ones, update notices, other channels, and rows that are not failed', async () => {
    const old = await failed({ minutesAgo: 25 * 60 });
    const update = await failed({ event: 'escalated' });
    const email = await failed({ channel: 'email' });
    const pending = await failed({ status: 'pending' });
    const sent = await failed({ status: 'sent' });
    const wanted = await failed();

    expect(await resend('telegram')).toEqual({ queued: 1, skippedClosed: 0 });
    expect((await row(wanted)).status).toBe('pending');
    for (const id of [old, update, email]) expect((await row(id)).status).toBe('failed');
    expect((await row(pending)).status).toBe('pending');
    expect((await row(sent)).status).toBe('sent');
  });

  it('takes the newest 20 and leaves the rest as they were', async () => {
    const ids: string[] = [];
    for (let i = 1; i <= 25; i += 1) ids.push(await failed({ minutesAgo: i }));
    expect((await telegramState()).resendable).toEqual({ willSend: 20, open: 25, closed: 0 });

    expect(await resend('telegram')).toEqual({ queued: 20, skippedClosed: 0 });
    // ids[0] is the newest (1 minute ago); the five oldest stay failed.
    expect((await row(ids[0]!)).status).toBe('pending');
    for (const id of ids.slice(20)) expect((await row(id)).status).toBe('failed');
  });

  it('queues them once, however often it is pressed', async () => {
    await failed();
    expect(await resend('telegram')).toMatchObject({ queued: 1 });
    expect(await resend('telegram')).toMatchObject({ queued: 0 });
  });

  it('fails again as an ordinary notification if the channel still refuses', async () => {
    const id = await failed();
    await resend('telegram');
    telegram.failWith = CHAT_NOT_FOUND;
    for (let i = 0; i < 4; i += 1) {
      await AppDataSource.query(
        `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 second' WHERE id = $1`,
        [id],
      );
      await deliver();
    }
    expect(await row(id)).toMatchObject({ status: 'failed', attempts: 4 });
  });

  it('refuses while the channel is failing, until a test goes through', async () => {
    await AppDataSource.query('DELETE FROM alert_channel_checks');
    await failed({ minutesAgo: 1 });
    expect((await telegramState()).health).toBe('failing');
    await expect(resend('telegram')).rejects.toMatchObject({ code: 'ALERT_CHANNEL_FAILING' });

    await AppDataSource.query(
      `INSERT INTO alert_channel_checks (channel, ok) VALUES ('telegram', true)`,
    );
    expect(await resend('telegram')).toMatchObject({ queued: 1 });
  });

  describe('the endpoint', () => {
    it('answers with what it queued, and is audited', async () => {
      await failed();
      await failed({ alertStatus: 'resolved' });
      const res = await request(app)
        .post(RESEND)
        .set(as(admin))
        .send({ channel: 'telegram' })
        .expect(200);
      expect(res.body.data).toEqual({ queued: 1, skippedClosed: 1 });

      const [audit] = await AppDataSource.query<
        { outcome: string; metadata: Record<string, unknown> }[]
      >(
        `SELECT outcome, metadata FROM audit_logs
          WHERE action = 'alert.settings.notifications_resent' ORDER BY occurred_at DESC LIMIT 1`,
      );
      expect(audit?.outcome).toBe('success');
      expect(audit?.metadata).toMatchObject({ channel: 'telegram', queued: 1, skippedClosed: 1 });
    });

    it('says a channel that is turned off cannot be re-sent to', async () => {
      const res = await request(app)
        .post(RESEND)
        .set(as(admin))
        .send({ channel: 'email' })
        .expect(409);
      expect(res.body.code).toBe('ALERT_CHANNEL_NOT_CONFIGURED');
    });

    it('rejects anything but a channel', async () => {
      await request(app).post(RESEND).set(as(admin)).send({ channel: 'sms' }).expect(400);
    });

    it('is for administrators only', async () => {
      await request(app).post(RESEND).set(as(analyst)).send({ channel: 'telegram' }).expect(403);
      await request(app).post(RESEND).send({ channel: 'telegram' }).expect(401);
    });
  });
});
