import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAKE_TELEGRAM_TOKEN as TOKEN } from '../helpers/fake-secrets.ts';

const h = vi.hoisted(() => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'q4P8mY2v0xR5tK9wZ3nB7cF1hJ6lD0sG8aE2uI4oM5k=';
  return { logLines: [] as string[] };
});

// Every log line, at trace level, so the test can prove the token never reaches one.
vi.mock('../../src/infrastructure/logging/logger.ts', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('../../src/infrastructure/logging/logger.ts')>();
  const { pino } = await import('pino');
  const { Writable } = await import('node:stream');
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      h.logLines.push(chunk.toString());
      done();
    },
  });
  const rootLogger = pino({ ...original.baseLoggerOptions, level: 'trace' }, stream);
  return { ...original, rootLogger, logger: new original.PinoLogger(rootLogger) };
});

const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');

class FakeTelegram {
  sent: { token: string; chatId: string; text: string }[] = [];
  failWith: string | null = null;
  async sendMessage(token: string, chatId: string, text: string): Promise<void> {
    if (this.failWith) throw new Error(this.failWith);
    this.sent.push({ token, chatId, text });
  }
  async getMe(): Promise<{ username: string | null }> {
    return { username: 'acme_bot' };
  }
  async getUpdates(): Promise<never[]> {
    return [];
  }
}
const telegram = new FakeTelegram();
// Bound before the app is imported, so DI keeps it instead of the real client.
container.bind(TYPES.TelegramClient).toConstantValue(telegram);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
const { CLAIM_DUE_NOTIFICATIONS_SQL } =
  await import('../../src/infrastructure/database/repositories/alert-notification.repository.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;
type Deliver =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IDeliverAlertNotificationsUseCase;

const URL = '/api/settings/alerts';
const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

const settings = (version: number, extra: Record<string, unknown> = {}) => ({
  minLevel: 10,
  groupWindowMinutes: 15,
  notifyCooldownMinutes: 30,
  notifyMinSeverity: 'high',
  notifyEvents: ['escalated', 'reopened'],
  notifyChannelFailures: true,
  notifyDigest: true,
  digestThreshold: 5,
  emailEnabled: false,
  emailRecipients: [],
  telegramEnabled: false,
  telegramChatId: null,
  version,
  ...extra,
});

const currentVersion = async (user: ISignedInUser): Promise<number> =>
  (await request(app).get(URL).set(as(user)).expect(200)).body.data.version;

const deliver = () => container.get<Deliver>(TYPES.DeliverAlertNotificationsUseCase).execute();

const insertAlertWithNotification = async (channel: string) => {
  const [alert] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
       mitre_ids, first_seen, last_seen, last_event_id, last_event_time, notified_at)
     VALUES ('5712', 12, 'sshd: brute force', 'high', '001', 'web-01', '{T1110}',
             now(), now(), 1, now(), now())
     RETURNING id`,
  );
  if (!alert) throw new Error('no alert');
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO alert_notifications (alert_id, channel) VALUES ($1, $2) RETURNING id`,
    [alert.id, channel],
  );
  if (!row) throw new Error('no notification');
  return { alertId: alert.id, id: row.id };
};

const outboxRow = async (id: string) =>
  (
    await AppDataSource.query<
      { status: string; attempts: number; last_error: string | null; due_in_s: number }[]
    >(
      `SELECT status, attempts, last_error,
              extract(epoch FROM next_attempt_at - now())::int AS due_in_s
         FROM alert_notifications WHERE id = $1`,
      [id],
    )
  )[0];

// Makes the row due now, as if its backoff had passed.
const makeDue = (id: string) =>
  AppDataSource.query(
    `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 second' WHERE id = $1`,
    [id],
  );

describe('alert settings API', () => {
  let admin: ISignedInUser;
  let t2: ISignedInUser;
  let editors = 0;
  let editor: ISignedInUser;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t2 = await addActiveUser(app, admin, 'tier2@example.com', 't2_analyst');
  });

  afterAll(closeDatabase);

  beforeEach(async () => {
    telegram.sent = [];
    telegram.failWith = null;
    await AppDataSource.query(
      `UPDATE alert_notifications SET status = 'sent' WHERE status = 'pending'`,
    );
    // A new admin per test: saves are limited to 10 a minute per admin.
    editors += 1;
    editor = await addActiveUser(app, admin, `admin${editors}@example.com`, 'admin');
  });

  it('is for administrators only', async () => {
    await request(app).get(URL).set(as(t2)).expect(403);
    await request(app).put(URL).set(as(t2)).send(settings(0)).expect(403);
    await request(app).post(`${URL}/test`).set(as(t2)).expect(403);
  });

  it('shows the defaults and whether a token is stored, never the token', async () => {
    const res = await request(app).get(URL).set(as(editor)).expect(200);
    expect(res.body.data).toMatchObject({
      minLevel: 10,
      groupWindowMinutes: 15,
      notifyCooldownMinutes: 30,
      notifyMinSeverity: 'high',
      emailEnabled: false,
      emailRecipients: [],
      telegramEnabled: false,
      telegramChatId: null,
      telegramTokenSet: false,
      encryptionAvailable: true,
      emailConfigured: false,
    });
  });

  it('saves, bumps the version and audits before and after', async () => {
    const version = await currentVersion(editor);
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(
        settings(version, {
          minLevel: 12,
          notifyMinSeverity: 'medium',
          emailEnabled: true,
          emailRecipients: ['SOC@Example.com', 'soc@example.com'],
        }),
      )
      .expect(200);
    expect(res.body.data).toMatchObject({
      minLevel: 12,
      notifyMinSeverity: 'medium',
      emailEnabled: true,
      emailRecipients: ['soc@example.com'],
      version: version + 1,
    });
    const [audit] = await AppDataSource.query<{ metadata: Record<string, unknown> }[]>(
      `SELECT metadata FROM audit_logs WHERE action = 'alert.settings.changed' AND actor_id = $1`,
      [editor.id],
    );
    expect(audit?.metadata).toMatchObject({
      changedFields: ['minLevel', 'notifyMinSeverity', 'emailEnabled', 'emailRecipients'],
      before: { minLevel: 10, notifyMinSeverity: 'high', emailEnabled: false, emailRecipients: [] },
      after: {
        minLevel: 12,
        notifyMinSeverity: 'medium',
        emailEnabled: true,
        emailRecipients: ['soc@example.com'],
      },
    });
    await request(app)
      .put(URL)
      .set(as(editor))
      .send(settings(version + 1))
      .expect(200);
  });

  it('answers 409 ALERT_SETTINGS_CHANGED_ELSEWHERE on a stale version', async () => {
    const version = await currentVersion(editor);
    const res = await request(app)
      .put(URL)
      .set(as(editor))
      .send(settings(version + 5, { minLevel: 14 }))
      .expect(409);
    expect(res.body.code).toBe('ALERT_SETTINGS_CHANGED_ELSEWHERE');
  });

  it('validates the settings', async () => {
    const v = await currentVersion(editor);
    for (const bad of [
      { minLevel: 2 },
      { minLevel: 17 },
      { groupWindowMinutes: 0 },
      { notifyCooldownMinutes: 1441 },
      { emailRecipients: ['not-an-email'] },
      { emailRecipients: Array.from({ length: 11 }, (_, i) => `u${i}@example.com`) },
      { telegramChatId: 'chat; drop table' },
      { telegramToken: 'not-a-token' },
      { surprise: true },
    ]) {
      await request(app).put(URL).set(as(editor)).send(settings(v, bad)).expect(400);
    }
  });

  it('requires a known notification severity', async () => {
    const v = await currentVersion(editor);
    for (const bad of [{ notifyMinSeverity: 'urgent' }, { notifyMinSeverity: undefined }]) {
      await request(app).put(URL).set(as(editor)).send(settings(v, bad)).expect(400);
    }
  });

  it('refuses a channel that is on but incomplete', async () => {
    const v = await currentVersion(editor);
    const email = await request(app)
      .put(URL)
      .set(as(editor))
      .send(settings(v, { emailEnabled: true }))
      .expect(400);
    expect(email.body.message).toMatch(/at least one email recipient/);
    const tg = await request(app)
      .put(URL)
      .set(as(editor))
      .send(settings(v, { telegramEnabled: true, telegramChatId: '-1001234567890' }))
      .expect(400);
    expect(tg.body.message).toMatch(/bot token and a chat id/);
  });

  it('stores the Telegram token encrypted, keeps it when omitted, clears it with ""', async () => {
    let version = await currentVersion(editor);
    const saved = await request(app)
      .put(URL)
      .set(as(editor))
      .send(
        settings(version, {
          telegramEnabled: true,
          telegramChatId: '-1001234567890',
          telegramToken: TOKEN,
        }),
      )
      .expect(200);
    expect(saved.body.data.telegramTokenSet).toBe(true);
    expect(JSON.stringify(saved.body)).not.toContain(TOKEN);
    version = saved.body.data.version;

    const [row] = await AppDataSource.query<Record<string, unknown>[]>(
      'SELECT * FROM alert_settings',
    );
    expect(JSON.stringify(row)).not.toContain(TOKEN);
    expect(row?.telegram_token_ciphertext).toEqual(expect.any(String));

    const [audit] = await AppDataSource.query<{ metadata: Record<string, unknown> }[]>(
      `SELECT metadata FROM audit_logs WHERE action = 'alert.settings.changed' AND actor_id = $1`,
      [editor.id],
    );
    expect(audit?.metadata).toMatchObject({ telegramBot: 'replaced' });
    expect(JSON.stringify(audit)).not.toContain(TOKEN);

    // Omitted: kept. The chat id changes alone.
    const kept = await request(app)
      .put(URL)
      .set(as(editor))
      .send(settings(version, { telegramEnabled: true, telegramChatId: '@siemple_alerts' }))
      .expect(200);
    expect(kept.body.data.telegramTokenSet).toBe(true);
    version = kept.body.data.version;

    const cleared = await request(app)
      .put(URL)
      .set(as(editor))
      .send(settings(version, { telegramToken: '' }))
      .expect(200);
    expect(cleared.body.data).toMatchObject({ telegramTokenSet: false, telegramEnabled: false });

    expect(h.logLines.join('\n')).not.toContain(TOKEN);
  });

  describe('test notification', () => {
    it('refuses when no channel is on', async () => {
      await request(app)
        .put(URL)
        .set(as(editor))
        .send(settings(await currentVersion(editor)));
      const res = await request(app).post(`${URL}/test`).set(as(editor)).expect(409);
      expect(res.body.code).toBe('ALERT_CHANNEL_NOT_CONFIGURED');
    });

    it('sends to every enabled channel and reports each, then audits it', async () => {
      const version = await currentVersion(editor);
      await request(app)
        .put(URL)
        .set(as(editor))
        .send(
          settings(version, {
            emailEnabled: true,
            emailRecipients: ['soc@example.com'],
            telegramEnabled: true,
            telegramChatId: '-1001234567890',
            telegramToken: TOKEN,
          }),
        )
        .expect(200);

      const res = await request(app).post(`${URL}/test`).set(as(editor)).expect(200);
      // No SMTP server in tests, so email fails; Telegram goes through the fake.
      expect(res.body.data.results).toEqual([
        {
          channel: 'email',
          ok: false,
          error: expect.stringMatching(/could not be delivered/),
          explanation: null,
        },
        { channel: 'telegram', ok: true, error: null, explanation: null },
      ]);
      expect(telegram.sent).toEqual([
        {
          token: TOKEN,
          chatId: '-1001234567890',
          text: expect.stringMatching(/test notification/),
        },
      ]);
      const [audit] = await AppDataSource.query<{ outcome: string; metadata: unknown }[]>(
        `SELECT outcome, metadata FROM audit_logs
          WHERE action = 'alert.settings.notification_test' AND actor_id = $1`,
        [editor.id],
      );
      expect(audit?.outcome).toBe('failure');
      expect(JSON.stringify(audit)).not.toContain(TOKEN);

      // A refused chat comes back with a plain cause and what to do.
      telegram.failWith =
        'Telegram refused the message (HTTP 403: Forbidden: bot was kicked from the group chat)';
      const failed = await request(app).post(`${URL}/test`).set(as(editor)).expect(200);
      expect(failed.body.data.results[1]).toMatchObject({
        channel: 'telegram',
        ok: false,
        explanation: { cause: 'The bot was blocked or removed' },
      });
    });

    it('limits tests to 5 per 15 minutes per admin', async () => {
      for (let i = 0; i < 5; i += 1) await request(app).post(`${URL}/test`).set(as(editor));
      await request(app).post(`${URL}/test`).set(as(editor)).expect(429);
    });
  });

  describe('delivering the outbox', () => {
    const enableTelegram = async () => {
      const version = await currentVersion(editor);
      await request(app)
        .put(URL)
        .set(as(editor))
        .send(
          settings(version, {
            telegramEnabled: true,
            telegramChatId: '-1001234567890',
            telegramToken: TOKEN,
          }),
        )
        .expect(200);
    };

    it('sends a queued Telegram notification with a link to the alert', async () => {
      await enableTelegram();
      const { alertId, id } = await insertAlertWithNotification('telegram');
      const result = await deliver();
      expect(result).toMatchObject({ claimed: 1, sent: 1 });
      expect(telegram.sent[0]?.text).toContain('HIGH · New alert');
      expect(telegram.sent[0]?.text).toContain(`/alerts?alert=${alertId}`);
      expect(await outboxRow(id)).toMatchObject({ status: 'sent', attempts: 1, last_error: null });
      expect((await deliver()).claimed).toBe(0);
    });

    it('retries after 1, 5 and 15 minutes, then gives up, and the alert stays', async () => {
      await enableTelegram();
      telegram.failWith = `Telegram refused the message (HTTP 400: Bad Request: chat not found)`;
      const { alertId, id } = await insertAlertWithNotification('telegram');

      for (const [attempt, minutes] of [
        [1, 1],
        [2, 5],
        [3, 15],
      ] as const) {
        expect(await deliver()).toMatchObject({ claimed: 1, retrying: 1 });
        const row = await outboxRow(id);
        expect(row).toMatchObject({ status: 'pending', attempts: attempt });
        expect(row?.last_error).toMatch(/chat not found/);
        expect(row?.due_in_s).toBeGreaterThan(minutes * 60 - 5);
        expect(row?.due_in_s).toBeLessThanOrEqual(minutes * 60);
        await makeDue(id);
      }
      expect(await deliver()).toMatchObject({ claimed: 1, failed: 1 });
      expect(await outboxRow(id)).toMatchObject({ status: 'failed', attempts: 4 });

      const [alert] = await AppDataSource.query<{ status: string }[]>(
        'SELECT status FROM alerts WHERE id = $1',
        [alertId],
      );
      expect(alert?.status).toBe('new');
    });

    it('marks a notification failed when its channel was turned off', async () => {
      await request(app)
        .put(URL)
        .set(as(editor))
        .send(settings(await currentVersion(editor)));
      const { id } = await insertAlertWithNotification('email');
      expect(await deliver()).toMatchObject({ claimed: 1, failed: 1 });
      expect(await outboxRow(id)).toMatchObject({
        status: 'failed',
        last_error: expect.stringMatching(/turned off/),
      });
    });

    it('leaves a claimed row to its lease, so a second sender skips it', async () => {
      await enableTelegram();
      const { id } = await insertAlertWithNotification('telegram');
      const [rows] = (await AppDataSource.query(CLAIM_DUE_NOTIFICATIONS_SQL, [10, 5, false])) as [
        { id: string }[],
        number,
      ];
      expect(rows.map((r) => r.id)).toContain(id);
      expect((await deliver()).claimed).toBe(0);
      expect((await outboxRow(id))?.due_in_s).toBeGreaterThan(4 * 60);
    });

    it('claims due rows through IDX_alert_notifications_due', async () => {
      const runner = AppDataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await runner.query('SET LOCAL enable_seqscan = off');
        const plan = (await runner.query(`EXPLAIN ${CLAIM_DUE_NOTIFICATIONS_SQL}`, [
          10,
          5,
          false,
        ])) as {
          'QUERY PLAN': string;
        }[];
        expect(plan.map((p) => p['QUERY PLAN']).join('\n')).toMatch(/IDX_alert_notifications_due/);
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });
  });

  describe('delivery status', () => {
    const DELIVERY = `${URL}/delivery`;
    const channelOf = (body: { data: { channels: { channel: string }[] } }, channel: string) =>
      body.data.channels.find((c) => c.channel === channel);

    const enableTelegram = async () => {
      await request(app)
        .put(URL)
        .set(as(editor))
        .send(
          settings(await currentVersion(editor), {
            telegramEnabled: true,
            telegramChatId: '-1001234567890',
            telegramToken: TOKEN,
          }),
        )
        .expect(200);
    };

    const giveUp = async (id: string) => {
      for (let i = 0; i < 4; i += 1) {
        await deliver();
        await makeDue(id);
      }
    };

    beforeEach(async () => {
      await AppDataSource.query('DELETE FROM alert_notifications');
      // Earlier tests in this file send test notifications, which count as evidence too.
      await AppDataSource.query('DELETE FROM alert_channel_checks');
    });

    it('is for administrators only, and says a channel is off or has no data yet', async () => {
      await request(app).get(DELIVERY).set(as(t2)).expect(403);
      await request(app).get(DELIVERY).expect(401);
      await enableTelegram();
      const body = (await request(app).get(DELIVERY).set(as(editor)).expect(200)).body;
      expect(channelOf(body, 'telegram')).toMatchObject({ health: 'no_data', sent: 0, failed: 0 });
      expect(channelOf(body, 'email')).toMatchObject({ health: 'off' });
      expect(body.data.failures).toEqual([]);
    });

    it('reports a channel that gave up as failing, with the reason and the alert', async () => {
      await enableTelegram();
      telegram.failWith = 'Telegram refused the message (HTTP 400: Bad Request: chat not found)';
      const { alertId, id } = await insertAlertWithNotification('telegram');
      await giveUp(id);

      const res = await request(app).get(DELIVERY).set(as(editor)).expect(200);
      expect(channelOf(res.body, 'telegram')).toMatchObject({
        health: 'failing',
        sent: 0,
        failed: 1,
        retrying: 0,
        lastError: expect.stringMatching(/chat not found/),
        explanation: expect.objectContaining({ cause: 'Chat not found' }),
      });
      expect(res.body.data.failures).toEqual([
        expect.objectContaining({
          id,
          alertId,
          channel: 'telegram',
          attempts: 4,
          error: expect.stringMatching(/chat not found/),
          explanation: expect.objectContaining({ cause: 'Chat not found' }),
        }),
      ]);
      expect(res.body.data.failures[0].failedAt).toBeTruthy();
      expect(JSON.stringify(res.body)).not.toContain(TOKEN);
    });

    it('follows a channel from retrying to working to degraded, within the window', async () => {
      await enableTelegram();
      telegram.failWith = 'Telegram timed out';
      await insertAlertWithNotification('telegram');
      await deliver();
      let res = await request(app).get(DELIVERY).set(as(editor)).expect(200);
      expect(channelOf(res.body, 'telegram')).toMatchObject({ failed: 0, retrying: 1 });

      await AppDataSource.query('DELETE FROM alert_notifications');
      telegram.failWith = null;
      await insertAlertWithNotification('telegram');
      await deliver();
      res = await request(app).get(DELIVERY).set(as(editor)).expect(200);
      expect(channelOf(res.body, 'telegram')).toMatchObject({ health: 'working', sent: 1 });

      // A failure from an hour ago, before that send, makes it degraded.
      const old = await insertAlertWithNotification('telegram');
      await AppDataSource.query(
        `UPDATE alert_notifications
            SET status = 'failed', last_error = 'earlier error',
                failed_at = now() - interval '1 hour'
          WHERE id = $1`,
        [old.id],
      );
      res = await request(app).get(DELIVERY).set(as(editor)).expect(200);
      expect(channelOf(res.body, 'telegram')).toMatchObject({ health: 'degraded', failed: 1 });

      // Three days old is outside the window.
      await AppDataSource.query(
        `UPDATE alert_notifications SET created_at = now() - interval '3 days' WHERE id = $1`,
        [old.id],
      );
      res = await request(app).get(DELIVERY).set(as(editor)).expect(200);
      expect(channelOf(res.body, 'telegram')).toMatchObject({ health: 'working', failed: 0 });
      expect(res.body.data.failures).toEqual([]);
    });
  });
});
