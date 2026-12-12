import type { IAlertSettings } from '../../../domain/types/alert.types.ts';
import type { IEncryptedSecret } from '../../../domain/types/email-settings.types.ts';
import type { IAlertSettingsUpdate } from '../../types/use-case/alert-settings.types.ts';
import type { IAuditRecord } from './audit-log.repository.interface.ts';

export interface IAlertSettingsRepository {
  get(): Promise<IAlertSettings>;
  getTelegramToken(): Promise<IEncryptedSecret | null>;
  // token: undefined keeps the stored one, null clears it. Null back means the version moved on.
  save(
    update: IAlertSettingsUpdate,
    token: IEncryptedSecret | null | undefined,
    expectedVersion: number,
    updatedBy: string,
    audit: (after: IAlertSettings) => IAuditRecord,
  ): Promise<IAlertSettings | null>;
}
