import { AlertSeverity } from '../enums/AlertSeverity.ts';

const NOTIFIED_SEVERITIES: readonly AlertSeverity[] = [AlertSeverity.HIGH, AlertSeverity.CRITICAL];

export const isNotifiedSeverity = (severity: AlertSeverity): boolean =>
  NOTIFIED_SEVERITIES.includes(severity);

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
