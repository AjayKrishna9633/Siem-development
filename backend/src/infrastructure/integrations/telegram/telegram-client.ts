import type { ITelegramClient } from '../../../application/interfaces/services/alert-notifier.interface.ts';
import { ALERT_NOTIFY } from '../../../domain/constants/alerts.ts';

const API = 'https://api.telegram.org';
const TOKEN_SHAPE = /\d{5,15}:[A-Za-z0-9_-]{20,}/g;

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
    let res: Response;
    try {
      res = await this._fetch(`${API}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: text.slice(0, ALERT_NOTIFY.TELEGRAM_MAX_LENGTH),
          disable_web_page_preview: true,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(this._timeoutMs),
      });
    } catch (err) {
      // No cause: the original error can carry the URL, and with it the token.
      // eslint-disable-next-line preserve-caught-error
      throw new Error(
        err instanceof Error && err.name === 'TimeoutError'
          ? `Telegram did not answer within ${this._timeoutMs / 1000} seconds`
          : 'Telegram could not be reached. Check that the server can connect to api.telegram.org',
      );
    }
    if (res.ok) return;

    let description = '';
    try {
      const body = (await res.json()) as { description?: unknown };
      if (typeof body.description === 'string') description = body.description;
    } catch {
      // Not JSON: the status is enough.
    }
    const message = `Telegram refused the message (HTTP ${res.status}${description ? `: ${description}` : ''})`;
    throw new Error(scrubTelegramToken(message, token).slice(0, ALERT_NOTIFY.ERROR_MAX));
  }
}
