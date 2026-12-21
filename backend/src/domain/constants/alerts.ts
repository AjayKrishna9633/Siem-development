import { AlertSeverity } from '../enums/AlertSeverity.ts';
import { AlertStatus } from '../enums/AlertStatus.ts';

// The audit target label for every change to Settings → Alerts.
export const ALERT_SETTINGS_LABEL = 'alerts';

export const ALERT_DEFAULTS = {
  MIN_LEVEL: 10,
  GROUP_WINDOW_MINUTES: 15,
  NOTIFY_COOLDOWN_MINUTES: 30,
  NOTIFY_MIN_SEVERITY: AlertSeverity.HIGH,
} as const;

// What can be announced after an alert exists. Creation is always announced.
export const ALERT_LIFECYCLE_EVENTS = ['escalated', 'assigned', 'reopened', 'closed'] as const;

// A human escalating is deliberate, and reopening means it wasn't over.
export const DEFAULT_NOTIFY_EVENTS = ['escalated', 'reopened'] as const;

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

// What @BotFather hands out: bot id, a colon, then the secret.
export const TELEGRAM_TOKEN_FORMAT = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/;

// Bound into the ciphertext as AAD, so it can't be decrypted as any other field.
export const TELEGRAM_TOKEN_AAD = 'alert-settings:telegram-token';

export const ALERT_NOTIFY = {
  BATCH_SIZE: 10,
  // A claimed row is retried after this if the sender dies mid-send.
  LEASE_MINUTES: 5,
  ERROR_MAX: 500,
  TELEGRAM_TIMEOUT_MS: 10_000,
  TELEGRAM_MAX_LENGTH: 4096,
  // Telegram said to slow down: wait what it asked (this long if it didn't), plus a margin,
  // never longer than the cap. The attempt isn't used up, but a notification this old is dropped.
  RATE_LIMIT_DEFAULT_WAIT_SECONDS: 60,
  RATE_LIMIT_MARGIN_SECONDS: 1,
  RATE_LIMIT_MAX_WAIT_MINUTES: 15,
  RATE_LIMIT_GIVE_UP_MINUTES: 60,
} as const;

// Old notifications are removed once a day, this many rows per statement.
export const ALERT_NOTIFICATION_PURGE = {
  BATCH_SIZE: 5000,
  // A safety stop: one run never loops longer than this.
  MAX_BATCHES: 1000,
} as const;

// Delivery status looks back this far, and lists at most this many failures.
export const ALERT_DELIVERY = {
  WINDOW_HOURS: 24,
  FAILURE_LIMIT: 20,
} as const;

// The chat lookup lists at most this many chats.
export const TELEGRAM_LOOKUP = {
  MAX_CHATS: 20,
} as const;

// A burst: past `threshold` new-alert messages to a channel within the window, the rest are held and
// sent as one digest. Critical alerts are never held.
export const ALERT_DIGEST = {
  WINDOW_MINUTES: 2,
  HOLD_MINUTES: 2,
  MIN_THRESHOLD: 2,
  MAX_THRESHOLD: 50,
  // One digest folds at most this many held notifications.
  MAX_ROWS: 200,
  TOP_RULES: 5,
} as const;

// Missed new-alert notifications can be re-sent when they are this recent, this many at a time,
// newest first and sent oldest first.
export const ALERT_RESEND = {
  WINDOW_HOURS: 24,
  MAX: 20,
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

// How a notice names what happened. 'closed' follows the status the alert was moved to.
export const LIFECYCLE_PHRASES = {
  escalated: 'escalated to Tier 2',
  reopened: 'reopened',
  closed: 'closed',
  closedResolved: 'resolved',
  closedFalsePositive: 'closed as a false positive',
} as const;
