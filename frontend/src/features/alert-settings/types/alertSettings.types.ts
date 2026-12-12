import type { Severity } from '@/lib/severity.ts';

export interface IAlertSettings {
  minLevel: number;
  groupWindowMinutes: number;
  notifyCooldownMinutes: number;
  notifyMinSeverity: Severity;
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
  // Write-only: the API says whether one is stored, never what it is.
  telegramTokenSet: boolean;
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
  emailEnabled: boolean;
  emailRecipients: string[];
  telegramEnabled: boolean;
  telegramChatId: string | null;
  // Left out keeps the stored token; '' removes it.
  telegramToken?: string;
  version: number;
}

export interface IChannelTestResult {
  channel: 'email' | 'telegram';
  ok: boolean;
  error: string | null;
}
