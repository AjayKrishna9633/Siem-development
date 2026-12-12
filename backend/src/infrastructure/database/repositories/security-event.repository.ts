import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { ISecurityEventRepository } from '../../../application/interfaces/repositories/security-event.repository.interface.ts';
import type {
  IEventCursor,
  IEventFilter,
  ISecurityEvent,
  ISecurityEventDetail,
} from '../../../application/types/use-case/event.types.ts';
import { buildEventWhere } from '../queries/security-event.query.ts';

// Times read as text: a JS Date would drop microseconds, and the cursor needs them. The id and
// time are selected as text under their column names, so ORDER BY must name the table's columns
// (security_events.id): a bare "id" would sort by the text alias ("99" after "100") and lose the
// index order.
const utcText = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

const LIST_COLUMNS = `
  id::text AS id, ${utcText('event_time')} AS event_time,
  rule_id, rule_level, rule_description, rule_groups, mitre_ids, mitre_tactics,
  agent_id, agent_name, agent_ip, src_ip, src_user, dst_user, location, decoder`;

export interface IEventRow {
  id: string;
  event_time: string;
  rule_id: string;
  rule_level: number;
  rule_description: string | null;
  rule_groups: string[];
  mitre_ids: string[];
  mitre_tactics: string[];
  agent_id: string;
  agent_name: string;
  agent_ip: string | null;
  src_ip: string | null;
  src_user: string | null;
  dst_user: string | null;
  location: string;
  decoder: string;
}

interface IEventDetailRow extends IEventRow {
  received_at: string;
  manager_name: string;
  event: Record<string, unknown>;
}

export const toEvent = (r: IEventRow): ISecurityEvent => ({
  id: r.id,
  eventTime: r.event_time,
  ruleId: r.rule_id,
  ruleLevel: r.rule_level,
  ruleDescription: r.rule_description,
  ruleGroups: r.rule_groups,
  mitreIds: r.mitre_ids,
  mitreTactics: r.mitre_tactics,
  agentId: r.agent_id,
  agentName: r.agent_name,
  agentIp: r.agent_ip,
  srcIp: r.src_ip,
  srcUser: r.src_user,
  dstUser: r.dst_user,
  location: r.location,
  decoder: r.decoder,
});

@injectable()
export class PostgresSecurityEventRepository implements ISecurityEventRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async findPage(
    filter: IEventFilter,
    cursor: IEventCursor | null,
    limit: number,
  ): Promise<ISecurityEvent[]> {
    const where = buildEventWhere(filter, cursor);
    const rows = await this._db.query<IEventRow[]>(
      `SELECT ${LIST_COLUMNS}
         FROM security_events
         ${where.sql}
        ORDER BY security_events.event_time DESC, security_events.id DESC
        LIMIT $${where.params.length + 1}`,
      [...where.params, limit],
    );
    return rows.map(toEvent);
  }

  async findById(id: string): Promise<ISecurityEventDetail | null> {
    const [row] = await this._db.query<IEventDetailRow[]>(
      `SELECT ${LIST_COLUMNS}, ${utcText('received_at')} AS received_at, manager_name, event
         FROM security_events
        WHERE id = $1::bigint`,
      [id],
    );
    return row
      ? {
          ...toEvent(row),
          receivedAt: row.received_at,
          managerName: row.manager_name,
          event: row.event,
        }
      : null;
  }
}
