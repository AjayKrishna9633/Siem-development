import { AlertSeverity } from '../enums/AlertSeverity.ts';
import type { AlertChannel, IAlertSettings } from '../types/alert.types.ts';

const SEVERITY_ORDER: readonly AlertSeverity[] = [
  AlertSeverity.LOW,
  AlertSeverity.MEDIUM,
  AlertSeverity.HIGH,
  AlertSeverity.CRITICAL,
];

export const isNotifiedSeverity = (severity: AlertSeverity, minimum: AlertSeverity): boolean =>
  SEVERITY_ORDER.indexOf(severity) >= SEVERITY_ORDER.indexOf(minimum);

// Per rule and agent: a rule that keeps reopening isn't announced again within the cooldown.
export const isWithinCooldown = (
  lastNotifiedAt: Date | null,
  now: Date,
  cooldownMinutes: number,
): boolean =>
  lastNotifiedAt !== null && now.getTime() - lastNotifiedAt.getTime() < cooldownMinutes * 60_000;

export const NOTIFY_RETRY_MINUTES: readonly number[] = [1, 5, 15];

// Null means give up.
export const nextAttemptAt = (attempts: number, now: Date): Date | null => {
  const minutes = NOTIFY_RETRY_MINUTES[attempts - 1];
  return minutes === undefined ? null : new Date(now.getTime() + minutes * 60_000);
};

export const enabledChannels = (settings: IAlertSettings): AlertChannel[] => {
  const channels: AlertChannel[] = [];
  if (settings.emailEnabled && settings.emailRecipients.length > 0) channels.push('email');
  if (settings.telegramEnabled && settings.telegramTokenSet && settings.telegramChatId) {
    channels.push('telegram');
  }
  return channels;
};
