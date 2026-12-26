import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IAlertNotificationRepository,
  IChannelDeliveryTotals,
  IResendableCount,
} from '../../../application/interfaces/repositories/alert-notification.repository.interface.ts';
import type {
  IAlertNoticeContext,
  IRecordedDeliveryFailure,
  IDueAlertNotification,
} from '../../../application/types/use-case/alert-settings.types.ts';
import { OPEN_ALERT_STATUSES } from '../../../domain/constants/alerts.ts';
import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type { AlertChannel, AlertNotificationEvent } from '../../../domain/types/alert.types.ts';
import type { IDeliveryTotalsRow, IDueRow, IFailureRow } from '../rows/alert-notification.row.ts';

// IDX_alert_notifications_due. $1 batch size, $2 lease minutes, $3 whether to take the ones held
// for a digest (true) or the rest (false).
export const CLAIM_DUE_NOTIFICATIONS_SQL = `
  UPDATE alert_notifications n
     SET attempts = n.attempts + 1, next_attempt_at = now() + make_interval(mins => $2)
    FROM alerts a
   WHERE n.id IN (SELECT id FROM alert_notifications
                   WHERE status = 'pending' AND next_attempt_at <= now()
                     AND (COALESCE(context->>'digest', '') = 'true') = $3
                   ORDER BY next_attempt_at
                   LIMIT $1
                     FOR UPDATE SKIP LOCKED)
     AND a.id = n.alert_id
RETURNING n.id, n.channel, n.attempts, n.created_at, n.event, n.context, a.id AS alert_id, a.severity,
          a.rule_id, a.rule_name, a.group_key, a.rule_level, a.rule_description, a.agent_id, a.agent_name, a.count, a.mitre_ids,
          to_char(a.first_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS first_seen`;

// IDX_alert_notifications_created. $1 the start of the window.
// Retrying means a failed attempt is recorded and the row is still pending.
export const DELIVERY_TOTALS_SQL = `
  SELECT n.channel,
         count(*) FILTER (WHERE n.status = 'sent') AS sent,
         count(*) FILTER (WHERE n.status = 'failed') AS failed,
         count(*) FILTER (WHERE n.status = 'pending' AND n.last_error IS NOT NULL) AS retrying,
         count(*) FILTER (WHERE n.status = 'pending' AND n.context->>'digest' = 'true') AS held,
         max(n.sent_at) AS last_sent_at,
         max(COALESCE(n.failed_at, n.created_at)) FILTER (WHERE n.status = 'failed')
           AS last_failed_at,
         (SELECT f.last_error FROM alert_notifications f
           WHERE f.channel = n.channel AND f.status = 'failed' AND f.created_at >= $1
           ORDER BY COALESCE(f.failed_at, f.created_at) DESC LIMIT 1) AS last_error
    FROM alert_notifications n
   WHERE n.created_at >= $1
   GROUP BY n.channel`;

// IDX_alert_notifications_failed (created_at, failed rows only). $1 the start of the window, $2 how many.
export const RECENT_FAILURES_SQL = `
  SELECT id, alert_id, channel, attempts, COALESCE(failed_at, created_at) AS failed_at, last_error
    FROM alert_notifications
   WHERE status = 'failed' AND created_at >= $1
   ORDER BY COALESCE(failed_at, created_at) DESC
   LIMIT $2`;

const toNoticeContext = (raw: IDueRow['context']): IAlertNoticeContext | null =>
  raw
    ? {
        actorName: raw.actorName ?? null,
        assigneeName: raw.assigneeName ?? null,
        status: raw.status ?? null,
        resent: raw.resent === 'true',
      }
    : null;

// IDX_alert_notifications_created. $1 the cutoff, $2 how many. Pending rows are still being tried.
export const DELETE_SETTLED_SQL = `
  WITH gone AS (
    DELETE FROM alert_notifications
     WHERE id IN (SELECT id FROM alert_notifications
                   WHERE status IN ('sent', 'failed') AND created_at < $1
                   LIMIT $2)
    RETURNING 1)
  SELECT count(*)::int AS n FROM gone`;

// IDX_alert_notifications_failed. $1 channel, $2 the start of the window, $3 the open statuses.
export const COUNT_RESENDABLE_SQL = `
  SELECT count(*) FILTER (WHERE a.status = ANY($3::text[]))::int AS open,
         count(*) FILTER (WHERE NOT a.status = ANY($3::text[]))::int AS closed
    FROM alert_notifications n
    JOIN alerts a ON a.id = n.alert_id
   WHERE n.channel = $1 AND n.status = 'failed' AND n.event = 'created' AND n.created_at >= $2`;

// $1 channel, $2 the start of the window, $3 how many, $4 the open statuses.
export const REQUEUE_FAILED_SQL = `
  WITH picked AS (
    SELECT id, row_number() OVER (ORDER BY created_at) AS position
      FROM (SELECT n.id, n.created_at
              FROM alert_notifications n
              JOIN alerts a ON a.id = n.alert_id
             WHERE n.channel = $1 AND n.status = 'failed' AND n.event = 'created'
               AND n.created_at >= $2 AND a.status = ANY($4::text[])
             ORDER BY n.created_at DESC
             LIMIT $3
               FOR UPDATE OF n SKIP LOCKED) newest)
  UPDATE alert_notifications n
     SET status = 'pending', attempts = 0, last_error = NULL, failed_at = NULL,
         next_attempt_at = now() + (p.position - 1) * interval '1 second',
         context = (COALESCE(n.context, '{}'::jsonb) - 'digest') || '{"resent": "true"}'::jsonb
    FROM picked p
   WHERE n.id = p.id AND n.status = 'failed'
RETURNING n.id`;

@injectable()
export class PostgresAlertNotificationRepository implements IAlertNotificationRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async claimDue(
    limit: number,
    leaseMinutes: number,
    digest = false,
  ): Promise<IDueAlertNotification[]> {
    // TypeORM answers an UPDATE with [rows, rowCount].
    const [rows] = await this._db.query<[IDueRow[], number]>(CLAIM_DUE_NOTIFICATIONS_SQL, [
      limit,
      leaseMinutes,
      digest,
    ]);
    return rows.map((r) => ({
      id: r.id,
      channel: r.channel as AlertChannel,
      attempts: r.attempts,
      createdAt: r.created_at,
      notice: {
        alertId: r.alert_id,
        event: r.event as AlertNotificationEvent,
        context: toNoticeContext(r.context),
        severity: r.severity as AlertSeverity,
        ruleId: r.rule_id,
        ruleName: r.rule_name,
        groupKey: r.group_key,
        ruleLevel: r.rule_level,
        ruleDescription: r.rule_description,
        agentId: r.agent_id,
        agentName: r.agent_name,
        count: r.count,
        firstSeen: r.first_seen,
        mitreIds: r.mitre_ids,
      },
    }));
  }

  async markSent(id: string): Promise<void> {
    await this._db.query(
      `UPDATE alert_notifications SET status = 'sent', sent_at = now(), last_error = NULL
        WHERE id = $1`,
      [id],
    );
  }

  async markSentMany(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await this._db.query(
      `UPDATE alert_notifications SET status = 'sent', sent_at = now(), last_error = NULL
        WHERE id = ANY($1::uuid[])`,
      [[...ids]],
    );
  }

  async markRetry(id: string, nextAttemptAt: Date, error: string): Promise<void> {
    await this._db.query(
      `UPDATE alert_notifications SET next_attempt_at = $2, last_error = $3 WHERE id = $1`,
      [id, nextAttemptAt, error],
    );
  }

  async countResendable(channel: AlertChannel, since: Date): Promise<IResendableCount> {
    const [row] = await this._db.query<IResendableCount[]>(COUNT_RESENDABLE_SQL, [
      channel,
      since,
      [...OPEN_ALERT_STATUSES],
    ]);
    return { open: row?.open ?? 0, closed: row?.closed ?? 0 };
  }

  async requeueFailed(channel: AlertChannel, since: Date, limit: number): Promise<number> {
    // TypeORM answers an UPDATE with [rows, rowCount].
    const [rows] = await this._db.query<[unknown[], number]>(REQUEUE_FAILED_SQL, [
      channel,
      since,
      limit,
      [...OPEN_ALERT_STATUSES],
    ]);
    return rows.length;
  }

  async defer(id: string, nextAttemptAt: Date, error: string | null): Promise<void> {
    await this._db.query(
      `UPDATE alert_notifications
          SET next_attempt_at = $2, attempts = GREATEST(attempts - 1, 0),
              last_error = COALESCE($3, last_error)
        WHERE id = $1 AND status = 'pending'`,
      [id, nextAttemptAt, error],
    );
  }

  async deleteSettledBefore(cutoff: Date, limit: number): Promise<number> {
    const [row] = await this._db.query<{ n: number }[]>(DELETE_SETTLED_SQL, [cutoff, limit]);
    return row?.n ?? 0;
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this._db.query(
      `UPDATE alert_notifications SET status = 'failed', last_error = $2, failed_at = now() WHERE id = $1`,
      [id, error],
    );
  }

  async deliveryTotals(since: Date): Promise<IChannelDeliveryTotals[]> {
    const rows = await this._db.query<IDeliveryTotalsRow[]>(DELIVERY_TOTALS_SQL, [since]);
    return rows.map((r) => ({
      channel: r.channel as AlertChannel,
      sent: Number(r.sent),
      failed: Number(r.failed),
      retrying: Number(r.retrying),
      held: Number(r.held),
      lastSentAt: r.last_sent_at,
      lastFailedAt: r.last_failed_at,
      lastError: r.last_error,
    }));
  }

  async recentFailures(since: Date, limit: number): Promise<IRecordedDeliveryFailure[]> {
    const rows = await this._db.query<IFailureRow[]>(RECENT_FAILURES_SQL, [since, limit]);
    return rows.map((r) => ({
      id: r.id,
      alertId: r.alert_id,
      channel: r.channel as AlertChannel,
      attempts: r.attempts,
      failedAt: r.failed_at.toISOString(),
      error: r.last_error,
    }));
  }
}
