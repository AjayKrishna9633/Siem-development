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
  failWith: Error | null = null;
  me: { username: string | null } | Error = { username: 'acme_bot' };
  async sendMessage(): Promise<void> {
    if (this.failWith) throw this.failWith;
  }
  async getMe() {
    if (this.me instanceof Error) throw this.me;
    return this.me;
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
type Purge =
  import('../../src/application/interfaces/use-cases/alert-settings.interface.ts').IPurgeAlertNotificationsUseCase;

const SETTINGS = '/api/settings/alerts';
const CHAT_NOT_FOUND = new TelegramError(
  'Telegram refused the message (HTTP 400: Bad Request: chat not found)',
  400,
);
const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const deliver = () => container.get<Deliver>(TYPES.DeliverAlertNotificationsUseCase).execute();
const purge = () => container.get<Purge>(TYPES.PurgeAlertNotificationsUseCase).execute();

describe('test results and token checks', () => {
  let admin: ISignedInUser;
  let analyst: ISignedInUser;

  const delivery = async () =>
    (await request(app).get(`${SETTINGS}/delivery`).set(as(admin)).expect(200)).body.data as {
      channels: {
        channel: string;
        health: string;
        sent: number;
        failed: number;
        lastSentAt: string | null;
        lastError: string | null;
        lastTest: {
          ok: boolean;
          error: string | null;
          explanation: { cause: string } | null;
        } | null;
      }[];
    };
  const telegramState = async () =>
    (await delivery()).channels.find((c) => c.channel === 'telegram')!;
  const sendTest = () => request(app).post(`${SETTINGS}/test`).set(as(admin));

  const failOneAlert = async () => {
    const [alert] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
         mitre_ids, first_seen, last_seen, last_event_id, last_event_time, notified_at)
       VALUES ('5712', 12, 'sshd: brute force', 'high', '001', 'web-01', '{T1110}',
               now(), now(), 1, now(), now())
       RETURNING id`,
    );
    const [row] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alert_notifications (alert_id, channel) VALUES ($1, 'telegram') RETURNING id`,
      [alert!.id],
    );
    telegram.failWith = CHAT_NOT_FOUND;
    for (let i = 0; i < 4; i += 1) {
      await deliver();
      await AppDataSource.query(
        `UPDATE alert_notifications SET next_attempt_at = now() - interval '1 second' WHERE id = $1`,
        [row!.id],
      );
    }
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
        notifyChannelFailures: true,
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
    telegram.failWith = null;
    telegram.me = { username: 'acme_bot' };
    await AppDataSource.query('DELETE FROM alert_notifications');
    await AppDataSource.query('DELETE FROM alert_channel_checks');
  });

  describe('a test notification', () => {
    it('clears a failing channel once it goes through, and shows it', async () => {
      await failOneAlert();
      expect((await telegramState()).health).toBe('failing');

      telegram.failWith = null;
      await sendTest().expect(200);

      const after = await telegramState();
      expect(after.health).toBe('degraded');
      expect(after.lastSentAt).not.toBeNull();
      expect(after.lastTest).toMatchObject({ ok: true, error: null, explanation: null });
      // Counts are about real notifications only.
      expect(after).toMatchObject({ sent: 0, failed: 1 });
    });

    it('turns a working channel failing when a test fails, with the plain cause', async () => {
      await sendTest().expect(200);
      expect((await telegramState()).health).toBe('working');

      telegram.failWith = CHAT_NOT_FOUND;
      await sendTest().expect(200);
      const after = await telegramState();
      expect(after.health).toBe('failing');
      expect(after.lastError).toMatch(/chat not found/);
      expect(after.lastTest).toMatchObject({
        ok: false,
        explanation: { cause: 'Chat not found' },
      });
    });

    it("is recorded per channel with the client's scrubbed error", async () => {
      telegram.failWith = new TelegramError(
        'Telegram refused the message (HTTP 401: Unauthorized for bot<token>)',
        401,
      );
      await sendTest().expect(200);
      const rows = await AppDataSource.query<
        { channel: string; ok: boolean; error: string | null }[]
      >('SELECT channel, ok, error FROM alert_channel_checks');
      expect(rows).toEqual([expect.objectContaining({ channel: 'telegram', ok: false })]);
      expect(rows[0]?.error).toMatch(/Unauthorized for bot<token>/);
      expect(JSON.stringify(rows)).not.toContain(TOKEN);
    });

    it('is forgotten after the window, and removed by the cleanup', async () => {
      await AppDataSource.query(
        `INSERT INTO alert_channel_checks (channel, ok, error, checked_at)
         VALUES ('telegram', false, 'old', now() - interval '3 days'),
                ('telegram', false, 'ancient', now() - interval '200 days')`,
      );
      const state = await telegramState();
      expect(state).toMatchObject({ health: 'no_data', lastTest: null });

      expect(await purge()).toMatchObject({ checksDeleted: 1 });
      const left = await AppDataSource.query<{ error: string }[]>(
        'SELECT error FROM alert_channel_checks',
      );
      expect(left).toEqual([{ error: 'old' }]);
    });
  });

  describe('checking the saved token', () => {
    const CHECK = `${SETTINGS}/telegram/check`;
    const storedName = async () =>
      (await request(app).get(SETTINGS).set(as(admin)).expect(200)).body.data
        .telegramBotUsername as string | null;

    it('names the bot and remembers it', async () => {
      await AppDataSource.query('UPDATE alert_settings SET telegram_bot_username = NULL');
      const res = await request(app).post(CHECK).set(as(admin)).expect(200);
      expect(res.body.data).toEqual({
        ok: true,
        username: 'acme_bot',
        error: null,
        explanation: null,
      });
      expect(await storedName()).toBe('acme_bot');
      expect(JSON.stringify(res.body)).not.toContain(TOKEN);
    });

    it('does not move the settings version', async () => {
      const read = async () =>
        (await request(app).get(SETTINGS).set(as(admin)).expect(200)).body.data.version as number;
      const before = await read();
      await request(app).post(CHECK).set(as(admin)).expect(200);
      expect(await read()).toBe(before);
    });

    it('says a refused token is refused, and keeps the stored name', async () => {
      telegram.me = new TelegramError('Telegram refused the request (HTTP 401: Unauthorized)', 401);
      const res = await request(app).post(CHECK).set(as(admin)).expect(200);
      expect(res.body.data).toMatchObject({
        ok: false,
        username: null,
        explanation: { cause: 'Telegram rejected the bot token' },
      });
      expect(await storedName()).toBe('acme_bot');
    });

    it('says when Telegram cannot be reached', async () => {
      telegram.me = new TelegramError(
        'Telegram could not be reached. Check that the server can connect to api.telegram.org',
        null,
      );
      const res = await request(app).post(CHECK).set(as(admin)).expect(200);
      expect(res.body.data.explanation.cause).toBe("SIEMple can't reach Telegram");
    });

    it('does not count as a delivery, so a failing channel stays failing', async () => {
      await failOneAlert();
      telegram.failWith = null;
      await request(app).post(CHECK).set(as(admin)).expect(200);
      expect((await telegramState()).health).toBe('failing');
    });

    it('does not name a bot for a token that was replaced meanwhile', async () => {
      const repo = container.get<
        import('../../src/application/interfaces/repositories/alert-settings.repository.interface.ts').IAlertSettingsRepository
      >(TYPES.AlertSettingsRepository);
      const stored = await repo.getTelegramToken();
      expect(stored).not.toBeNull();
      await AppDataSource.query(`UPDATE alert_settings SET telegram_bot_username = 'before'`);
      expect(await repo.setBotUsername({ ...stored!, ciphertext: 'other' }, 'wrong_bot')).toBe(
        false,
      );
      expect(await repo.setBotUsername({ ...stored!, iv: 'other' }, 'wrong_bot')).toBe(false);
      expect(await storedName()).toBe('before');
      expect(await repo.setBotUsername(stored!, 'right_bot')).toBe(true);
      expect(await storedName()).toBe('right_bot');
    });

    it('is audited by outcome and bot, never the token', async () => {
      const count = async () =>
        (
          await AppDataSource.query<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM audit_logs WHERE action = 'alert.settings.telegram_token_check'`,
          )
        )[0]!.n;
      const before = await count();
      await request(app).post(CHECK).set(as(admin)).expect(200);
      telegram.me = new TelegramError('Telegram refused the request (HTTP 401: Unauthorized)', 401);
      await request(app).post(CHECK).set(as(admin)).expect(200);

      const rows = (
        await AppDataSource.query<{ outcome: string; metadata: Record<string, unknown> }[]>(
          `SELECT outcome, metadata FROM audit_logs
            WHERE action = 'alert.settings.telegram_token_check' ORDER BY occurred_at`,
        )
      ).slice(before);
      expect(rows.map((r) => r.outcome)).toEqual(['success', 'failure']);
      expect(rows[0]?.metadata).toMatchObject({ botUsername: 'acme_bot' });
      expect(JSON.stringify(rows)).not.toContain(TOKEN);
    });

    it('asks for a token when none is saved', async () => {
      await AppDataSource.query(
        `UPDATE alert_settings
            SET telegram_token_ciphertext = NULL, telegram_token_iv = NULL,
                telegram_token_auth_tag = NULL, telegram_token_key_version = NULL`,
      );
      const res = await request(app).post(CHECK).set(as(admin)).expect(400);
      expect(res.body.message).toMatch(/Enter the bot token first/);
    });

    it('is for administrators only', async () => {
      await request(app).post(CHECK).set(as(analyst)).expect(403);
      await request(app).post(CHECK).expect(401);
    });
  });
});
