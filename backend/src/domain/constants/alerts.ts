import { AlertStatus } from '../enums/AlertStatus.ts';

export const ALERT_DEFAULTS = {
  MIN_LEVEL: 10,
  GROUP_WINDOW_MINUTES: 15,
  NOTIFY_COOLDOWN_MINUTES: 30,
} as const;

export const ALERT_LIMITS = {
  // Ingest stores Wazuh alerts from level 3.
  MIN_LEVEL_FLOOR: 3,
  MAX_LEVEL: 16,
  MIN_GROUP_WINDOW_MINUTES: 1,
  MAX_GROUP_WINDOW_MINUTES: 1440,
  MAX_NOTIFY_COOLDOWN_MINUTES: 1440,
  MAX_EMAIL_RECIPIENTS: 10,
  MAX_NOTE_LENGTH: 4000,
  MAX_NOTES_PER_ALERT: 500,
  DEFAULT_RANGE_DAYS: 30,
  MAX_RANGE_DAYS: 90,
  DEFAULT_PAGE_SIZE: 50,
  MAX_PAGE_SIZE: 100,
  DEFAULT_EVENT_PAGE_SIZE: 50,
  MAX_EVENT_PAGE_SIZE: 100,
  MAX_HISTORY_ENTRIES: 200,
} as const;

export const OPEN_ALERT_STATUSES: readonly AlertStatus[] = [
  AlertStatus.NEW,
  AlertStatus.ACKNOWLEDGED,
  AlertStatus.INVESTIGATING,
];

export const CLOSED_ALERT_STATUSES: readonly AlertStatus[] = [
  AlertStatus.RESOLVED,
  AlertStatus.FALSE_POSITIVE,
];
