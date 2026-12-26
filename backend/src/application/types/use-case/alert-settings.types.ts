import type {
  AlertChannel,
  AlertChannelHealth,
  AlertLifecycleEvent,
  AlertNotificationEvent,
  IDeliveryErrorExplanation,
} from '../../../domain/types/alert.types.ts';
import type { ITelegramChat } from '../../interfaces/services/alert-notifier.interface.ts';
import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';

// What an administrator can change; the token travels separately and is never read back.
export interface IAlertSettingsUpdate {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  notifyMinSeverity: AlertSeverity;
  notifyEvents: AlertLifecycleEvent[];
  notifyChannelFailures: boolean;
  notifyDigest: boolean;
  digestThreshold: number;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
}

export interface IAlertSettingsView extends IAlertSettingsUpdate {
  telegramTokenSet: boolean;
  telegramBotUsername: string | null;
  version: number;
  updatedAt: string;
  // False when SETTINGS_ENCRYPTION_KEY is missing, so a token can't be stored.
  encryptionAvailable: boolean;
  // False when SMTP isn't set up, so email notifications can't go out.
  emailConfigured: boolean;
}

// What a lookup of the bot's chats found. An answer from Telegram that says no is still an answer.
export interface ITelegramChatLookup {
  chats: ITelegramChat[];
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}

export interface IAlertChannelTestResult {
  channel: AlertChannel;
  ok: boolean;
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}

// Who did it, for a notice about something that happened after creation.
export interface IAlertNoticeContext {
  actorName: string | null;
  assigneeName: string | null;
  // The status the alert was moved to.
  status: string | null;
  // A new-alert notice that is going out late, after it failed the first time.
  resent: boolean;
}

// The alerts held during a burst, as one message.
export interface IAlertDigest {
  channel: AlertChannel;
  count: number;
  bySeverity: { severity: AlertSeverity; count: number }[];
  // One entry per rule, however many agents it fired on.
  topRules: {
    ruleId: string;
    // Only for a SIEMple rule, which goes by its name.
    ruleName?: string;
    ruleDescription: string | null;
    alerts: number;
    agents: number;
    // The agent's name when every alert of the rule is on that one agent.
    agentName: string | null;
  }[];
  url: string | null;
}

// A notice about a channel, not about an alert.
export interface IChannelNotice {
  kind: 'failing' | 'recovered';
  channel: AlertChannel;
  explanation: IDeliveryErrorExplanation | null;
  url: string | null;
}

export interface IChannelMonitorResult {
  opened: number;
  closed: number;
  noticesSent: number;
}

// What a notification says about its alert.
export interface IAlertNotice {
  alertId: string;
  event: AlertNotificationEvent;
  context: IAlertNoticeContext | null;
  severity: AlertSeverity;
  ruleId: string;
  // Set for SIEMple rules only, which have no level.
  ruleName: string | null;
  groupKey: string | null;
  ruleLevel: number | null;
  ruleDescription: string | null;
  agentId: string | null;
  agentName: string | null;
  count: number;
  firstSeen: string;
  mitreIds: string[];
  url: string | null;
}

export interface IDueAlertNotification {
  id: string;
  channel: AlertChannel;
  // Including this attempt.
  attempts: number;
  createdAt: Date;
  notice: Omit<IAlertNotice, 'url'>;
}

export interface IAlertDeliveryResult {
  claimed: number;
  sent: number;
  retrying: number;
  failed: number;
}

// The newest test notification to a channel.
export interface IAlertChannelTest {
  ok: boolean;
  at: string;
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}

// Counts are for the window; times are ISO strings.
export interface IAlertChannelDelivery {
  channel: AlertChannel;
  health: AlertChannelHealth;
  sent: number;
  failed: number;
  // Still being retried.
  retrying: number;
  // Waiting for a digest, so a delayed alert is explained.
  held: number;
  lastSentAt: string | null;
  lastFailedAt: string | null;
  lastError: string | null;
  explanation: IDeliveryErrorExplanation | null;
  lastTest: IAlertChannelTest | null;
  // Missed new-alert notices that could be re-sent: open alerts (capped at the limit), and how
  // many were skipped because their alert is no longer open.
  resendable: { willSend: number; open: number; closed: number };
}

// As the outbox recorded it.
export interface IRecordedDeliveryFailure {
  id: string;
  alertId: string;
  channel: AlertChannel;
  attempts: number;
  failedAt: string;
  error: string | null;
}

export interface IAlertDeliveryFailure extends IRecordedDeliveryFailure {
  explanation: IDeliveryErrorExplanation | null;
}

export interface IAlertDeliveryStatus {
  windowHours: number;
  channels: IAlertChannelDelivery[];
  failures: IAlertDeliveryFailure[];
}

// How many days of sent and failed notifications to keep (ALERT_NOTIFICATION_RETENTION_DAYS).
export interface IAlertNotificationRetentionConfig {
  retentionDays: number;
}

export interface IAlertNotificationPurgeResult {
  deleted: number;
  // Old test results, removed with them.
  checksDeleted: number;
}

// Whether Telegram accepts the saved token. A refusal is an answer, so it isn't an error.
export interface ITelegramTokenCheck {
  ok: boolean;
  username: string | null;
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}
export interface IResendResult {
  queued: number;
  // Missed ones left alone because their alert has been closed.
  skippedClosed: number;
}

export interface IChannelAssessment {
  enabled: boolean;
  // The resendable count isn't known from the outbox totals; the delivery status adds it.
  delivery: Omit<IAlertChannelDelivery, 'resendable'>;
  // The state from real notifications alone, without test notifications.
  realDeliveryHealth: AlertChannelHealth;
}
