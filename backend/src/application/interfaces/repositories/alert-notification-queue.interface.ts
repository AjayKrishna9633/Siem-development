import type { AlertChannel, AlertCooldownKey } from '../../../domain/types/alert.types.ts';

export interface IQueuedNotification {
  channel: AlertChannel;
  held: boolean;
}

// Announcing a new alert, inside the transaction that creates it.
export interface INewAlertNotificationQueue {
  lastNotifiedAt(key: AlertCooldownKey): Promise<Date | null>;
  // New-alert messages queued for a channel since a time, not counting those held for a digest.
  countQueuedSince(channel: AlertChannel, since: Date): Promise<number>;
  // A held notification waits for the digest: all those held for a channel share one due time.
  queueNotifications(alertId: string, items: readonly IQueuedNotification[]): Promise<void>;
}
