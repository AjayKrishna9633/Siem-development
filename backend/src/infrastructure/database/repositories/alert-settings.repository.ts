import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertSettingsRepository } from '../../../application/interfaces/repositories/alert-settings.repository.interface.ts';
import type { IAlertSettings } from '../../../domain/types/alert.types.ts';
import { ALERT_SETTINGS_ROW_ID, AlertSettingsModel } from '../models/alert-settings.model.ts';

export const toAlertSettings = (row: AlertSettingsModel): IAlertSettings => ({
  minLevel: row.minLevel,
  groupWindowMinutes: row.groupWindowMinutes,
  notifyCooldownMinutes: row.notifyCooldownMinutes,
  emailEnabled: row.emailEnabled,
  emailRecipients: row.emailRecipients,
  telegramEnabled: row.telegramEnabled,
  telegramChatId: row.telegramChatId,
  telegramTokenSet: row.telegramTokenCiphertext !== null,
  version: row.version,
  updatedBy: row.updatedBy,
  updatedAt: row.updatedAt,
});

@injectable()
export class TypeOrmAlertSettingsRepository implements IAlertSettingsRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async get(): Promise<IAlertSettings> {
    const row = await this._db
      .getRepository(AlertSettingsModel)
      .findOneBy({ id: ALERT_SETTINGS_ROW_ID });
    if (!row) throw new Error('The alert_settings row is missing. Run the database migrations.');
    return toAlertSettings(row);
  }
}
