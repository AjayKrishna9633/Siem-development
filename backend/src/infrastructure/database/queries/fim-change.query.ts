import type { IEventCursor } from '../../../application/types/use-case/event.types.ts';
import type { IFimChangeFilter } from '../../../application/types/use-case/fim.types.ts';

// Must match the partial indexes of migration AddFimChangeIndexes exactly (a test compares them):
// the predicate is written into the SQL as it is, never as a bound value, or Postgres can't use
// those indexes.
export const FIM_PREDICATE = `rule_groups @> ARRAY['syscheck']::text[]`;
export const FIM_PATH = `(event -> 'syscheck' ->> 'path')`;
export const FIM_CHANGE = `(event -> 'syscheck' ->> 'event')`;

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

// "Everything under this folder" as a LIKE pattern (the folder already ends in / or \).
export const folderPattern = (folder: string): string => `${escapeLike(folder)}%`;

// A folder filter has two good plans, and Postgres can't tell which applies: it ignores the
// statistics of partial indexes, so it always guesses that few rows match. For a narrow folder
// (/etc/ssh/) the path index finds the few rows quickly. For a broad one (/etc/, nearly every
// change) reading all of them through the path index and sorting takes most of a second with
// 200,000 changes, while walking the time index newest first fills a page at once. The
// repository looks at the newest FOLDER_WALK_PROBE changes first and, when a page of them is in
// the folder, asks for the walk: `|| ''` hides the path from the path index so Postgres uses the
// time index.
//
// The change-type index has the same blind spot: Postgres picks it whenever a type is asked for,
// and with an exact path or a narrow folder that means reading every "modified" change to find
// the few for that path (half a second). So the type is only shown to its index when the path
// filter isn't the selective one; otherwise it is hidden the same way.
export const FOLDER_WALK_PROBE = 5000;

export interface IFimWhereOptions {
  walkFolderByTime?: boolean;
  useChangeIndex?: boolean;
}

export const buildFimWhere = (
  filter: IFimChangeFilter,
  cursor: IEventCursor | null = null,
  options: IFimWhereOptions = {},
): { sql: string; params: unknown[] } => {
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  const clauses = [FIM_PREDICATE, `event_time >= ${param(filter.from)}`];
  if (filter.to) clauses.push(`event_time <= ${param(filter.to)}`);
  if (filter.agentId) clauses.push(`agent_id = ${param(filter.agentId)}`);
  if (filter.change) {
    const change = options.useChangeIndex ? FIM_CHANGE : `(${FIM_CHANGE} || '')`;
    clauses.push(`${change} = ${param(filter.change)}`);
  }
  if (filter.path) clauses.push(`${FIM_PATH} = ${param(filter.path)}`);
  if (filter.folder) {
    const path = options.walkFolderByTime ? `(${FIM_PATH} || '')` : FIM_PATH;
    clauses.push(`${path} LIKE ${param(folderPattern(filter.folder))}`);
  }
  if (cursor) {
    clauses.push(
      `(event_time, id) < (${param(cursor.eventTime)}::timestamptz, ${param(cursor.id)}::bigint)`,
    );
  }
  return { sql: `WHERE ${clauses.join(' AND ')}`, params };
};
