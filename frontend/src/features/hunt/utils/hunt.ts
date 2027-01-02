import {
  MAX_SEARCH_LENGTH,
  MIN_SEARCH_LENGTH,
  PRESET_MS,
  RANGE_OPTIONS,
  rangeError,
  validDate,
  type EventRange,
} from '@/features/events';
import {
  conditionDrafts,
  conditionErrors,
  newCondition,
  readConditions,
  toCondition,
  type RuleErrors,
} from '@/features/rules';
import type { IHunt, IHuntDraft, IHuntQuery, ISavedHunt } from '../types/hunt.types.ts';

export const DEFAULT_RANGE: EventRange = '7d';
// nginx refuses an address over 8 KB, and later requests too, because browsers send the address
// along with them. So a longer hunt could be searched, but not refreshed or shared.
export const MAX_LINK_LENGTH = 6000;

const SOURCE = 'events';

export interface IHuntLink {
  hunt: IHunt;
  // Something in the link wasn't valid and was left out, so this may find more than was meant.
  incomplete: boolean;
}

export const huntFromParams = (params: URLSearchParams): IHuntLink => {
  const { conditions, ok } = readConditions(SOURCE, params.get('conditions'));

  const rawText = params.get('q');
  const text = rawText?.trim() ?? '';
  const goodText = text.length >= MIN_SEARCH_LENGTH && text.length <= MAX_SEARCH_LENGTH;

  const rawRange = params.get('range');
  const goodRange = RANGE_OPTIONS.includes(rawRange as EventRange);
  const range = goodRange ? (rawRange as EventRange) : DEFAULT_RANGE;

  const custom = range === 'custom';
  const [rawFrom, rawTo] = custom ? [params.get('from'), params.get('to')] : [null, null];
  const from = validDate(rawFrom);
  const to = validDate(rawTo);

  return {
    hunt: {
      conditions,
      ...(goodText && { q: text }),
      range,
      ...(from && { from }),
      ...(to && { to }),
    },
    incomplete:
      !ok ||
      (rawText !== null && !goodText) ||
      (rawRange !== null && !goodRange) ||
      (rawFrom !== null && !from) ||
      (rawTo !== null && !to),
  };
};

export const huntToParams = (hunt: IHunt): URLSearchParams => {
  const params = new URLSearchParams();
  if (hunt.conditions.length > 0) {
    // Always in this order, so equal hunts have equal links.
    const conditions = hunt.conditions.map(({ field, op, value }) => ({ field, op, value }));
    params.set('conditions', JSON.stringify(conditions));
  }
  if (hunt.q) params.set('q', hunt.q);
  if (hunt.range !== DEFAULT_RANGE) params.set('range', hunt.range);
  if (hunt.range === 'custom') {
    if (hunt.from) params.set('from', hunt.from);
    if (hunt.to) params.set('to', hunt.to);
  }
  return params;
};

export const huntOfSaved = ({ conditions, q, range }: ISavedHunt): IHunt => ({
  conditions,
  range,
  ...(q && { q }),
});

// Identifies a hunt.
export const huntKey = (hunt: IHunt): string => huntToParams(hunt).toString();

export const draftOf = ({ conditions, q, ...range }: IHunt): IHuntDraft => ({
  ...range,
  q: q ?? '',
  conditions: conditions.length > 0 ? conditionDrafts(conditions) : [newCondition(SOURCE)],
});

export const huntOf = ({ conditions, q, ...range }: IHuntDraft): IHunt => ({
  ...range,
  conditions: conditions.map((c) => toCondition(SOURCE, c)),
  ...(q.trim() && { q: q.trim() }),
});

export const huntErrors = (hunt: IHunt, now: Date): RuleErrors => {
  const range = rangeError(hunt, now);
  return {
    ...conditionErrors(hunt.conditions),
    ...(hunt.q &&
      hunt.q.length < MIN_SEARCH_LENGTH && {
        q: `Type at least ${MIN_SEARCH_LENGTH} characters, or leave it empty`,
      }),
    ...(range && { range }),
  };
};

// A preset has no end: this computer's clock may be behind and would hide the newest events.
export const huntQuery = (hunt: IHunt, now: Date): Omit<IHuntQuery, 'limit' | 'cursor'> => ({
  conditions: hunt.conditions,
  q: hunt.q,
  ...(hunt.range === 'custom'
    ? { from: hunt.from, to: hunt.to }
    : { from: new Date(now.getTime() - PRESET_MS[hunt.range]).toISOString() }),
});
