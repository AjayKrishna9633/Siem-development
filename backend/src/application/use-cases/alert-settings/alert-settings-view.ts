import type { IAlertSettings } from '../../../domain/types/alert.types.ts';
import type { AuditJson } from '../../../domain/types/audit.types.ts';
import type {
  IAlertSettingsUpdate,
  IAlertSettingsView,
} from '../../types/use-case/alert-settings.types.ts';

export const ALERT_SETTINGS_FIELDS = [
  'minLevel',
  'groupWindowMinutes',
  'notifyCooldownMinutes',
  'notifyMinSeverity',
  'notifyEvents',
  'notifyChannelFailures',
  'notifyDigest',
  'digestThreshold',
  'emailEnabled',
  'emailRecipients',
  'telegramEnabled',
  'telegramChatId',
] as const satisfies readonly (keyof IAlertSettingsUpdate)[];

type Field = (typeof ALERT_SETTINGS_FIELDS)[number];

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export const changedAlertSettings = (
  before: IAlertSettingsUpdate,
  after: IAlertSettingsUpdate,
): Field[] => ALERT_SETTINGS_FIELDS.filter((f) => !same(before[f], after[f]));

export const pickAlertSettings = (settings: IAlertSettingsUpdate, fields: Field[]): AuditJson =>
  Object.fromEntries(fields.map((f) => [f, settings[f]]));

export const toAlertSettingsView = (
  s: IAlertSettings,
  encryptionAvailable: boolean,
  emailConfigured: boolean,
): IAlertSettingsView => ({
  minLevel: s.minLevel,
  groupWindowMinutes: s.groupWindowMinutes,
  notifyCooldownMinutes: s.notifyCooldownMinutes,
  notifyMinSeverity: s.notifyMinSeverity,
  notifyEvents: s.notifyEvents,
  notifyChannelFailures: s.notifyChannelFailures,
  notifyDigest: s.notifyDigest,
  digestThreshold: s.digestThreshold,
  emailEnabled: s.emailEnabled,
  emailRecipients: s.emailRecipients,
  telegramEnabled: s.telegramEnabled,
  telegramChatId: s.telegramChatId,
  telegramTokenSet: s.telegramTokenSet,
  telegramBotUsername: s.telegramBotUsername,
  version: s.version,
  updatedAt: s.updatedAt.toISOString(),
  encryptionAvailable,
  emailConfigured,
});
