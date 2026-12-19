import { DELIVERY_ERROR_TEXT } from '../constants/delivery-errors.ts';
import type { AlertChannel, IDeliveryErrorExplanation } from '../types/alert.types.ts';

// The notifier writes "Telegram refused the message (HTTP 400: Bad Request: chat not found)".
const TELEGRAM_REFUSED = /\(HTTP (\d{3})(?:: ([^)]*))?\)/;
const UNREACHABLE = /could not be reached|did not answer/i;

const includes = (text: string, ...phrases: string[]): boolean =>
  phrases.some((phrase) => text.includes(phrase));

const explainTelegram = (raw: string): IDeliveryErrorExplanation | null => {
  const refused = TELEGRAM_REFUSED.exec(raw);
  if (!refused) return UNREACHABLE.test(raw) ? DELIVERY_ERROR_TEXT.UNREACHABLE : null;

  const status = Number(refused[1]);
  const description = (refused[2] ?? '').toLowerCase();

  // The wording isn't a stable contract, so match key phrases first and the status after.
  if (includes(description, 'webhook')) return DELIVERY_ERROR_TEXT.WEBHOOK_ACTIVE;
  if (includes(description, 'upgraded to a supergroup')) return DELIVERY_ERROR_TEXT.GROUP_UPGRADED;
  if (includes(description, 'chat not found')) return DELIVERY_ERROR_TEXT.CHAT_NOT_FOUND;
  if (includes(description, 'blocked by the user', 'not a member', 'was kicked')) {
    return DELIVERY_ERROR_TEXT.BOT_REMOVED;
  }
  if (includes(description, 'not enough rights', 'no rights to send', 'write_forbidden')) {
    return DELIVERY_ERROR_TEXT.CANNOT_POST;
  }
  if (status === 401 || status === 404) return DELIVERY_ERROR_TEXT.TOKEN_REJECTED;
  if (status === 429) return DELIVERY_ERROR_TEXT.RATE_LIMITED;
  if (status >= 500) return DELIVERY_ERROR_TEXT.TELEGRAM_UNAVAILABLE;
  return null;
};

// Null when the cause isn't recognised: the caller then shows the raw error.
export const explainDeliveryError = (
  channel: AlertChannel,
  raw: string | null,
): IDeliveryErrorExplanation | null => {
  if (!raw) return null;
  return channel === 'telegram' ? explainTelegram(raw) : null;
};
