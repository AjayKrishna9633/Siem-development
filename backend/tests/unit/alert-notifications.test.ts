import { describe, expect, it } from 'vitest';
import {
  FetchTelegramClient,
  scrubTelegramToken,
} from '../../src/infrastructure/integrations/telegram/telegram-client.ts';
import { AlertNotifier } from '../../src/infrastructure/services/alert-notifier.service.ts';
import {
  alertEmail,
  alertTelegramText,
} from '../../src/infrastructure/services/templates/alert-message.ts';
import { securityEmailHtml } from '../../src/infrastructure/services/templates/security-email.ts';
import { AlertSeverity } from '../../src/domain/enums/AlertSeverity.ts';
import type { IAlertNotice } from '../../src/application/types/use-case/alert-settings.types.ts';
import type { IAlertSettings } from '../../src/domain/types/alert.types.ts';
import type {
  IEmailMessage,
  IEmailService,
} from '../../src/application/interfaces/services/email.service.interface.ts';
import type { ITelegramClient } from '../../src/application/interfaces/services/alert-notifier.interface.ts';
import type { IAlertSettingsRepository } from '../../src/application/interfaces/repositories/alert-settings.repository.interface.ts';
import type { ISecretCipher } from '../../src/application/interfaces/services/secret-cipher.service.interface.ts';
import { FAKE_TELEGRAM_TOKEN as TOKEN } from '../helpers/fake-secrets.ts';

const notice: IAlertNotice = {
  alertId: 'a1',
  event: 'created',
  context: null,
  severity: AlertSeverity.CRITICAL,
  ruleId: '5712',
  ruleName: null,
  groupKey: null,
  ruleLevel: 15,
  ruleDescription: '<b>sshd</b>: brute force',
  agentId: '001',
  agentName: 'web-01',
  count: 7,
  firstSeen: '2026-12-12T09:00:00.000000Z',
  mitreIds: ['T1110'],
  url: 'https://siem.acme.test/alerts?alert=a1',
};

const settings: IAlertSettings = {
  minLevel: 10,
  groupWindowMinutes: 15,
  notifyCooldownMinutes: 30,
  notifyMinSeverity: AlertSeverity.HIGH,
  notifyEvents: ['escalated', 'reopened'],
  notifyChannelFailures: true,
  notifyDigest: true,
  digestThreshold: 5,
  emailEnabled: true,
  emailRecipients: ['a@example.com', 'b@example.com'],
  telegramEnabled: true,
  telegramChatId: '-100123',
  telegramTokenSet: true,
  telegramBotUsername: null,
  version: 1,
  updatedBy: null,
  updatedAt: new Date(),
};

const fakeFetch =
  (respond: (url: string, init: RequestInit) => Promise<Response>) =>
  (input: string | URL | Request, init?: RequestInit) =>
    respond(String(input), init ?? {});

describe('Telegram client', () => {
  it('posts plain text to the bot API', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const client = new FetchTelegramClient(
      fakeFetch(async (url, init) => {
        calls.push({ url, body: JSON.parse(String(init.body)) });
        return new Response('{"ok":true}', { status: 200 });
      }) as typeof fetch,
    );
    await client.sendMessage(TOKEN, '-100123', 'x'.repeat(5000));
    expect(calls[0]?.url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(calls[0]?.body).toMatchObject({ chat_id: '-100123', disable_web_page_preview: true });
    expect(calls[0]?.body).not.toHaveProperty('parse_mode');
    expect((calls[0]?.body.text as string).length).toBe(4096);
  });

  it("reports Telegram's refusal without the token", async () => {
    const client = new FetchTelegramClient(
      fakeFetch(
        async () =>
          new Response(JSON.stringify({ ok: false, description: `Unauthorized for bot${TOKEN}` }), {
            status: 401,
          }),
      ) as typeof fetch,
    );
    const err = await client.sendMessage(TOKEN, '1', 'hi').catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toMatch(/HTTP 401: Unauthorized/);
    expect((err as Error).message).not.toContain(TOKEN);
  });

  it('drops the network error, which can carry the URL', async () => {
    const client = new FetchTelegramClient(
      fakeFetch(async (url) => {
        throw new TypeError(`fetch failed for ${url}`);
      }) as typeof fetch,
    );
    const err = (await client.sendMessage(TOKEN, '1', 'hi').catch((e: Error) => e)) as Error;
    expect(err.message).toMatch(/could not be reached/);
    expect(err.message).not.toContain(TOKEN);
  });

  it('gives up after the timeout', async () => {
    const client = new FetchTelegramClient(
      fakeFetch(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
          }),
      ) as typeof fetch,
      20,
    );
    const err = (await client.sendMessage(TOKEN, '1', 'hi').catch((e: Error) => e)) as Error;
    expect(err.message).toMatch(/did not answer within/);
  });

  it('scrubs any token-shaped text', () => {
    expect(scrubTelegramToken(`a ${TOKEN} b`, TOKEN)).toBe('a <token> b');
    expect(scrubTelegramToken(`other 987654321:${'z'.repeat(35)}`, TOKEN)).toBe('other <token>');
  });
});

describe('alert messages', () => {
  it('says what fired, where, and links to it', () => {
    const text = alertTelegramText(notice, false);
    expect(text.split('\n')[0]).toBe('🔴 CRITICAL · New alert');
    // The description is shown as it is: Telegram gets plain text, so markup in it is harmless.
    expect(text.split('\n')[1]).toBe('<b>sshd</b>: brute force');
    expect(text).toContain('Rule 5712 · level 15');
    expect(text).toContain('Events: 7 · first seen 2026-12-12 09:00 UTC');
    expect(text).toContain('Agent: web-01 (001)');
    expect(text).toContain('MITRE ATT&CK: T1110');
    expect(text).toContain('Open: https://siem.acme.test/alerts?alert=a1');
  });

  it('escapes the rule description in the email', () => {
    const html = securityEmailHtml(alertEmail(notice, false));
    expect(html).not.toContain('<b>sshd</b>');
    expect(html).toContain('&lt;b&gt;sshd&lt;/b&gt;');
  });
});

describe('alert notifier, email', () => {
  const notifier = (deliveredTo: string[], sent: IEmailMessage[]) =>
    new AlertNotifier(
      {
        isConfigured: async () => true,
        send: async (m: IEmailMessage) => {
          sent.push(m);
          return { delivered: deliveredTo.includes(m.to) };
        },
      } satisfies IEmailService,
      {} as ITelegramClient,
      {} as IAlertSettingsRepository,
      {} as ISecretCipher,
    );

  it('emails each recipient and succeeds if any got it', async () => {
    const sent: IEmailMessage[] = [];
    await notifier(['b@example.com'], sent).send('email', notice, settings);
    expect(sent.map((m) => m.to)).toEqual(['a@example.com', 'b@example.com']);
    expect(sent[0]?.subject).toBe('SIEMple: critical alert, rule 5712 on web-01 (001)');
  });

  it('fails when nobody got it', async () => {
    await expect(notifier([], []).send('email', notice, settings)).rejects.toThrow(
      /could not be delivered to any recipient/,
    );
  });
});

describe('alert notifier, Telegram', () => {
  const build = (decrypt: () => string, sent: string[]) =>
    new AlertNotifier(
      {} as IEmailService,
      {
        sendMessage: async (token: string) => void sent.push(token),
        getMe: () => Promise.reject(new Error('Not used here')),
        getUpdates: () => Promise.reject(new Error('Not used here')),
      },
      {
        getTelegramToken: async () => ({ ciphertext: 'c', iv: 'i', authTag: 't', keyVersion: 1 }),
      } as unknown as IAlertSettingsRepository,
      { available: true, encrypt: () => ({}) as never, decrypt } as ISecretCipher,
    );

  it('decrypts the token and sends', async () => {
    const sent: string[] = [];
    await build(() => TOKEN, sent).send('telegram', notice, settings);
    expect(sent).toEqual([TOKEN]);
  });

  it('explains an unreadable token', async () => {
    await expect(
      build(() => {
        throw new Error('bad auth tag');
      }, []).send('telegram', notice, settings),
    ).rejects.toThrow(/cannot be decrypted/);
  });
});
