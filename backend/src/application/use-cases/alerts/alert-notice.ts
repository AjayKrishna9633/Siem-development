import { ALERT_NOTIFY } from '../../../domain/constants/alerts.ts';

// Notifier errors are built to be safe to store; this only bounds their length.
export const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : 'Unknown error').slice(0, ALERT_NOTIFY.ERROR_MAX);

export const alertUrl = (baseUrl: string | null, alertId: string): string | null =>
  baseUrl ? `${baseUrl.replace(/\/+$/, '')}/alerts?alert=${encodeURIComponent(alertId)}` : null;
