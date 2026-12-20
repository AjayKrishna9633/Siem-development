import type { Severity } from '@/lib/severity.ts';

export type AlertLifecycleEvent = 'escalated' | 'assigned' | 'reopened' | 'closed';

export interface IAlertSettings {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  notifyMinSeverity: Severity;
  notifyEvents: AlertLifecycleEvent[];
  notifyChannelFailures: boolean;
  notifyDigest: boolean;
  digestThreshold: number;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
  // Write-only: the API says whether one is stored, never what it is.
  telegramTokenSet: boolean;
  // Which bot the token belongs to, when Telegram confirmed it when it was saved.
  telegramBotUsername: string | null;
  version: number;
  updatedAt: string;
  encryptionAvailable: boolean;
  emailConfigured: boolean;
}

export interface IAlertSettingsInput {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  notifyMinSeverity: Severity;
  notifyEvents: AlertLifecycleEvent[];
  notifyChannelFailures: boolean;
  notifyDigest: boolean;
  digestThreshold: number;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
  // Left out keeps the stored token; '' removes it.
  telegramToken?: string;
  version: number;
}

// What went wrong, in plain words, and what to do about it.
export interface IDeliveryErrorExplanation {
  cause: string;
  hint: string;
}

export interface IChannelTestResult {
  channel: AlertChannel;
  ok: boolean;
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}

export type AlertChannel = 'email' | 'telegram';

export type AlertChannelHealth = 'off' | 'no_data' | 'working' | 'degraded' | 'failing';

// The newest test notification to a channel.
export interface IAlertChannelTest {
  ok: boolean;
  at: string;
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}

export interface IAlertChannelDelivery {
  channel: AlertChannel;
  health: AlertChannelHealth;
  sent: number;
  failed: number;
  retrying: number;
  // Waiting for a digest, so a delayed alert is explained.
  held: number;
  lastSentAt: string | null;
  lastFailedAt: string | null;
  lastError: string | null;
  explanation: IDeliveryErrorExplanation | null;
  lastTest: IAlertChannelTest | null;
  // Missed new-alert notices that could be re-sent, and how many were skipped as closed.
  resendable: { willSend: number; open: number; closed: number };
}

export interface IAlertDeliveryFailure {
  id: string;
  alertId: string;
  channel: AlertChannel;
  attempts: number;
  failedAt: string;
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}

export interface IAlertDeliveryStatus {
  windowHours: number;
  channels: IAlertChannelDelivery[];
  failures: IAlertDeliveryFailure[];
}
export type TelegramChatType = 'private' | 'group' | 'supergroup' | 'channel';

export interface ITelegramChat {
  id: string;
  type: TelegramChatType;
  title: string;
}

// An answer from Telegram that says no is still an answer, with the reason.
export interface ITelegramChatLookup {
  chats: ITelegramChat[];
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}
// Whether Telegram accepts the saved token. A refusal is an answer, with its reason.
export interface ITelegramTokenCheck {
  ok: boolean;
  username: string | null;
  error: string | null;
  explanation: IDeliveryErrorExplanation | null;
}
export interface IResendResult {
  queued: number;
  skippedClosed: number;
}
