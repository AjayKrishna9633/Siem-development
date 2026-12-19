import type {
  ITelegramBot,
  ITelegramChat,
  ITelegramClient,
} from '../../../application/interfaces/services/alert-notifier.interface.ts';
import { ALERT_NOTIFY, TELEGRAM_TOKEN_FORMAT } from '../../../domain/constants/alerts.ts';
import { TelegramError } from '../../../domain/errors/TelegramError.ts';
import { parseTelegramChats } from './telegram-chats.ts';

const API = 'https://api.telegram.org';
const TOKEN_SHAPE = /\d{5,15}:[A-Za-z0-9_-]{20,}/g;
const UNEXPECTED_TOKEN = 'The Telegram bot token is not in the expected format';
const ALLOWED_UPDATES = ['message', 'channel_post', 'my_chat_member'];

// The token sits in the URL, so anything that could echo the URL is scrubbed.
export const scrubTelegramToken = (text: string, token: string): string =>
  (token ? text.split(token).join('<token>') : text).replace(TOKEN_SHAPE, '<token>');

// Plain text only (no parse_mode), so a rule description can't inject markup.
export class FetchTelegramClient implements ITelegramClient {
  constructor(
    private readonly _fetch: typeof fetch = fetch,
    private readonly _timeoutMs: number = ALERT_NOTIFY.TELEGRAM_TIMEOUT_MS,
  ) {}

  async sendMessage(token: string, chatId: string, text: string): Promise<void> {
    await this._call(token, 'sendMessage', 'the message', {
      chat_id: chatId,
      text: text.slice(0, ALERT_NOTIFY.TELEGRAM_MAX_LENGTH),
      disable_web_page_preview: true,
    });
  }

  async getMe(token: string): Promise<ITelegramBot> {
    const me = await this._call(token, 'getMe', 'the request', {});
    const username =
      typeof me === 'object' && me !== null && 'username' in me && typeof me.username === 'string'
        ? me.username
        : null;
    return { username };
  }

  // No offset, so nothing is confirmed: the updates stay for whoever reads them next.
  async getUpdates(token: string): Promise<ITelegramChat[]> {
    const result = await this._call(token, 'getUpdates', 'the request', {
      timeout: 0,
      allowed_updates: ALLOWED_UPDATES,
    });
    return parseTelegramChats(result);
  }

  // The token goes into the URL path, so it must be the shape @BotFather gives, nothing else.
  private async _call(
    token: string,
    method: string,
    what: string,
    body: Record<string, unknown>,
  ): Promise<unknown> {
    if (!TELEGRAM_TOKEN_FORMAT.test(token)) throw new TelegramError(UNEXPECTED_TOKEN, null);

    let res: Response;
    try {
      res = await this._fetch(`${API}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(this._timeoutMs),
      });
    } catch (err) {
      // No cause: the original error can carry the URL, and with it the token.
      throw new TelegramError(
        err instanceof Error && err.name === 'TimeoutError'
          ? `Telegram did not answer within ${this._timeoutMs / 1000} seconds`
          : 'Telegram could not be reached. Check that the server can connect to api.telegram.org',
        null,
      );
    }

    let payload: {
      ok?: unknown;
      result?: unknown;
      description?: unknown;
      parameters?: { retry_after?: unknown };
    } = {};
    try {
      payload = (await res.json()) as typeof payload;
    } catch {
      // Not JSON: the status is enough.
    }
    if (res.ok) return payload.result;

    const description = typeof payload.description === 'string' ? payload.description : '';
    const message = `Telegram refused ${what} (HTTP ${res.status}${description ? `: ${description}` : ''})`;
    const wait = payload.parameters?.retry_after;
    throw new TelegramError(
      scrubTelegramToken(message, token).slice(0, ALERT_NOTIFY.ERROR_MAX),
      res.status,
      typeof wait === 'number' && Number.isInteger(wait) && wait > 0 ? wait : null,
    );
  }
}
