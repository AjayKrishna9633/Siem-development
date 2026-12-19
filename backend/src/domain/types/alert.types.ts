import type { AlertSeverity } from '../enums/AlertSeverity.ts';

export type AlertChannel = 'email' | 'telegram';

export interface IAlertSettings {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  notifyMinSeverity: AlertSeverity;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
  telegramTokenSet: boolean;
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
}

// Whether a channel's messages are reaching people.
export type AlertChannelHealth = 'off' | 'no_data' | 'working' | 'degraded' | 'failing';

// A plain reading of a delivery error: what went wrong and what to do.
export interface IDeliveryErrorExplanation {
  cause: string;
  hint: string;
}
