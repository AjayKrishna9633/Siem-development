import type { EntityManager } from 'typeorm';
import type {
  INewAlertNotificationQueue,
  IQueuedNotification,
} from '../../../application/interfaces/repositories/alert-notification-queue.interface.ts';
import { ALERT_DIGEST } from '../../../domain/constants/alerts.ts';
import { AlertSource } from '../../../domain/enums/AlertSource.ts';
import type { AlertChannel, AlertCooldownKey } from '../../../domain/types/alert.types.ts';
import {
  RULE_LAST_NOTIFIED_SQL,
  WAZUH_LAST_NOTIFIED_SQL,
} from '../queries/alert-creation.query.ts';

// $1 alert, $2 channel, $3 minutes to hold. A burst's held notifications share the due time of the
// first one, so they go out as one digest. Attempts 0 leaves out rows that already had a send.
export const HOLD_NOTIFICATION_SQL = `
  INSERT INTO alert_notifications (alert_id, channel, context, next_attempt_at)
  VALUES ($1, $2::varchar, '{"digest": "true"}'::jsonb,
          COALESCE((SELECT min(next_attempt_at) FROM alert_notifications
                     WHERE channel = $2::varchar AND status = 'pending' AND attempts = 0
                       AND context->>'digest' = 'true'),
                   now() + make_interval(mins => $3)))`;

// Works in the caller's transaction, so an alert and its announcement are saved together.
export class PostgresNewAlertNotificationQueue implements INewAlertNotificationQueue {
  constructor(protected readonly _tx: EntityManager) {}

  async lastNotifiedAt(key: AlertCooldownKey): Promise<Date | null> {
    const [row] = await (key.source === AlertSource.WAZUH
      ? this._tx.query<{ at: Date | null }[]>(WAZUH_LAST_NOTIFIED_SQL, [key.ruleId, key.agentId])
      : this._tx.query<{ at: Date | null }[]>(RULE_LAST_NOTIFIED_SQL, [key.ruleRef, key.groupKey]));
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
}
