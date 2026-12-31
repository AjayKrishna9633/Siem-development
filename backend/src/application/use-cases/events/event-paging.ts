import type { IEventCursor, IEventPage, ISecurityEvent } from '../../types/use-case/event.types.ts';
import { EVENT_QUERY_LIMITS } from '../../../domain/constants/events.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { resolveTimeRange, type ITimeRange } from '../shared/time-range.ts';
import { isCursorTime } from '../shared/cursor-time.ts';

const HOUR_MS = 3_600_000;
const DIGITS = /^\d{1,19}$/;
const MAX_BIGINT = 9_223_372_036_854_775_807n;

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
  if (!isCursorTime(t)) throw invalidCursor();
  if (typeof i !== 'string' || !DIGITS.test(i) || BigInt(i) > MAX_BIGINT) throw invalidCursor();
  return { eventTime: t, id: i };
};

// rows holds one more than the page when there are older ones.
export const toEventPage = (rows: readonly ISecurityEvent[], limit: number): IEventPage => {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > limit && last
        ? encodeEventCursor({ eventTime: last.eventTime, id: last.id })
        : null,
  };
};

// The last 24 hours unless asked otherwise; never more than 90 days, so a query only ever touches
// a bounded number of daily partitions.
export const resolveEventRange = (query: { from?: Date; to?: Date }, now: Date): ITimeRange =>
  resolveTimeRange(query, now, {
    defaultMs: EVENT_QUERY_LIMITS.DEFAULT_RANGE_HOURS * HOUR_MS,
    maxDays: EVENT_QUERY_LIMITS.MAX_RANGE_DAYS,
  });
