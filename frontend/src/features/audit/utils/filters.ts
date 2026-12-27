import { isUuid } from '@/utils/validation.ts';
import { CATEGORY_LABELS, OUTCOME_LABELS, RANGE_OPTIONS } from '../constants/actionLabels.ts';
import type {
  AuditCategory,
  AuditOutcome,
  AuditRange,
  IAuditFilters,
  IAuditQuery,
} from '../types/audit.types.ts';

export const DEFAULT_RANGE: AuditRange = '7d';
export const MAX_RANGE_DAYS = 90;
export const MAX_SEARCH_LENGTH = 100;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

const PRESET_MS: Record<Exclude<AuditRange, 'custom'>, number> = {
  '24h': DAY_MS,
  '7d': 7 * DAY_MS,
  '30d': 30 * DAY_MS,
};

const validDate = (value: string | null): string | undefined => {
  if (!value) return undefined;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
};

export const filtersFromParams = (params: URLSearchParams): IAuditFilters => {
  const range = params.get('range');
  const category = params.get('category');
  const outcome = params.get('outcome');
  const actorId = params.get('actor');
  const q = params.get('q')?.trim().slice(0, MAX_SEARCH_LENGTH);

  const isCustom = range === 'custom';
  return {
    range: RANGE_OPTIONS.includes(range as AuditRange) ? (range as AuditRange) : DEFAULT_RANGE,
    ...(isCustom && { from: validDate(params.get('from')), to: validDate(params.get('to')) }),
    ...(category && category in CATEGORY_LABELS && { category: category as AuditCategory }),
    ...(outcome && outcome in OUTCOME_LABELS && { outcome: outcome as AuditOutcome }),
    ...(actorId && isUuid(actorId) && { actorId }),
    ...(q && { q }),
  };
};

export const filtersToParams = (filters: IAuditFilters): URLSearchParams => {
  const params = new URLSearchParams();
  if (filters.range !== DEFAULT_RANGE) params.set('range', filters.range);
  if (filters.range === 'custom') {
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
  }
  if (filters.category) params.set('category', filters.category);
  if (filters.outcome) params.set('outcome', filters.outcome);
  if (filters.actorId) params.set('actor', filters.actorId);
  if (filters.q) params.set('q', filters.q);
  return params;
};

// The page showing what happened between two moments, both included. Times are stored to the
// microsecond and a Date cuts that off, so the end is moved past the last entry. That also keeps a
// single moment a valid range.
export const auditRangePath = (first: string, last: string): string => {
  const to = new Date(new Date(last).getTime() + 1000).toISOString();
  const params = filtersToParams({ range: 'custom', from: new Date(first).toISOString(), to });
  return `/audit?${params.toString()}`;
};

// A preset has no end: the server uses its own clock, and this computer's may be behind it and
// hide the newest entries.
export const toQuery = (filters: IAuditFilters, now: Date): IAuditQuery => {
  const range =
    filters.range === 'custom'
      ? { from: filters.from, to: filters.to }
      : { from: new Date(now.getTime() - PRESET_MS[filters.range]).toISOString() };

  return {
    ...range,
    actorId: filters.actorId,
    category: filters.category,
    outcome: filters.outcome,
    q: filters.q,
  };
};

export const rangeError = (filters: IAuditFilters, now: Date): string | null => {
  if (filters.range !== 'custom') return null;

  const from = filters.from ? new Date(filters.from).getTime() : null;
  const to = filters.to ? new Date(filters.to).getTime() : now.getTime();
  const start = from ?? to - PRESET_MS['7d'];

  if (start >= to) return 'The start of the range must be before its end.';
  if (to - start > MAX_RANGE_DAYS * DAY_MS) {
    return `Choose a range of ${MAX_RANGE_DAYS} days or less.`;
  }
  return null;
};

export const hasActiveFilters = (filters: IAuditFilters): boolean =>
  filters.range !== DEFAULT_RANGE ||
  !!(filters.category || filters.outcome || filters.actorId || filters.q);

// Shared with the events page.
export { isoToLocalInput, localInputToIso } from '@/utils/localDateInput.ts';
