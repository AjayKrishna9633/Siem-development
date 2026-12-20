import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.SETTINGS_ENCRYPTION_KEY = 'q4P8mY2v0xR5tK9wZ3nB7cF1hJ6lD0sG8aE2uI4oM5k=';
});

const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');
const { TelegramError } = await import('../../src/domain/errors/TelegramError.ts');

type Chat = { id: string; type: 'private' | 'group' | 'supergroup' | 'channel'; title: string };

class FakeTelegram {
  tokensSeen: string[] = [];
  me: { username: string | null } | Error = { username: 'acme_bot' };
  updates: Chat[] | Error = [];
  async sendMessage(): Promise<void> {}
  async getMe(token: string) {
    this.tokensSeen.push(token);
    if (this.me instanceof Error) throw this.me;
    return this.me;
  }
  async getUpdates(token: string) {
    this.tokensSeen.push(token);
    if (this.updates instanceof Error) throw this.updates;
    return this.updates;
  }
}
const telegram = new FakeTelegram();
container.bind(TYPES.TelegramClient).toConstantValue(telegram);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
const OTHER_TOKEN = '987654321:BBHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';
const SETTINGS = '/api/settings/alerts';
const CHATS = `${SETTINGS}/telegram/chats`;
const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

describe('Telegram token check and chat lookup', () => {
  let admin: ISignedInUser;
  let analyst: ISignedInUser;

  // Saves are limited to 10 a minute per admin, and lookups to 10 per 15 minutes.
  const save = async (extra: Record<string, unknown>) => {
    const current = (await request(app).get(SETTINGS).set(as(admin)).expect(200)).body.data;
    return request(app)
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
        telegramEnabled: false,
        telegramChatId: null,
        version: current.version,
        ...extra,
      });
  };

  const forgetToken = () =>
    AppDataSource.query(
      `UPDATE alert_settings
          SET telegram_token_ciphertext = NULL, telegram_token_iv = NULL,
              telegram_token_auth_tag = NULL, telegram_token_key_version = NULL,
              telegram_bot_username = NULL`,
    );

  const audits = (action: string) =>
    AppDataSource.query<{ outcome: string; metadata: Record<string, unknown> }[]>(
      'SELECT outcome, metadata FROM audit_logs WHERE action = $1 ORDER BY occurred_at',
      [action],
    );

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    analyst = await addActiveUser(app, admin, 'tier2@example.com', 't2_analyst');
  });

  afterAll(closeDatabase);

  beforeEach(async () => {
    telegram.tokensSeen = [];
    telegram.me = { username: 'acme_bot' };
    telegram.updates = [];
    await forgetToken();
  });

  describe('saving a token', () => {
    it('asks Telegram, stores which bot it is, and shows it', async () => {
      const res = await save({ telegramToken: TOKEN });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        telegramTokenSet: true,
        telegramBotUsername: 'acme_bot',
      });
      expect(telegram.tokensSeen).toEqual([TOKEN]);

      const read = await request(app).get(SETTINGS).set(as(admin)).expect(200);
      expect(read.body.data.telegramBotUsername).toBe('acme_bot');

      const [audit] = await audits('alert.settings.changed');
      expect(audit?.metadata).toMatchObject({
        telegramBot: 'replaced',
        telegramBotUsername: 'acme_bot',
      });
      expect(JSON.stringify([res.body, audit])).not.toContain(TOKEN);
    });

    it('refuses a token Telegram rejects, and changes nothing', async () => {
      telegram.me = new TelegramError('Telegram refused the request (HTTP 401: Unauthorized)', 401);
      const res = await save({ telegramToken: TOKEN });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('TELEGRAM_TOKEN_REJECTED');
      expect(JSON.stringify(res.body)).not.toContain(TOKEN);

      const read = await request(app).get(SETTINGS).set(as(admin)).expect(200);
      expect(read.body.data).toMatchObject({ telegramTokenSet: false, telegramBotUsername: null });
    });

    it('saves the token unchecked when Telegram cannot be reached', async () => {
      telegram.me = new TelegramError('Telegram could not be reached', null);
      const res = await save({ telegramToken: TOKEN });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ telegramTokenSet: true, telegramBotUsername: null });
    });

    it('saves it unchecked when Telegram is down', async () => {
      telegram.me = new TelegramError('Telegram refused the request (HTTP 502)', 502);
      const res = await save({ telegramToken: TOKEN });
      expect(res.status).toBe(200);
      expect(res.body.data.telegramBotUsername).toBeNull();
    });

    it('keeps the bot when the token is kept, and forgets it when the token is removed', async () => {
      await save({ telegramToken: TOKEN });
      telegram.tokensSeen = [];

      const kept = await save({ notifyCooldownMinutes: 45 });
      expect(kept.body.data.telegramBotUsername).toBe('acme_bot');
      expect(telegram.tokensSeen).toEqual([]);

      const removed = await save({ telegramToken: '' });
      expect(removed.body.data).toMatchObject({
        telegramTokenSet: false,
        telegramBotUsername: null,
      });
    });
  });

  describe('finding the chat id', () => {
    const chats: Chat[] = [
      { id: '-1001234567890', type: 'supergroup', title: 'SOC alerts' },
      { id: '42', type: 'private', title: 'Ana Silva' },
    ];

    it('lists the chats for the token typed in the form, without saving it', async () => {
      telegram.updates = chats;
      const res = await request(app)
        .post(CHATS)
        .set(as(admin))
        .send({ telegramToken: TOKEN })
        .expect(200);
      expect(res.body.data).toEqual({ chats, error: null, explanation: null });
      expect(telegram.tokensSeen).toEqual([TOKEN]);
      const read = await request(app).get(SETTINGS).set(as(admin)).expect(200);
      expect(read.body.data.telegramTokenSet).toBe(false);
    });

    it('uses the stored token when none is typed, and a typed one wins', async () => {
      await save({ telegramToken: TOKEN });
      telegram.tokensSeen = [];
      telegram.updates = chats;

      await request(app).post(CHATS).set(as(admin)).send({}).expect(200);
      await request(app)
        .post(CHATS)
        .set(as(admin))
        .send({ telegramToken: OTHER_TOKEN })
        .expect(200);
      expect(telegram.tokensSeen).toEqual([TOKEN, OTHER_TOKEN]);
    });

    it('asks for a token when there is none to use', async () => {
      const res = await request(app).post(CHATS).set(as(admin)).send({}).expect(400);
      expect(res.body.message).toMatch(/Enter the bot token first/);
      expect(telegram.tokensSeen).toEqual([]);
    });

    it('says why when Telegram refuses, with a plain cause', async () => {
      telegram.updates = new TelegramError(
        "Telegram refused the request (HTTP 409: Conflict: can't use getUpdates method while webhook is active)",
        409,
      );
      const res = await request(app)
        .post(CHATS)
        .set(as(admin))
        .send({ telegramToken: TOKEN })
        .expect(200);
      expect(res.body.data.chats).toEqual([]);
      expect(res.body.data.error).toMatch(/webhook is active/);
      expect(res.body.data.explanation).toMatchObject({ cause: 'This bot has a webhook set' });
    });

    it('rejects a token that is not token-shaped, and anything else in the body', async () => {
      for (const body of [{ telegramToken: 'x/../getMe' }, { extra: 1 }]) {
        await request(app).post(CHATS).set(as(admin)).send(body).expect(400);
      }
      expect(telegram.tokensSeen).toEqual([]);
    });

    it('is for administrators only', async () => {
      await request(app).post(CHATS).set(as(analyst)).send({ telegramToken: TOKEN }).expect(403);
      await request(app).post(CHATS).send({ telegramToken: TOKEN }).expect(401);
      expect(telegram.tokensSeen).toEqual([]);
    });

    it('audits the lookup by outcome and count, never the token or the chats', async () => {
      // The audit log is append-only, so look only at what this test adds.
      const earlier = (await audits('alert.settings.telegram_chat_lookup')).length;
      telegram.updates = chats;
      await request(app).post(CHATS).set(as(admin)).send({ telegramToken: TOKEN }).expect(200);
      telegram.updates = new TelegramError(
        'Telegram refused the request (HTTP 401: Unauthorized)',
        401,
      );
      await request(app).post(CHATS).set(as(admin)).send({ telegramToken: TOKEN }).expect(200);

      const rows = (await audits('alert.settings.telegram_chat_lookup')).slice(earlier);
      expect(rows.map((r) => r.outcome)).toEqual(['success', 'failure']);
      expect(rows[0]?.metadata).toMatchObject({ chatCount: 2, source: 'typed' });
      expect(rows[1]?.metadata).toMatchObject({ chatCount: 0, source: 'typed' });
      expect(JSON.stringify(rows)).not.toContain(TOKEN);
      expect(JSON.stringify(rows)).not.toContain('SOC alerts');
    });
  });
});
