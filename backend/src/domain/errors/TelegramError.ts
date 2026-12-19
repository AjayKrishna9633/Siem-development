// A failed call to Telegram. The message is safe to store and show: it never holds the token.
// Status is Telegram's HTTP status, or null when Telegram could not be reached at all.
export class TelegramError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
  ) {
    super(message);
    this.name = 'TelegramError';
  }
}

// Telegram says the token itself is wrong or revoked.
export const isTokenRejection = (err: unknown): boolean =>
  err instanceof TelegramError && (err.status === 401 || err.status === 404);
