import type { IEventCursor } from '../../../application/types/use-case/event.types.ts';
import type { IFimChangeFilter } from '../../../application/types/use-case/fim.types.ts';

// Must match the partial indexes of migration AddFimChangeIndexes exactly (a test compares them):
// the predicate is written into the SQL as it is, never as a bound value, or Postgres can't use
// those indexes.
export const FIM_PREDICATE = `rule_groups @> ARRAY['syscheck']::text[]`;
export const FIM_PATH = `(event -> 'syscheck' ->> 'path')`;

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

export const buildFimWhere = (
  filter: IFimChangeFilter,
  cursor: IEventCursor | null = null,
): { sql: string; params: unknown[] } => {
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  const clauses = [
    FIM_PREDICATE,
    `event_time >= ${param(filter.from)}`,
    `event_time <= ${param(filter.to)}`,
  ];
  if (filter.agentId) clauses.push(`agent_id = ${param(filter.agentId)}`);
  if (filter.change) clauses.push(`event -> 'syscheck' ->> 'event' = ${param(filter.change)}`);
  if (filter.path) clauses.push(`${FIM_PATH} = ${param(filter.path)}`);
  if (filter.folder) clauses.push(`${FIM_PATH} LIKE ${param(`${escapeLike(filter.folder)}%`)}`);
  if (cursor) {
    clauses.push(
      `(event_time, id) < (${param(cursor.eventTime)}::timestamptz, ${param(cursor.id)}::bigint)`,
    );
  }
  return { sql: `WHERE ${clauses.join(' AND ')}`, params };
};
