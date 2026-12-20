import { z } from 'zod';
import {
  ALERT_DIGEST,
  ALERT_LIFECYCLE_EVENTS,
  ALERT_LIMITS,
  TELEGRAM_TOKEN_FORMAT,
} from '../../domain/constants/alerts.ts';
import { AlertSeverity } from '../../domain/enums/AlertSeverity.ts';
import { emailField } from './common.schema.ts';

const int = (label: string, min: number, max: number) =>
  z
    .number(`${label} is required`)
    .int(`${label} must be a whole number`)
    .min(min, `${label} must be at least ${min}`)
    .max(max, `${label} can be at most ${max}`);

// A numeric chat or group id (groups are negative), or a public channel's @username.
const chatId = z
  .string()
  .trim()
  .regex(
    /^(-?\d{1,20}|@[A-Za-z][A-Za-z0-9_]{4,31})$/,
    'Use a numeric chat id (e.g. -1001234567890) or a channel @username',
  );

// '' clears the stored token; leave the field out to keep it.
const botToken = z
  .string()
  .trim()
  .refine((v) => v === '' || TELEGRAM_TOKEN_FORMAT.test(v), {
    message: 'Paste the token exactly as @BotFather gave it, e.g. 123456789:AA...',
  });

export const updateAlertSettingsSchema = z.strictObject({
  minLevel: int('minLevel', ALERT_LIMITS.MIN_LEVEL_FLOOR, ALERT_LIMITS.MAX_LEVEL),
  groupWindowMinutes: int(
    'groupWindowMinutes',
    ALERT_LIMITS.MIN_GROUP_WINDOW_MINUTES,
    ALERT_LIMITS.MAX_GROUP_WINDOW_MINUTES,
  ),
  notifyCooldownMinutes: int('notifyCooldownMinutes', 0, ALERT_LIMITS.MAX_NOTIFY_COOLDOWN_MINUTES),
  notifyMinSeverity: z.enum(AlertSeverity, 'notifyMinSeverity is low, medium, high or critical'),
  notifyEvents: z
    .array(
      z.enum(ALERT_LIFECYCLE_EVENTS, 'notifyEvents lists escalated, assigned, reopened or closed'),
    )
    .transform((events) => [...new Set(events)]),
  notifyChannelFailures: z.boolean('notifyChannelFailures is true or false'),
  notifyDigest: z.boolean('notifyDigest is true or false'),
  digestThreshold: int('digestThreshold', ALERT_DIGEST.MIN_THRESHOLD, ALERT_DIGEST.MAX_THRESHOLD),
  emailEnabled: z.boolean('emailEnabled is true or false'),
  emailRecipients: z
    .array(emailField)
    .max(
      ALERT_LIMITS.MAX_EMAIL_RECIPIENTS,
      `At most ${ALERT_LIMITS.MAX_EMAIL_RECIPIENTS} recipients`,
    ),
  telegramEnabled: z.boolean('telegramEnabled is true or false'),
  telegramChatId: z.preprocess((v) => (v === '' ? null : v), chatId.nullable()),
  telegramToken: botToken.optional(),
  version: z.number('version is required').int().min(0),
});

// The token typed in the form, not yet saved. Leave it out to use the stored one.
export const findTelegramChatsSchema = z.strictObject({
  telegramToken: z
    .string()
    .trim()
    .regex(
      TELEGRAM_TOKEN_FORMAT,
      'Paste the token exactly as @BotFather gave it, e.g. 123456789:AA...',
    )
    .optional(),
});

export const resendMissedAlertsSchema = z.strictObject({
  channel: z.enum(['email', 'telegram'], 'channel is email or telegram'),
});
