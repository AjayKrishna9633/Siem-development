import type { Severity } from '@/lib/severity.ts';
import { RANGE_OPTIONS, SEVERITY_MIN_LEVEL } from '../constants/events.ts';
import type { EventRange, IEventFilters, IEventQuery } from '../types/event.types.ts';

export const DEFAULT_RANGE: EventRange = '24h';
export const MAX_RANGE_DAYS = 90;
// The API needs three characters to search (its trigram index can't use fewer).
export const MIN_SEARCH_LENGTH = 3;
export const MAX_SEARCH_LENGTH = 100;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const PRESET_MS: Record<Exclude<EventRange, 'custom'>, number> = {
  '1h': HOUR_MS,
  '24h': DAY_MS,
  '7d': 7 * DAY_MS,
  '30d': 30 * DAY_MS,
};

const AGENT_ID = /^\d{3,16}$/;
const GROUP = /^[A-Za-z0-9_.-]{1,64}$/;
const EVENT_ID = /^[1-9]\d{0,18}$/;

export const isEventId = (value: string): boolean => EVENT_ID.test(value);

export const validDate = (value: string | null): string | undefined => {
  if (!value) return undefined;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
};

const isSeverity = (value: string | null): value is Severity =>
  value !== null && value in SEVERITY_MIN_LEVEL && value !== 'low';

// Anything in the URL that isn't valid is dropped rather than sent to the API.
export const filtersFromParams = (params: URLSearchParams): IEventFilters => {
  const range = params.get('range');
  const severity = params.get('severity');
  const agentId = params.get('agent');
  const group = params.get('group');
  const q = params.get('q')?.trim().slice(0, MAX_SEARCH_LENGTH);
  const isCustom = range === 'custom';
  return {
    range: RANGE_OPTIONS.includes(range as EventRange) ? (range as EventRange) : DEFAULT_RANGE,
    ...(isCustom && { from: validDate(params.get('from')), to: validDate(params.get('to')) }),
    ...(isSeverity(severity) && { severity }),
    ...(agentId && AGENT_ID.test(agentId) && { agentId }),
    ...(group && GROUP.test(group) && { group }),
    ...(q && q.length >= MIN_SEARCH_LENGTH && { q }),
  };
};

export const filtersToParams = (filters: IEventFilters): URLSearchParams => {
  const params = new URLSearchParams();
  if (filters.range !== DEFAULT_RANGE) params.set('range', filters.range);
  if (filters.range === 'custom') {
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
  }
  if (filters.severity) params.set('severity', filters.severity);
  if (filters.agentId) params.set('agent', filters.agentId);
  if (filters.group) params.set('group', filters.group);
  if (filters.q) params.set('q', filters.q);
  return params;
};

// A preset has no end: this computer's clock may be behind and would hide the newest events.
export const toQuery = (filters: IEventFilters, now: Date): IEventQuery => {
  const range =
    filters.range === 'custom'
      ? { from: filters.from, to: filters.to }
      : { from: new Date(now.getTime() - PRESET_MS[filters.range]).toISOString() };
  return {
    ...range,
    ...(filters.severity && { minLevel: SEVERITY_MIN_LEVEL[filters.severity] }),
    agentId: filters.agentId,
    group: filters.group,
    q: filters.q,
  };
};

export const rangeError = (filters: IEventFilters, now: Date): string | null => {
  if (filters.range !== 'custom') return null;
  const from = filters.from ? new Date(filters.from).getTime() : null;
  const to = filters.to ? new Date(filters.to).getTime() : now.getTime();
  const start = from ?? to - DAY_MS;
  if (start >= to) return 'The start of the range must be before its end.';
  if (to - start > MAX_RANGE_DAYS * DAY_MS)
    return `Choose a range of ${MAX_RANGE_DAYS} days or less.`;
  return null;
};

export const hasActiveFilters = (filters: IEventFilters): boolean =>
  filters.range !== DEFAULT_RANGE ||
  !!(filters.severity || filters.agentId || filters.group || filters.q);

// T1110 → https://attack.mitre.org/techniques/T1110/, T1110.001 → …/T1110/001/
export const mitreUrl = (techniqueId: string): string | null => {
  const m = /^T(\d{4})(?:\.(\d{3}))?$/.exec(techniqueId);
  if (!m) return null;
  return `https://attack.mitre.org/techniques/T${m[1]}/${m[2] ? `${m[2]}/` : ''}`;
};
