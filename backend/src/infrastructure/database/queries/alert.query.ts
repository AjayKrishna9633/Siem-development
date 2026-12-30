import type {
  IAlertCursor,
  IAlertFilter,
} from '../../../application/types/use-case/alert.types.ts';
import { AlertStatus } from '../../../domain/enums/AlertStatus.ts';

const utcText = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

export const ALERT_COLUMNS = `
  a.id, a.source, a.rule_id, a.rule_ref, a.rule_name, a.group_key, a.rule_level, a.rule_description,
  a.severity,  a.agent_id, a.agent_name, a.mitre_ids, a.count,
  ${utcText('a.first_seen')} AS first_seen, ${utcText('a.last_seen')} AS last_seen,
  a.last_event_id::text AS last_event_id, ${utcText('a.last_event_time')} AS last_event_time,
  a.status, a.assignee_id, COALESCE(u.username, u.email) AS assignee_name, a.escalated,
  ${utcText('a.notified_at')} AS notified_at, a.version,
  ${utcText('a.created_at')} AS created_at, ${utcText('a.updated_at')} AS updated_at`;

export const ALERT_FROM = `alerts a LEFT JOIN users u ON u.id = a.assignee_id`;

// Written as literals so a partial index's WHERE (open statuses) is matched; taken from the enum,
// never from the request.
const statusList = (statuses: AlertStatus[]): string =>
  Object.values(AlertStatus)
    .filter((s) => statuses.includes(s))
    .map((s) => `'${s}'`)
    .join(', ');

export interface IAlertSql {
  sql: string;
  params: unknown[];
}

const bindParams = () => {
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  return { params, param };
};

const filterClauses = (filter: IAlertFilter, param: (value: unknown) => string): string[] => {
  const clauses: string[] = [];
  clauses.push(`a.status IN (${statusList(filter.statuses)})`);
  clauses.push(`a.last_seen >= ${param(filter.from)}`);
  if (filter.to) clauses.push(`a.last_seen <= ${param(filter.to)}`);
  if (filter.severities.length)
    clauses.push(`a.severity = ANY(${param(filter.severities)}::text[])`);
  if (filter.agentId) clauses.push(`a.agent_id = ${param(filter.agentId)}`);
  // The literal source lets the partial index IDX_alerts_rule_group be used.
  if (filter.ruleRef) clauses.push(`a.source = 'rule' AND a.rule_ref = ${param(filter.ruleRef)}`);
  if (filter.assigneeId) clauses.push(`a.assignee_id = ${param(filter.assigneeId)}`);
  if (filter.unassigned) clauses.push(`a.assignee_id IS NULL`);
  if (filter.escalated !== undefined) clauses.push(`a.escalated = ${param(filter.escalated)}`);
  if (filter.technique) {
    const { ids, parents, except } = filter.technique;
    clauses.push(`EXISTS (
      SELECT 1 FROM unnest(a.mitre_ids) AS m(id)
       WHERE m.id = ANY(${param(ids)}::text[])
          OR (m.id ~ '^T[0-9]{4}[.][0-9]{3}$'
              AND split_part(m.id, '.', 1) = ANY(${param(parents)}::text[])
              AND m.id <> ALL(${param(except)}::text[])))`);
  }
  return clauses;
};

export const buildAlertPageQuery = (
  filter: IAlertFilter,
  cursor: IAlertCursor | null,
  limit: number,
): IAlertSql => {
  const { params, param } = bindParams();
  const clauses = filterClauses(filter, param);
  if (cursor) {
    clauses.push(
      `(a.last_seen, a.id) < (${param(cursor.lastSeen)}::timestamptz, ${param(cursor.id)}::uuid)`,
    );
  }
  return {
    sql: `SELECT ${ALERT_COLUMNS}
            FROM ${ALERT_FROM}
           WHERE ${clauses.join(' AND ')}
           ORDER BY a.last_seen DESC, a.id DESC
           LIMIT ${param(limit)}`,
    params,
  };
};

export const buildAlertTechniquesQuery = (filter: IAlertFilter): IAlertSql => {
  const { params, param } = bindParams();
  return {
    sql: `SELECT a.mitre_ids, a.severity, count(*)::int AS count
            FROM alerts a
           WHERE ${filterClauses(filter, param).join(' AND ')}
           GROUP BY a.mitre_ids, a.severity`,
    params,
  };
};

// $1 the signed-in user.
export const ALERT_SUMMARY_SQL = `
  SELECT severity, count(*)::int AS total,
         count(*) FILTER (WHERE assignee_id IS NULL)::int AS unassigned,
         count(*) FILTER (WHERE escalated)::int AS escalated,
         count(*) FILTER (WHERE assignee_id = $1)::int AS mine
    FROM alerts
   WHERE status IN ('new', 'acknowledged', 'investigating')
   GROUP BY severity`;

export const OPEN_ALERTS_BY_AGENT_SQL = `
  SELECT agent_id, severity, count(*)::int AS count
    FROM alerts
   WHERE status IN ('new', 'acknowledged', 'investigating')
   GROUP BY agent_id, severity`;

// $1 alert, then optionally $2 time and $3 id of the cursor; the limit last.
export const alertEventsSql = (withCursor: boolean): string => `
  SELECT ae.event_id::text AS link_id, ${utcText('ae.event_time')} AS link_time,
         se.id::text AS id, ${utcText('se.event_time')} AS event_time,
         se.rule_id, se.rule_level, se.rule_description, se.rule_groups, se.mitre_ids,
         se.mitre_tactics, se.agent_id, se.agent_name, se.agent_ip, se.src_ip, se.src_user,
         se.dst_user, se.location, se.decoder
    FROM alert_events ae
    LEFT JOIN security_events se ON se.id = ae.event_id AND se.event_time = ae.event_time
   WHERE ae.alert_id = $1
     ${withCursor ? 'AND (ae.event_time, ae.event_id) < ($2::timestamptz, $3::bigint)' : ''}
   ORDER BY ae.event_time DESC, ae.event_id DESC
   LIMIT ${withCursor ? '$4' : '$2'}`;

// IDX_audit_logs_target. $1 alert id, $2 limit.
export const ALERT_HISTORY_SQL = `
  SELECT id, ${utcText('occurred_at')} AS occurred_at, actor_username, actor_role, action, metadata
    FROM audit_logs
   WHERE target_type = 'alert' AND target_id = $1
   ORDER BY occurred_at DESC, id DESC
   LIMIT $2`;

export const NOTE_COLUMNS = `id, author_id, author_name, body, ${utcText('created_at')} AS created_at`;
