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

class FakeTelegram {
  calls = 0;
  failWith: Error | null = null;
  async sendMessage(): Promise<void> {
    this.calls += 1;
    if (this.failWith) throw this.failWith;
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
type Deliver =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IDeliverAlertNotificationsUseCase;
type Purge =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IPurgeAlertNotificationsUseCase;

const deliver = () => container.get<Deliver>(TYPES.DeliverAlertNotificationsUseCase).execute();
const purge = () => container.get<Purge>(TYPES.PurgeAlertNotificationsUseCase).execute();
const rateLimited = (wait: number | null) =>
  new TelegramError(
    `Telegram refused the message (HTTP 429: Too Many Requests: retry after ${wait ?? 0})`,
    429,
    wait,
  );

interface IRow {
  status: string;
  attempts: number;
  last_error: string | null;
  due_in_s: number;
}

describe('alert notification delivery under a rate limit, and cleanup', () => {
  const insert = async (channel: string, opts: { status?: string; ageDays?: number } = {}) => {
    const [alert] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
         mitre_ids, first_seen, last_seen, last_event_id, last_event_time, notified_at)
       VALUES ('5712', 12, 'sshd: brute force', 'high', '001', 'web-01', '{T1110}',
               now(), now(), 1, now(), now())
       RETURNING id`,
    );
    const [row] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alert_notifications (alert_id, channel, status, created_at, sent_at)
       VALUES ($1, $2, $3, now() - make_interval(days => $4), now() - make_interval(days => $4))
       RETURNING id`,
      [alert!.id, channel, opts.status ?? 'pending', opts.ageDays ?? 0],
    );
    return row!.id;
  };

  const row = async (id: string): Promise<IRow | undefined> =>
    (
      await AppDataSource.query<IRow[]>(
        `SELECT status, attempts, last_error,
                extract(epoch FROM next_attempt_at - now())::int AS due_in_s
           FROM alert_notifications WHERE id = $1`,
        [id],
      )
    )[0];

  const makeDue = (id: string) =>
    AppDataSource.query(
      `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 second' WHERE id = $1`,
      [id],
    );

  beforeAll(async () => {
    await recreateDatabase();
    const admin = await setupFirstAdmin(app);
    const settings = (await request(app).get('/api/settings/alerts').set(auth(admin)).expect(200))
      .body.data;
    await request(app)
      .put('/api/settings/alerts')
      .set(auth(admin))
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
        version: settings.version,
      })
      .expect(200);
  });

  afterAll(closeDatabase);

  beforeEach(async () => {
    telegram.calls = 0;
    telegram.failWith = null;
    await AppDataSource.query('DELETE FROM alert_notifications');
  });

  describe('when Telegram says to slow down', () => {
    it('waits as long as Telegram asked and does not use up an attempt', async () => {
      telegram.failWith = rateLimited(30);
      const id = await insert('telegram');
      expect(await deliver()).toMatchObject({ claimed: 1, retrying: 1, failed: 0 });

      const after = await row(id);
      expect(after).toMatchObject({ status: 'pending', attempts: 0 });
      expect(after?.last_error).toMatch(/HTTP 429/);
      expect(after?.due_in_s).toBeGreaterThan(25);
      expect(after?.due_in_s).toBeLessThanOrEqual(31);
    });

    it('can be rate-limited again and again without ever giving up', async () => {
      telegram.failWith = rateLimited(1);
      const id = await insert('telegram');
      for (let i = 0; i < 6; i += 1) {
        await deliver();
        await makeDue(id);
      }
      expect(await row(id)).toMatchObject({ status: 'pending', attempts: 0 });
    });

    it('sends it once Telegram allows', async () => {
      telegram.failWith = rateLimited(2);
      const id = await insert('telegram');
      await deliver();
      telegram.failWith = null;
      await makeDue(id);
      expect(await deliver()).toMatchObject({ claimed: 1, sent: 1 });
      expect(await row(id)).toMatchObject({ status: 'sent' });
    });

    it('waits at most 15 minutes, and a minute when Telegram did not say', async () => {
      telegram.failWith = rateLimited(86_400);
      const long = await insert('telegram');
      await deliver();
      const capped = await row(long);
      expect(capped?.due_in_s).toBeGreaterThan(14 * 60);
      expect(capped?.due_in_s).toBeLessThanOrEqual(15 * 60);

      await AppDataSource.query('DELETE FROM alert_notifications');
      telegram.failWith = rateLimited(null);
      const unsaid = await insert('telegram');
      await deliver();
      const wait = (await row(unsaid))?.due_in_s ?? 0;
      expect(wait).toBeGreaterThan(55);
      expect(wait).toBeLessThanOrEqual(61);
    });

    it('holds back the rest of the Telegram batch, unsent, and still tries email', async () => {
      telegram.failWith = rateLimited(30);
      const first = await insert('telegram');
      const second = await insert('telegram');
      const third = await insert('telegram');
      const email = await insert('email');
      await AppDataSource.query(
        `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 minute' * (
           CASE id WHEN $1 THEN 4 WHEN $2 THEN 3 WHEN $3 THEN 2 ELSE 1 END)`,
        [first, second, third],
      );

      const result = await deliver();
      expect(result.claimed).toBe(4);
      expect(telegram.calls).toBe(1);
      for (const id of [first, second, third]) {
        expect(await row(id)).toMatchObject({ status: 'pending', attempts: 0 });
      }
      // Whichever went first was refused and carries the 429. The two held back were never
      // sent, so they carry no error of their own. A batch isn't claimed in a fixed order.
      const errors = (await Promise.all([first, second, third].map(row))).map((r) => r?.last_error);
      expect(errors.filter((e) => e !== null)).toHaveLength(1);
      expect(errors.filter((e) => e === null)).toHaveLength(2);
      // No mail server in tests, so email fails and follows its ordinary retry.
      expect(await row(email)).toMatchObject({ status: 'pending', attempts: 1 });
    });

    it('drops a notification that has been waiting more than an hour', async () => {
      telegram.failWith = rateLimited(30);
      const id = await insert('telegram');
      await AppDataSource.query(
        `UPDATE alert_notifications SET created_at = now() - interval '2 hours' WHERE id = $1`,
        [id],
      );
      expect(await deliver()).toMatchObject({ claimed: 1, failed: 1 });
      const after = await row(id);
      expect(after?.status).toBe('failed');
      expect(after?.last_error).toMatch(/rate-limiting.*dropped/);
    });

    it('leaves other failures on the usual 1, 5, 15 minute schedule', async () => {
      telegram.failWith = new TelegramError(
        'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
        400,
      );
      const id = await insert('telegram');
      await deliver();
      const after = await row(id);
      expect(after).toMatchObject({ status: 'pending', attempts: 1 });
      expect(after?.due_in_s).toBeGreaterThan(55);
      expect(after?.due_in_s).toBeLessThanOrEqual(60);
    });
  });

  describe('cleanup', () => {
    it('removes old sent and failed rows, and keeps the rest', async () => {
      const oldSent = await insert('telegram', { status: 'sent', ageDays: 100 });
      const oldFailed = await insert('email', { status: 'failed', ageDays: 100 });
      const recentSent = await insert('telegram', { status: 'sent', ageDays: 10 });
      const recentFailed = await insert('telegram', { status: 'failed', ageDays: 89 });
      const oldPending = await insert('telegram', { status: 'pending', ageDays: 200 });

      expect(await purge()).toMatchObject({ deleted: 2 });

      expect(await row(oldSent)).toBeUndefined();
      expect(await row(oldFailed)).toBeUndefined();
      for (const id of [recentSent, recentFailed, oldPending]) {
        expect(await row(id)).toBeDefined();
      }
    });

    it('does nothing when there is nothing old', async () => {
      await insert('telegram', { status: 'sent' });
      expect(await purge()).toMatchObject({ deleted: 0 });
    });

    it('deletes through the created_at index for the cutoff', async () => {
      const { DELETE_SETTLED_SQL } =
        await import('../../src/infrastructure/database/repositories/alert-notification.repository.ts');
      const runner = AppDataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await runner.query('SET LOCAL enable_seqscan = off');
        const plan = (await runner.query(`EXPLAIN ${DELETE_SETTLED_SQL}`, [new Date(), 5000])) as {
          'QUERY PLAN': string;
        }[];
        expect(plan.map((p) => p['QUERY PLAN']).join('\n')).toMatch(
          /IDX_alert_notifications_(created|failed)/,
        );
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    });
  });
});

function auth(user: { token: string }) {
  return { Authorization: `Bearer ${user.token}` };
}
