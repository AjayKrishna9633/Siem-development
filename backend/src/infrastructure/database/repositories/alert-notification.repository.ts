import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertNotificationRepository } from '../../../application/interfaces/repositories/alert-notification.repository.interface.ts';
import type { IDueAlertNotification } from '../../../application/types/use-case/alert-settings.types.ts';
import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';

// IDX_alert_notifications_due. $1 batch size, $2 lease minutes.
export const CLAIM_DUE_NOTIFICATIONS_SQL = `
  UPDATE alert_notifications n
     SET attempts = n.attempts + 1, next_attempt_at = now() + make_interval(mins => $2)
    FROM alerts a
   WHERE n.id IN (SELECT id FROM alert_notifications
                   WHERE status = 'pending' AND next_attempt_at <= now()
                   ORDER BY next_attempt_at
                   LIMIT $1
                     FOR UPDATE SKIP LOCKED)
     AND a.id = n.alert_id
RETURNING n.id, n.channel, n.attempts, a.id AS alert_id, a.severity, a.rule_id, a.rule_level,
          a.rule_description, a.agent_id, a.agent_name, a.count, a.mitre_ids,
          to_char(a.first_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS first_seen`;

interface IDueRow {
  id: string;
  channel: string;
  attempts: number;
  alert_id: string;
  severity: string;
  rule_id: string;
  rule_level: number;
  rule_description: string | null;
  agent_id: string | null;
  agent_name: string | null;
  count: number;
  mitre_ids: string[];
  first_seen: string;
}

@injectable()
export class PostgresAlertNotificationRepository implements IAlertNotificationRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async claimDue(limit: number, leaseMinutes: number): Promise<IDueAlertNotification[]> {
    // TypeORM answers an UPDATE with [rows, rowCount].
    const [rows] = await this._db.query<[IDueRow[], number]>(CLAIM_DUE_NOTIFICATIONS_SQL, [
      limit,
      leaseMinutes,
    ]);
    return rows.map((r) => ({
      id: r.id,
      channel: r.channel as AlertChannel,
      attempts: r.attempts,
      notice: {
        alertId: r.alert_id,
        severity: r.severity as AlertSeverity,
        ruleId: r.rule_id,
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

  async markRetry(id: string, nextAttemptAt: Date, error: string): Promise<void> {
    await this._db.query(
      `UPDATE alert_notifications SET next_attempt_at = $2, last_error = $3 WHERE id = $1`,
      [id, nextAttemptAt, error],
    );
  }

  async markFailed(id: string, error: string): Promise<void> {
    await this._db.query(
      `UPDATE alert_notifications SET status = 'failed', last_error = $2 WHERE id = $1`,
      [id, error],
    );
  }
}
