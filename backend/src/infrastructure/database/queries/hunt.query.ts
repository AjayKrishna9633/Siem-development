import type { IEventCursor } from '../../../application/types/use-case/event.types.ts';
import type { IHuntFilter } from '../../../application/types/use-case/hunt.types.ts';
import { RuleSource } from '../../../domain/enums/DetectionRule.ts';
import { buildRuleWhere } from './rule-condition.query.ts';
import { buildEventWhere, type IEventWhere } from './security-event.query.ts';

// The Events page's range, text search and cursor, plus a rule's conditions, over
// security_events e. The rule engine's own query is no use here: it leaves out events that have
// no value to group by.
export const buildHuntWhere = (
  { conditions, from, to, q }: IHuntFilter,
  cursor: IEventCursor | null,
): IEventWhere => {
  const { sql, params } = buildEventWhere({ from, to, q }, cursor);
  // Adds its values to params, so its placeholders carry on from the ones above.
  const matches = buildRuleWhere(RuleSource.EVENTS, conditions, params);
  return { sql: `${sql} AND ${matches}`, params };
};
