import type {
  INewAlertNotificationQueue,
  IQueuedNotification,
} from '../../interfaces/repositories/alert-notification-queue.interface.ts';
import { ALERT_DIGEST } from '../../../domain/constants/alerts.ts';
import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type {
  AlertChannel,
  AlertCooldownKey,
  IAlertSettings,
} from '../../../domain/types/alert.types.ts';
import {
  isNotifiedSeverity,
  isWithinCooldown,
  shouldHoldForDigest,
} from '../../../domain/policies/alert-notification.policy.ts';

export interface INewAlertAnnouncement {
  alertId: string;
  severity: AlertSeverity;
  cooldownKey: AlertCooldownKey;
}

// Decides whether a new alert is announced, and queues it with the alert: same transaction, so
// neither exists without the other. Wazuh alerts and SIEMple rules share it. Returns how many
// messages were queued.
export const queueNewAlertNotification = async (
  queue: INewAlertNotificationQueue,
  { alertId, severity, cooldownKey }: INewAlertAnnouncement,
  settings: IAlertSettings,
  channels: readonly AlertChannel[],
): Promise<number> => {
  if (channels.length === 0 || !isNotifiedSeverity(severity, settings.notifyMinSeverity)) return 0;
  const last = await queue.lastNotifiedAt(cooldownKey);
  if (isWithinCooldown(last, new Date(), settings.notifyCooldownMinutes)) return 0;
  const since = new Date(Date.now() - ALERT_DIGEST.WINDOW_MINUTES * 60_000);
  const items: IQueuedNotification[] = [];
  for (const channel of channels) {
    // Counted in this same transaction, so a burst inside one batch is seen as it builds.
    const queuedRecently = settings.notifyDigest ? await queue.countQueuedSince(channel, since) : 0;
    items.push({
      channel,
      held: shouldHoldForDigest({
        enabled: settings.notifyDigest,
        severity,
        queuedRecently,
        threshold: settings.digestThreshold,
      }),
    });
  }
  await queue.queueNotifications(alertId, items);
  return channels.length;
};
