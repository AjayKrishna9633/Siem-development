export type AlertChannel = 'email' | 'telegram';

export interface IAlertSettings {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
  telegramTokenSet: boolean;
  version: number;
  updatedBy: string | null;
  updatedAt: Date;
}
