import type { IEventCursor } from '../../types/use-case/event.types.ts';
import { EVENT_QUERY_LIMITS } from '../../../domain/constants/events.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { DAY_MS, HOUR_MS } from '../../../domain/constants/time.ts';
import { CURSOR_TIMESTAMP } from '../../../domain/constants/paging.ts';

const BIGINT = /^\d{1,19}$/;

export const encodeEventCursor = (cursor: IEventCursor): string =>
  Buffer.from(JSON.stringify({ t: cursor.eventTime, i: cursor.id })).toString('base64url');

const invalidCursor = () =>
  new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.EVENT_CURSOR_INVALID);

export const decodeEventCursor = (raw: string): IEventCursor => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (typeof parsed !== 'object' || parsed === null) throw invalidCursor();
  const { t, i } = parsed as Record<string, unknown>;
  if (typeof t !== 'string' || !CURSOR_TIMESTAMP.test(t)) throw invalidCursor();
  if (typeof i !== 'string' || !BIGINT.test(i)) throw invalidCursor();
  return { eventTime: t, id: i };
};

// The last 24 hours unless asked otherwise; never more than 90 days, so a query only ever touches
// a bounded number of daily partitions.
export const resolveEventRange = (
  query: { from?: Date; to?: Date },
  now: Date,
): { from: Date; to: Date } => {
  const to = query.to ?? now;
  const from =
    query.from ?? new Date(to.getTime() - EVENT_QUERY_LIMITS.DEFAULT_RANGE_HOURS * HOUR_MS);
  if (from.getTime() >= to.getTime()) {
    throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.EVENT_RANGE_INVALID);
  }
  if (to.getTime() - from.getTime() > EVENT_QUERY_LIMITS.MAX_RANGE_DAYS * DAY_MS) {
    throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.EVENT_RANGE_TOO_LONG);
  }
  return { from, to };
};
