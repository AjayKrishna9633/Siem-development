import { describe, expect, it } from 'vitest';
import { FetchTelegramClient } from '../../src/infrastructure/integrations/telegram/telegram-client.ts';
import { parseTelegramChats } from '../../src/infrastructure/integrations/telegram/telegram-chats.ts';
import { TelegramError, isTokenRejection } from '../../src/domain/errors/TelegramError.ts';
import { explainDeliveryError } from '../../src/domain/policies/alert-delivery-error.policy.ts';
import { DELIVERY_ERROR_TEXT } from '../../src/domain/constants/delivery-errors.ts';
import { FAKE_TELEGRAM_TOKEN as TOKEN } from '../helpers/fake-secrets.ts';

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
const clientFor = (fn: Fetch) => new FetchTelegramClient(fn as typeof fetch);
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe('Telegram client, getMe', () => {
  it('names the bot', async () => {
    const urls: string[] = [];
    const client = clientFor(async (url) => {
      urls.push(url);
      return json({ ok: true, result: { id: 1, is_bot: true, username: 'acme_siem_bot' } });
    });
    expect(await client.getMe(TOKEN)).toEqual({ username: 'acme_siem_bot' });
    expect(urls).toEqual([`https://api.telegram.org/bot${TOKEN}/getMe`]);
  });

  it('copes with an answer that has no username', async () => {
    const client = clientFor(async () => json({ ok: true, result: { id: 1 } }));
    expect(await client.getMe(TOKEN)).toEqual({ username: null });
  });

  it('says a refused token is refused, without the token', async () => {
    const client = clientFor(async () =>
      json({ ok: false, description: `Unauthorized ${TOKEN}` }, 401),
    );
    const err = await client.getMe(TOKEN).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TelegramError);
    expect(isTokenRejection(err)).toBe(true);
    expect((err as Error).message).not.toContain(TOKEN);
  });

  it('is not a token rejection when Telegram cannot be reached or is down', async () => {
    const down = await clientFor(async () => json({ ok: false }, 502))
      .getMe(TOKEN)
      .catch((e: unknown) => e);
    expect(isTokenRejection(down)).toBe(false);
    const unreachable = await clientFor(async () => {
      throw new TypeError('fetch failed');
    })
      .getMe(TOKEN)
      .catch((e: unknown) => e);
    expect(unreachable).toBeInstanceOf(TelegramError);
    expect((unreachable as TelegramError).status).toBeNull();
    expect(isTokenRejection(unreachable)).toBe(false);
  });

  it('never puts anything but a token-shaped value in the URL', async () => {
    let called = false;
    const client = clientFor(async () => {
      called = true;
      return json({ ok: true, result: {} });
    });
    for (const bad of [
      '',
      'x/../getMe',
      '123456789:short',
      `${TOKEN}/sendMessage`,
      `${TOKEN}?x=1`,
    ]) {
      await expect(client.getMe(bad)).rejects.toBeInstanceOf(TelegramError);
    }
    expect(called).toBe(false);
  });
});

describe('Telegram client, getUpdates', () => {
  it('asks without an offset, so nothing is marked as read', async () => {
    const bodies: Record<string, unknown>[] = [];
    const client = clientFor(async (_url, init) => {
      bodies.push(JSON.parse(String(init.body)));
      return json({ ok: true, result: [] });
    });
    expect(await client.getUpdates(TOKEN)).toEqual([]);
    expect(bodies[0]).not.toHaveProperty('offset');
    expect(bodies[0]).toMatchObject({ timeout: 0 });
  });

  it('returns the chats found', async () => {
    const client = clientFor(async () =>
      json({
        ok: true,
        result: [
          { update_id: 1, message: { chat: { id: 42, type: 'private', first_name: 'Ana' } } },
        ],
      }),
    );
    expect(await client.getUpdates(TOKEN)).toEqual([{ id: '42', type: 'private', title: 'Ana' }]);
  });

  it('reports a webhook as the cause', async () => {
    const client = clientFor(async () =>
      json(
        {
          ok: false,
          description:
            "Conflict: can't use getUpdates method while webhook is active; use deleteWebhook to delete the webhook first",
        },
        409,
      ),
    );
    const err = (await client.getUpdates(TOKEN).catch((e: unknown) => e)) as TelegramError;
    expect(err.status).toBe(409);
    expect(explainDeliveryError('telegram', err.message)).toEqual(
      DELIVERY_ERROR_TEXT.WEBHOOK_ACTIVE,
    );
  });
});

describe('parseTelegramChats', () => {
  const chat = (id: number, type: string, extra: Record<string, unknown> = {}) => ({
    id,
    type,
    ...extra,
  });

  it('finds chats in messages, channel posts and bot membership changes, newest first', () => {
    const chats = parseTelegramChats([
      { message: { chat: chat(1, 'private', { first_name: 'Ana', last_name: 'Silva' }) } },
      { channel_post: { chat: chat(-1001234567890, 'channel', { title: 'Ops channel' }) } },
      { my_chat_member: { chat: chat(-555, 'group', { title: 'SOC group' }) } },
      { edited_message: { chat: chat(-1009876543210, 'supergroup', { title: 'SOC super' }) } },
    ]);
    expect(chats).toEqual([
      { id: '-1009876543210', type: 'supergroup', title: 'SOC super' },
      { id: '-555', type: 'group', title: 'SOC group' },
      { id: '-1001234567890', type: 'channel', title: 'Ops channel' },
      { id: '1', type: 'private', title: 'Ana Silva' },
    ]);
  });

  it('lists each chat once', () => {
    const chats = parseTelegramChats([
      { message: { chat: chat(7, 'private', { first_name: 'Ana' }) } },
      { message: { chat: chat(7, 'private', { first_name: 'Ana' }) } },
      { my_chat_member: { chat: chat(7, 'private', { first_name: 'Ana' }) } },
    ]);
    expect(chats).toHaveLength(1);
  });

  it('names a chat by its username when it has nothing else', () => {
    expect(
      parseTelegramChats([{ message: { chat: chat(9, 'private', { username: 'ana_s' }) } }]),
    ).toEqual([{ id: '9', type: 'private', title: '@ana_s' }]);
    expect(parseTelegramChats([{ message: { chat: chat(9, 'private') } }])[0]?.title).toBe(
      'Unnamed chat',
    );
  });

  it('ignores what it does not understand', () => {
    expect(parseTelegramChats(undefined)).toEqual([]);
    expect(parseTelegramChats('nope')).toEqual([]);
    expect(
      parseTelegramChats([
        null,
        7,
        { message: null },
        { message: { chat: { id: '5', type: 'private' } } },
        { message: { chat: { id: 5.5, type: 'private' } } },
        { message: { chat: chat(6, 'sender') } },
        { message: { chat: chat(Number.MAX_SAFE_INTEGER + 2, 'group') } },
      ]),
    ).toEqual([]);
  });

  it('stops at the limit', () => {
    const updates = Array.from({ length: 50 }, (_, i) => ({
      message: { chat: chat(i + 1, 'group', { title: `g${i}` }) },
    }));
    expect(parseTelegramChats(updates)).toHaveLength(20);
  });
});
