import type {
  IEventCursor,
  IEventFilter,
} from '../../../application/types/use-case/event.types.ts';

// The text free-text search looks in. Must stay identical to the expression the trigram index
// was built on (migration AddSecurityEventSearch, EVENT_SEARCH_TEXT_V1), or searches scan every
// row of the range instead of using the index. A test compares the two.
export const EVENT_SEARCH_TEXT = `(coalesce(rule_description, '') || ' ' || agent_name || ' ' || coalesce(src_ip, '') || ' ' || coalesce(src_user, '') || ' ' || coalesce(dst_user, '') || ' ' || coalesce(event ->> 'full_log', ''))`;

export interface IEventWhere {
  sql: string;
  // Values for $1, $2, ...; caller input is never put into the SQL itself.
  params: unknown[];
}

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

export const buildEventWhere = (
  filter: IEventFilter,
  cursor: IEventCursor | null = null,
): IEventWhere => {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  // The start of the range comes first and is always there: it limits the partitions scanned.
  clauses.push(`event_time >= ${param(filter.from)}`);
  if (filter.to) clauses.push(`event_time <= ${param(filter.to)}`);
  if (filter.agentId) clauses.push(`agent_id = ${param(filter.agentId)}`);
  if (filter.minLevel !== undefined) clauses.push(`rule_level >= ${param(filter.minLevel)}`);
  if (filter.ruleId) clauses.push(`rule_id = ${param(filter.ruleId)}`);
  if (filter.group) clauses.push(`rule_groups @> ARRAY[${param(filter.group)}]::text[]`);
  if (filter.mitre) clauses.push(`mitre_ids @> ARRAY[${param(filter.mitre)}]::text[]`);
  if (filter.q) clauses.push(`${EVENT_SEARCH_TEXT} ILIKE ${param(`%${escapeLike(filter.q)}%`)}`);
  if (cursor) {
    // Bound as text to keep microseconds; matches the index order.
    clauses.push(
      `(event_time, id) < (${param(cursor.eventTime)}::timestamptz, ${param(cursor.id)}::bigint)`,
    );
  }
  return { sql: `WHERE ${clauses.join(' AND ')}`, params };
};
