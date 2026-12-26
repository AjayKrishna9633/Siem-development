import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import { RULE_ENGINE } from '../../../domain/constants/detection-rules.ts';
import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import {
  RuleSource,
  type RuleGroupBy,
  type RuleType,
} from '../../../domain/enums/DetectionRule.ts';
import { microsOf, microsText } from '../../../domain/policies/micro-time.policy.ts';
import { byTime } from '../../../domain/policies/rule-grouping.policy.ts';
import type {
  IHitSpan,
  IRuleCondition,
  IRuleHit,
} from '../../../domain/types/detection-rule.types.ts';
import type {
  IRuleBatch,
  IRuleEvaluationRepository,
} from '../../../application/interfaces/repositories/rule-evaluation.repository.interface.ts';
import type {
  ILockedRule,
  IRuleOpenAlert,
  IStoredRule,
  RuleRange,
} from '../../../application/types/use-case/detection-rule.types.ts';
import {
  AUDIT_RANGE_SQL,
  RULE_LAST_CLOSED_SQL,
  RULE_OPEN_ALERTS_SQL,
  ruleHitsQuery,
  ruleLookBackQuery,
  type IRuleQuery,
} from '../queries/rule-evaluation.query.ts';
import type { ILockedRuleRow, IRuleHitRow, IRuleOpenAlertRow } from '../rows/detection-rule.row.ts';
import { PostgresNewAlertNotificationQueue } from './alert-notification-queue.ts';

const toRule = (r: ILockedRuleRow): ILockedRule => ({
  id: r.id,
  name: r.name,
  description: r.description,
  type: r.type as RuleType,
  source: r.source as RuleSource,
  // Checked by buildRuleWhere before use.
  conditions: r.conditions as IRuleCondition[],
  groupBy: r.group_by as RuleGroupBy,
  thresholdCount: r.threshold_count,
  windowMinutes: r.window_minutes,
  severity: r.severity as AlertSeverity,
  mitreIds: r.mitre_ids,
  lastError: r.last_error,
});

const toHit = (r: IRuleHitRow): IRuleHit => ({
  id: r.id,
  key: r.key,
  at: microsOf(r.at),
  agentId: r.agent_id,
  agentName: r.agent_name,
  location: r.location,
});

const endsOf = (hits: readonly IRuleHit[]): { first: IRuleHit; last: IRuleHit } => {
  const sorted = [...hits].sort(byTime);
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (!first || !last) throw new Error('An alert needs at least one event');
  return { first, last };
};

class PostgresRuleBatch extends PostgresNewAlertNotificationQueue implements IRuleBatch {
  async lockRule(ruleId: string): Promise<ILockedRule | null> {
    // This transaction only. One slow rule must not hold up the rest for long.
    await this._tx.query(`SET LOCAL statement_timeout = ${RULE_ENGINE.STATEMENT_TIMEOUT_MS}`);
    const [row] = await this._tx.query<ILockedRuleRow[]>(
      `SELECT id, name, description, type, source, conditions, group_by, threshold_count,
              window_minutes, severity, mitre_ids, last_error
         FROM detection_rules
        WHERE id = $1 AND enabled AND archived_at IS NULL
          FOR UPDATE`,
      [ruleId],
    );
    return row ? toRule(row) : null;
  }

  async nextRange(rule: IStoredRule): Promise<{ range: RuleRange; more: boolean } | null> {
    return rule.source === RuleSource.EVENTS
      ? this.nextEvents(rule.id)
      : this.nextAuditRows(rule.id);
  }

  async readHits(rule: IStoredRule, range: RuleRange): Promise<IRuleHit[]> {
    return this.hits(ruleHitsQuery(rule, range));
  }

  async lookBack(
    rule: IStoredRule,
    range: RuleRange,
    keys: readonly string[],
    span: IHitSpan,
  ): Promise<IRuleHit[]> {
    return this.hits(ruleLookBackQuery(rule, range, keys, span));
  }

  async openAlerts(
    ruleId: string,
    keys: readonly string[],
    span: IHitSpan,
  ): Promise<IRuleOpenAlert[]> {
    const rows = await this._tx.query<IRuleOpenAlertRow[]>(RULE_OPEN_ALERTS_SQL, [
      ruleId,
      keys,
      microsText(span.first),
      microsText(span.last),
    ]);
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      agentId: r.agent_id,
      first: microsOf(r.first_seen),
      last: microsOf(r.last_seen),
    }));
  }

  async lastClosed(ruleId: string, keys: readonly string[]): Promise<Map<string, number>> {
    const rows = await this._tx.query<{ key: string; last_seen: string }[]>(RULE_LAST_CLOSED_SQL, [
      ruleId,
      keys,
    ]);
    return new Map(rows.map((r) => [r.key, microsOf(r.last_seen)]));
  }

  async createAlert(rule: IStoredRule, key: string, hits: readonly IRuleHit[]): Promise<string> {
    const { first, last } = endsOf(hits);
    const isEvents = rule.source === RuleSource.EVENTS;
    const oneAgent = hits.every((h) => h.agentId === last.agentId);
    const [row] = await this._tx.query<{ id: string }[]>(
      `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, rule_description, severity,
                           mitre_ids, group_key, agent_id, agent_name, count, first_seen, last_seen,
                           last_event_id, last_event_time)
       VALUES ('rule', $1::text, $1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING id`,
      [
        rule.id,
        rule.name,
        rule.description,
        rule.severity,
        rule.mitreIds,
        key,
        oneAgent ? last.agentId : null,
        oneAgent ? last.agentName : null,
        hits.length,
        microsText(first.at),
        microsText(last.at),
        isEvents ? last.id : null,
        isEvents ? microsText(last.at) : null,
      ],
    );
    if (!row) throw new Error('Creating the alert returned nothing');
    if (isEvents) await this.link(row.id, hits);
    return row.id;
  }

  async extendAlert(
    rule: IStoredRule,
    alert: IRuleOpenAlert,
    hits: readonly IRuleHit[],
  ): Promise<void> {
    const isEvents = rule.source === RuleSource.EVENTS;
    // Audit rows have no links; the cursor alone keeps them from counting twice.
    const added = isEvents ? await this.link(alert.id, hits) : hits.length;
    if (added === 0) return;
    const { first, last } = endsOf(hits);
    const otherAgent = hits.some((h) => h.agentId !== alert.agentId);
    // Repeats never move version: analysts' pending changes stay valid.
    await this._tx.query(
      `UPDATE alerts
          SET count = count + $2,
              first_seen = LEAST(first_seen, $3::timestamptz),
              last_seen = GREATEST(last_seen, $4::timestamptz),
              last_event_id = CASE WHEN $5::bigint IS NOT NULL AND $4::timestamptz >= last_event_time
                                   THEN $5::bigint ELSE last_event_id END,
              last_event_time = CASE WHEN $5::bigint IS NOT NULL
                                     THEN GREATEST(last_event_time, $4::timestamptz)
                                     ELSE last_event_time END,
              agent_id = CASE WHEN $6 THEN NULL ELSE agent_id END,
              agent_name = CASE WHEN $6 THEN NULL ELSE agent_name END,
              updated_at = now()
        WHERE id = $1`,
      [
        alert.id,
        added,
        microsText(first.at),
        microsText(last.at),
        isEvents ? last.id : null,
        otherAgent,
      ],
    );
  }

  async finish(ruleId: string, range: RuleRange | null, fired: boolean): Promise<void> {
    const event = range?.source === RuleSource.EVENTS ? range.upTo : null;
    const audit = range?.source === RuleSource.AUDIT ? range.upTo : null;
    await this._tx.query(
      `UPDATE detection_rules
          SET last_event_id = COALESCE($2::bigint, last_event_id),
              last_audit_at = COALESCE($3::timestamptz, last_audit_at),
              last_audit_id = COALESCE($4::uuid, last_audit_id),
              last_fired_at = CASE WHEN $5 THEN now() ELSE last_fired_at END,
              last_error = NULL
        WHERE id = $1`,
      [ruleId, event, audit?.at ?? null, audit?.id ?? null, fired],
    );
  }

  private async nextEvents(ruleId: string): Promise<{ range: RuleRange; more: boolean } | null> {
    const [row] = await this._tx.query<{ after: string; max: string | null }[]>(
      `SELECT last_event_id::text AS after, (SELECT max(id)::text FROM security_events) AS max
         FROM detection_rules WHERE id = $1`,
      [ruleId],
    );
    if (!row?.max || BigInt(row.max) <= BigInt(row.after)) return null;
    const max = BigInt(row.max);
    const end = BigInt(row.after) + BigInt(RULE_ENGINE.BATCH_SPAN);
    const upTo = end < max ? end : max;
    return {
      range: { source: RuleSource.EVENTS, after: row.after, upTo: upTo.toString() },
      more: upTo < max,
    };
  }

  private async nextAuditRows(ruleId: string): Promise<{ range: RuleRange; more: boolean } | null> {
    const [after] = await this._tx.query<{ at: string; id: string }[]>(
      `SELECT to_char(last_audit_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at,
              last_audit_id AS id
         FROM detection_rules WHERE id = $1`,
      [ruleId],
    );
    if (!after) return null;
    const [end] = await this._tx.query<{ at: string; id: string; n: number }[]>(AUDIT_RANGE_SQL, [
      after.at,
      after.id,
      RULE_ENGINE.BATCH_SPAN,
      RULE_ENGINE.AUDIT_DELAY_SECONDS,
    ]);
    if (!end) return null;
    return {
      range: { source: RuleSource.AUDIT, after, upTo: { at: end.at, id: end.id } },
      more: end.n === RULE_ENGINE.BATCH_SPAN,
    };
  }

  private async hits({ sql, params }: IRuleQuery): Promise<IRuleHit[]> {
    return (await this._tx.query<IRuleHitRow[]>(sql, params)).map(toHit);
  }

  // Returns how many were not in the alert yet.
  private async link(alertId: string, hits: readonly IRuleHit[]): Promise<number> {
    const rows = await this._tx.query<unknown[]>(
      `INSERT INTO alert_events (alert_id, event_id, event_time, source)
       SELECT $1, e.id, e.t, 'rule' FROM unnest($2::bigint[], $3::timestamptz[]) AS e(id, t)
       ON CONFLICT DO NOTHING
       RETURNING 1`,
      [alertId, hits.map((h) => h.id), hits.map((h) => microsText(h.at))],
    );
    return rows.length;
  }
}

@injectable()
export class PostgresRuleEvaluationRepository implements IRuleEvaluationRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  enabledRules(): Promise<{ id: string; name: string }[]> {
    return this._db.query<{ id: string; name: string }[]>(
      `SELECT id, name FROM detection_rules WHERE enabled AND archived_at IS NULL
        ORDER BY created_at, id`,
    );
  }

  runBatch<T>(work: (batch: IRuleBatch) => Promise<T>): Promise<T> {
    return this._db.transaction((tx) => work(new PostgresRuleBatch(tx)));
  }

  async saveFailure(ruleId: string, message: string): Promise<boolean> {
    // TypeORM answers an UPDATE with [rows, rowCount].
    const [rows] = await this._db.query<[{ started: boolean }[], number]>(
      `UPDATE detection_rules r
          SET last_error = $2
         FROM (SELECT id, last_error FROM detection_rules WHERE id = $1 FOR UPDATE) before
        WHERE r.id = before.id
    RETURNING before.last_error IS NULL AS started`,
      [ruleId, message.replaceAll('\0', '').slice(0, RULE_ENGINE.ERROR_LENGTH)],
    );
    return rows[0]?.started ?? false;
  }
}
