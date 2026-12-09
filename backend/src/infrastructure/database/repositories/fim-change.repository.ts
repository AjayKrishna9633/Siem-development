import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IFimChangeRepository } from '../../../application/interfaces/repositories/fim-change.repository.interface.ts';
import type { IEventCursor } from '../../../application/types/use-case/event.types.ts';
import type {
  IFimChange,
  IFimChangeDetail,
  IFimChangeFilter,
} from '../../../application/types/use-case/fim.types.ts';
import { parseFimAlert } from '../../integrations/wazuh/wazuh-fim.parsers.ts';
import {
  buildFimWhere,
  FIM_PATH,
  FIM_PREDICATE,
  FOLDER_WALK_PROBE,
  folderPattern,
} from '../queries/fim-change.query.ts';

// The time as text keeps microseconds for the cursor. ORDER BY names the table's columns: the
// id and time are selected as text under their own names (see security-event.repository.ts).
const COLUMNS = `
  id::text AS id, to_char(event_time AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS event_time,
  agent_id, agent_name, rule_id, rule_level, rule_description, mitre_ids, event`;

interface IRow {
  id: string;
  event_time: string;
  agent_id: string;
  agent_name: string;
  rule_id: string;
  rule_level: number;
  rule_description: string | null;
  mitre_ids: string[];
  event: Record<string, unknown>;
}

const toChange = (row: IRow): IFimChange | null => {
  const fim = parseFimAlert(row.event);
  if (!fim) return null;
  return {
    id: row.id,
    eventTime: row.event_time,
    agentId: row.agent_id,
    agentName: row.agent_name,
    ...fim,
    ruleId: row.rule_id,
    ruleLevel: row.rule_level,
    ruleDescription: row.rule_description,
    mitreIds: row.mitre_ids,
  };
};

@injectable()
export class PostgresFimChangeRepository implements IFimChangeRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async findPage(
    filter: IFimChangeFilter,
    cursor: IEventCursor | null,
    limit: number,
  ): Promise<IFimChange[]> {
    const denseFolder = filter.folder
      ? await this.folderFillsPageNewestFirst(filter, cursor, limit)
      : false;
    const where = buildFimWhere(filter, cursor, {
      walkFolderByTime: denseFolder,
      useChangeIndex: !filter.path && (!filter.folder || denseFolder),
    });
    const rows = await this._db.query<IRow[]>(
      `SELECT ${COLUMNS}
         FROM security_events
         ${where.sql}
        ORDER BY security_events.event_time DESC, security_events.id DESC
        LIMIT $${where.params.length + 1}`,
      [...where.params, limit],
    );
    // A FIM alert of a shape the parser doesn't know is left out rather than shown half-empty;
    // it's still on the Events page.
    return rows.map(toChange).filter((c): c is IFimChange => c !== null);
  }

  // Whether walking newest first will fill the page quickly: it will if at least a page of the
  // newest FOLDER_WALK_PROBE changes that match the other filters are in the folder, because the
  // walk then stops within those rows. Otherwise the folder is a small share of the changes and the
  // path index finds them faster. Bounded either way: at most FOLDER_WALK_PROBE rows are read.
  private async folderFillsPageNewestFirst(
    filter: IFimChangeFilter,
    cursor: IEventCursor | null,
    limit: number,
  ): Promise<boolean> {
    const { folder, ...others } = filter;
    const where = buildFimWhere(others, cursor, { useChangeIndex: true });
    const like = where.params.length + 1;
    const [row] = await this._db.query<{ n: number }[]>(
      `SELECT count(*) FILTER (WHERE path LIKE $${like})::int AS n
         FROM (SELECT ${FIM_PATH} AS path FROM security_events ${where.sql}
                ORDER BY security_events.event_time DESC, security_events.id DESC
                LIMIT ${FOLDER_WALK_PROBE}) AS newest`,
      [...where.params, folderPattern(folder ?? '')],
    );
    return (row?.n ?? 0) >= limit;
  }

  async findById(id: string): Promise<IFimChangeDetail | null> {
    const [row] = await this._db.query<IRow[]>(
      `SELECT ${COLUMNS} FROM security_events WHERE id = $1::bigint AND ${FIM_PREDICATE}`,
      [id],
    );
    const change = row ? toChange(row) : null;
    return change && row ? { ...change, raw: row.event } : null;
  }
}
