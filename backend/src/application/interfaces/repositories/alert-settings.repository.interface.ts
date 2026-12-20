import type { IAlertSettings } from '../../../domain/types/alert.types.ts';
import type { IEncryptedSecret } from '../../../domain/types/email-settings.types.ts';
import type { IAlertSettingsUpdate } from '../../types/use-case/alert-settings.types.ts';
import type { IAuditRecord } from './audit-log.repository.interface.ts';

export interface IAlertSettingsRepository {
  get(): Promise<IAlertSettings>;
  getTelegramToken(): Promise<IEncryptedSecret | null>;
  // Names the bot a stored token belongs to, but only if that token is still the stored one, so a
  // token replaced in the meantime isn't given the old bot's name. Doesn't move the version.
  setBotUsername(token: IEncryptedSecret, username: string): Promise<boolean>;
  // token: undefined keeps the stored one, null clears it. botUsername goes with a new token and
  // is ignored when the token is kept. Null back means the version moved on.
  save(
    update: IAlertSettingsUpdate,
    token: IEncryptedSecret | null | undefined,
    botUsername: string | null,
    expectedVersion: number,
    updatedBy: string,
    audit: (after: IAlertSettings) => IAuditRecord,
  ): Promise<IAlertSettings | null>;
}
