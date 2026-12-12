import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';

// What an administrator can change; the token travels separately and is never read back.
export interface IAlertSettingsUpdate {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  notifyMinSeverity: AlertSeverity;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
}

export interface IAlertSettingsView extends IAlertSettingsUpdate {
  telegramTokenSet: boolean;
  version: number;
  updatedAt: string;
  // False when SETTINGS_ENCRYPTION_KEY is missing, so a token can't be stored.
  encryptionAvailable: boolean;
  // False when SMTP isn't set up, so email notifications can't go out.
  emailConfigured: boolean;
}

export interface IAlertChannelTestResult {
  channel: AlertChannel;
  ok: boolean;
  error: string | null;
}

// What a notification says about its alert.
export interface IAlertNotice {
  alertId: string;
  severity: AlertSeverity;
  ruleId: string;
  ruleLevel: number;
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
  notice: Omit<IAlertNotice, 'url'>;
}

export interface IAlertDeliveryResult {
  claimed: number;
  sent: number;
  retrying: number;
  failed: number;
}
