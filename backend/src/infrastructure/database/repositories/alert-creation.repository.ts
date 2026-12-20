import { injectable, inject } from 'inversify';
import type { DataSource, EntityManager } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IAlertCandidateEvent,
  IAlertCreationBatch,
  IAlertCreationRepository,
  INewAlert,
  IOpenAlertSpan,
  IQueuedNotification,
} from '../../../application/interfaces/repositories/alert-creation.repository.interface.ts';
import { ALERT_DIGEST } from '../../../domain/constants/alerts.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import {
  ALERT_CANDIDATES_SQL,
  EVENT_TIME_TEXT,
  OPEN_ALERT_SQL,
} from '../queries/alert-creation.query.ts';
import type { ICandidateRow } from '../rows/alert-candidate.row.ts';

export const ALERT_CURSOR_SOURCE = 'wazuh-events';

const toCandidate = (r: ICandidateRow): IAlertCandidateEvent => ({
  id: r.id,
  eventTime: new Date(r.event_time),
  eventTimeText: r.event_time,
  ruleId: r.rule_id,
  ruleLevel: r.rule_level,
  ruleDescription: r.rule_description,
  agentId: r.agent_id,
  agentName: r.agent_name,
  mitreIds: r.mitre_ids,
});

const ids = (events: readonly IAlertCandidateEvent[]) => events.map((e) => e.id);
const times = (events: readonly IAlertCandidateEvent[]) => events.map((e) => e.eventTimeText);

class PostgresAlertCreationBatch implements IAlertCreationBatch {
  constructor(private readonly _tx: EntityManager) {}

  async lockCursor(): Promise<string> {
    const [row] = await this._tx.query<{ last_event_id: string }[]>(
      `SELECT last_event_id::text AS last_event_id FROM alert_checkpoints
        WHERE source = $1 FOR UPDATE`,
      [ALERT_CURSOR_SOURCE],
    );
    if (!row) throw new Error('The alert_checkpoints row is missing. Run the database migrations.');
    return row.last_event_id;
  }

  async eventRange(after: string, span: number): Promise<{ upTo: string; more: boolean } | null> {
    const [row] = await this._tx.query<{ max: string | null }[]>(
      'SELECT max(id)::text AS max FROM security_events',
    );
    if (!row?.max || BigInt(row.max) <= BigInt(after)) return null;
    const max = BigInt(row.max);
    const upTo = BigInt(after) + BigInt(span) < max ? BigInt(after) + BigInt(span) : max;
    return { upTo: upTo.toString(), more: upTo < max };
  }

  async readEvents(after: string, upTo: string, minLevel: number): Promise<IAlertCandidateEvent[]> {
    const rows = await this._tx.query<ICandidateRow[]>(ALERT_CANDIDATES_SQL, [
      after,
      upTo,
      minLevel,
    ]);
    return rows.map(toCandidate);
  }

  async linkedKeys(events: readonly IAlertCandidateEvent[]): Promise<Set<string>> {
    if (events.length === 0) return new Set();
    const rows = await this._tx.query<{ key: string }[]>(
      `SELECT ${EVENT_TIME_TEXT} || '|' || event_id::text AS key
         FROM alert_events
        WHERE (event_time, event_id) IN (
          SELECT * FROM unnest($1::timestamptz[], $2::bigint[]))`,
      [times(events), ids(events)],
    );
    return new Set(rows.map((r) => r.key));
  }

  async findOpenAlert(
    ruleId: string,
    agentId: string,
    notBefore: Date,
  ): Promise<IOpenAlertSpan | null> {
    const [row] = await this._tx.query<{ id: string; first_seen: Date; last_seen: Date }[]>(
      OPEN_ALERT_SQL,
      [ruleId, agentId, notBefore],
    );
    return row ? { id: row.id, firstSeen: row.first_seen, lastSeen: row.last_seen } : null;
  }

  async createAlert(alert: INewAlert, events: readonly IAlertCandidateEvent[]): Promise<string> {
    const sorted = [...events].sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    if (!first || !last) throw new Error('An alert needs at least one event');
    const [row] = await this._tx.query<{ id: string }[]>(
      `INSERT INTO alerts (source, rule_id, rule_level, rule_description, severity, agent_id,
                           agent_name, mitre_ids, count, first_seen, last_seen, last_event_id,
                           last_event_time)
       VALUES ('wazuh', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING id`,
      [
        alert.ruleId,
        alert.ruleLevel,
        alert.ruleDescription,
        alert.severity,
        alert.agentId,
        alert.agentName,
        alert.mitreIds,
        sorted.length,
        first.eventTimeText,
        last.eventTimeText,
        last.id,
        last.eventTimeText,
      ],
    );
    if (!row) throw new Error('Creating the alert returned nothing');
    const linked = await this.link(row.id, events);
    if (linked.length > 0 && linked.length !== sorted.length) {
      await this._tx.query('UPDATE alerts SET count = $2 WHERE id = $1', [row.id, linked.length]);
    }
    return row.id;
  }

  async extendAlert(alertId: string, events: readonly IAlertCandidateEvent[]): Promise<number> {
    const inserted = await this.link(alertId, events);
    if (inserted.length === 0) return 0;
    const sorted = [...inserted].sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime());
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    if (!first || !last) return 0;
    // Repeats never move version: analysts' pending changes stay valid.
    await this._tx.query(
      `UPDATE alerts
          SET count = count + $2,
              first_seen = LEAST(first_seen, $3::timestamptz),
              last_seen = GREATEST(last_seen, $4::timestamptz),
              last_event_id = CASE WHEN $4::timestamptz >= last_event_time THEN $5::bigint
                                   ELSE last_event_id END,
              last_event_time = GREATEST(last_event_time, $4::timestamptz),
              agent_name = CASE WHEN $4::timestamptz >= last_event_time
                                THEN COALESCE($6, agent_name) ELSE agent_name END,
              updated_at = now()
        WHERE id = $1`,
      [alertId, inserted.length, first.eventTimeText, last.eventTimeText, last.id, last.agentName],
    );
    return inserted.length;
  }

  async lastNotifiedAt(ruleId: string, agentId: string): Promise<Date | null> {
    const [row] = await this._tx.query<{ at: Date | null }[]>(
      `SELECT max(notified_at) AS at FROM alerts
        WHERE source = 'wazuh' AND rule_id = $1 AND agent_id = $2 AND notified_at IS NOT NULL`,
      [ruleId, agentId],
    );
    return row?.at ?? null;
  }

  async countQueuedSince(channel: AlertChannel, since: Date): Promise<number> {
    const [row] = await this._tx.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM alert_notifications
        WHERE channel = $1 AND event = 'created' AND created_at >= $2
          AND COALESCE(context->>'digest', '') <> 'true'`,
      [channel, since],
    );
    return row?.n ?? 0;
  }

  async queueNotifications(alertId: string, items: readonly IQueuedNotification[]): Promise<void> {
    await this._tx.query('UPDATE alerts SET notified_at = now() WHERE id = $1', [alertId]);
    for (const { channel, held } of items) {
      if (held) {
        await this._tx.query(HOLD_NOTIFICATION_SQL, [alertId, channel, ALERT_DIGEST.HOLD_MINUTES]);
      } else {
        await this._tx.query(
          'INSERT INTO alert_notifications (alert_id, channel) VALUES ($1, $2)',
          [alertId, channel],
        );
      }
    }
  }

  async moveCursor(to: string): Promise<void> {
    await this._tx.query(
      `UPDATE alert_checkpoints SET last_event_id = $2, updated_at = now() WHERE source = $1`,
      [ALERT_CURSOR_SOURCE, to],
    );
  }

  // Returns the events actually linked; one already in an alert is skipped.
  private async link(
    alertId: string,
    events: readonly IAlertCandidateEvent[],
  ): Promise<IAlertCandidateEvent[]> {
    const rows = await this._tx.query<{ id: string }[]>(
      `INSERT INTO alert_events (alert_id, event_id, event_time)
       SELECT $1, e.id, e.t FROM unnest($2::bigint[], $3::timestamptz[]) AS e(id, t)
       ON CONFLICT DO NOTHING
       RETURNING event_id::text AS id`,
      [alertId, ids(events), times(events)],
    );
    const insertedIds = new Set(rows.map((r) => r.id));
    return events.filter((e) => insertedIds.has(e.id));
  }
}

// $1 alert, $2 channel, $3 minutes to hold. A burst's held notifications share the due time of the
// first one, so they go out as one digest. Attempts 0 leaves out rows that already had a send.
export const HOLD_NOTIFICATION_SQL = `
  INSERT INTO alert_notifications (alert_id, channel, context, next_attempt_at)
  VALUES ($1, $2::varchar, '{"digest": "true"}'::jsonb,
          COALESCE((SELECT min(next_attempt_at) FROM alert_notifications
                     WHERE channel = $2::varchar AND status = 'pending' AND attempts = 0
                       AND context->>'digest' = 'true'),
                   now() + make_interval(mins => $3)))`;

@injectable()
export class PostgresAlertCreationRepository implements IAlertCreationRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  runBatch<T>(work: (batch: IAlertCreationBatch) => Promise<T>): Promise<T> {
    return this._db.transaction((tx) => work(new PostgresAlertCreationBatch(tx)));
  }
}
