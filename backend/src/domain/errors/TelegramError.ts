// A failed call to Telegram. The message is safe to store and show: it never holds the token.
// Status is Telegram's HTTP status, or null when Telegram could not be reached at all.
// retryAfterSeconds is how long Telegram asked us to wait, when it said (a 429).
export class TelegramError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'TelegramError';
  }
}

// Telegram says to slow down: wait, then the same message can go.
export const isRateLimit = (err: unknown): err is TelegramError =>
  err instanceof TelegramError && err.status === 429;

// Telegram says the token itself is wrong or revoked.
export const isTokenRejection = (err: unknown): boolean =>
  err instanceof TelegramError && (err.status === 401 || err.status === 404);
