import type { IAlertCursor } from '../../types/use-case/alert.types.ts';
import { ALERT_LIMITS } from '../../../domain/constants/alerts.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';

const DAY_MS = 86_400_000;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const encodeAlertCursor = (cursor: IAlertCursor): string =>
  Buffer.from(JSON.stringify({ t: cursor.lastSeen, i: cursor.id })).toString('base64url');

const invalidCursor = () =>
  new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.ALERT_CURSOR_INVALID);

export const decodeAlertCursor = (raw: string): IAlertCursor => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (typeof parsed !== 'object' || parsed === null) throw invalidCursor();
  const { t, i } = parsed as Record<string, unknown>;
  if (typeof t !== 'string' || !TIMESTAMP.test(t)) throw invalidCursor();
  if (typeof i !== 'string' || !UUID.test(i)) throw invalidCursor();
  return { lastSeen: t, id: i };
};

// Last activity in the past 30 days unless asked otherwise; 90 days at most.
export const resolveAlertRange = (
  query: { from?: Date; to?: Date },
  now: Date,
): { from: Date; to: Date } => {
  const to = query.to ?? now;
  const from = query.from ?? new Date(to.getTime() - ALERT_LIMITS.DEFAULT_RANGE_DAYS * DAY_MS);
  if (from.getTime() >= to.getTime()) {
    throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.EVENT_RANGE_INVALID);
  }
  if (to.getTime() - from.getTime() > ALERT_LIMITS.MAX_RANGE_DAYS * DAY_MS) {
    throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.EVENT_RANGE_TOO_LONG);
  }
  return { from, to };
};
