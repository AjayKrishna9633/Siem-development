import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// "The last 90 days" is counted back from the caller's clock, which can be behind this one.
const CLOCK_SLACK_MS = HOUR_MS;

export interface ITimeRange {
  from: Date;
  // None: up to the newest row, whatever its time.
  to?: Date;
}

// For rows stamped with the Wazuh manager's time. A range with no end stays open: ending it at
// this server's time would hide the newest rows when the manager's clock is ahead.
export const resolveTimeRange = (
  query: { from?: Date; to?: Date },
  now: Date,
  limits: { defaultMs: number; maxDays: number },
): ITimeRange => {
  const { to } = query;
  const end = (to ?? now).getTime();
  const from = query.from ?? new Date(end - limits.defaultMs);
  if (to && from.getTime() >= end) {
    throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.EVENT_RANGE_INVALID);
  }
  const maxMs = limits.maxDays * DAY_MS + (to ? 0 : CLOCK_SLACK_MS);
  if (end - from.getTime() > maxMs) {
    throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.EVENT_RANGE_TOO_LONG);
  }
  return { from, ...(to && { to }) };
};
