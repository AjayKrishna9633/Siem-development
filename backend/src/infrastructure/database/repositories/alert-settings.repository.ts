import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertSettingsRepository } from '../../../application/interfaces/repositories/alert-settings.repository.interface.ts';
import type { IAuditRecord } from '../../../application/interfaces/repositories/audit-log.repository.interface.ts';
import type { IAlertSettingsUpdate } from '../../../application/types/use-case/alert-settings.types.ts';
import type { IAlertSettings } from '../../../domain/types/alert.types.ts';
import type { AlertLifecycleEvent } from '../../../domain/types/alert.types.ts';
import type { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import type { IEncryptedSecret } from '../../../domain/types/email-settings.types.ts';
import { ALERT_SETTINGS_ROW_ID, AlertSettingsModel } from '../models/alert-settings.model.ts';
import { insertAuditRecord } from './audit-log.repository.ts';

export const toAlertSettings = (row: AlertSettingsModel): IAlertSettings => ({
  minLevel: row.minLevel,
  groupWindowMinutes: row.groupWindowMinutes,
  notifyCooldownMinutes: row.notifyCooldownMinutes,
  notifyMinSeverity: row.notifyMinSeverity as AlertSeverity,
  notifyEvents: row.notifyEvents as AlertLifecycleEvent[],
  notifyChannelFailures: row.notifyChannelFailures,
  notifyDigest: row.notifyDigest,
  digestThreshold: row.digestThreshold,
  emailEnabled: row.emailEnabled,
  emailRecipients: row.emailRecipients,
  telegramEnabled: row.telegramEnabled,
  telegramChatId: row.telegramChatId,
  telegramTokenSet: row.telegramTokenCiphertext !== null,
  telegramBotUsername: row.telegramBotUsername,
  version: row.version,
  updatedBy: row.updatedBy,
  updatedAt: row.updatedAt,
});

const missingRow = () =>
  new Error('The alert_settings row is missing. Run the database migrations.');

@injectable()
export class TypeOrmAlertSettingsRepository implements IAlertSettingsRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async get(): Promise<IAlertSettings> {
    const row = await this._db
      .getRepository(AlertSettingsModel)
      .findOneBy({ id: ALERT_SETTINGS_ROW_ID });
    if (!row) throw missingRow();
    return toAlertSettings(row);
  }

  async getTelegramToken(): Promise<IEncryptedSecret | null> {
    const row = await this._db
      .getRepository(AlertSettingsModel)
      .findOneBy({ id: ALERT_SETTINGS_ROW_ID });
    if (!row) throw missingRow();
    const {
      telegramTokenCiphertext,
      telegramTokenIv,
      telegramTokenAuthTag,
      telegramTokenKeyVersion,
    } = row;
    if (
      telegramTokenCiphertext === null ||
      telegramTokenIv === null ||
      telegramTokenAuthTag === null ||
      telegramTokenKeyVersion === null
    ) {
      return null;
    }
    return {
      ciphertext: telegramTokenCiphertext,
      iv: telegramTokenIv,
      authTag: telegramTokenAuthTag,
      keyVersion: telegramTokenKeyVersion,
    };
  }

  async setBotUsername(token: IEncryptedSecret, username: string): Promise<boolean> {
    const [rows] = await this._db.query<[{ id: number }[], number]>(
      `UPDATE alert_settings SET telegram_bot_username = $1
        WHERE id = $2 AND telegram_token_ciphertext = $3 AND telegram_token_iv = $4
    RETURNING id`,
      [username, ALERT_SETTINGS_ROW_ID, token.ciphertext, token.iv],
    );
    return rows.length > 0;
  }

  // One conditional UPDATE, so two saves of the same version can't both succeed.
  async save(
    update: IAlertSettingsUpdate,
    token: IEncryptedSecret | null | undefined,
    botUsername: string | null,
    expectedVersion: number,
    updatedBy: string,
    audit: (after: IAlertSettings) => IAuditRecord,
  ): Promise<IAlertSettings | null> {
    const params: unknown[] = [
      ALERT_SETTINGS_ROW_ID,
      expectedVersion,
      update.minLevel,
      update.groupWindowMinutes,
      update.notifyCooldownMinutes,
      update.emailEnabled,
      update.emailRecipients,
      update.telegramEnabled,
      update.telegramChatId,
      updatedBy,
      update.notifyMinSeverity,
      update.notifyEvents,
      update.notifyChannelFailures,
      update.notifyDigest,
      update.digestThreshold,
    ];
    let tokenSql = '';
    if (token !== undefined) {
      params.push(
        token?.ciphertext ?? null,
        token?.iv ?? null,
        token?.authTag ?? null,
        token?.keyVersion ?? null,
        botUsername,
      );
      tokenSql = `, telegram_token_ciphertext = $16, telegram_token_iv = $17,
                    telegram_token_auth_tag = $18, telegram_token_key_version = $19,
                    telegram_bot_username = $20`;
    }

    return this._db.transaction(async (manager) => {
      // TypeORM answers an UPDATE with [rows, rowCount].
      const [rows] = await manager.query<[{ id: number }[], number]>(
        `UPDATE alert_settings
            SET min_level = $3, group_window_minutes = $4, notify_cooldown_minutes = $5,
                email_enabled = $6, email_recipients = $7, telegram_enabled = $8,
                telegram_chat_id = $9, updated_by = $10, notify_min_severity = $11, notify_events = $12, notify_channel_failures = $13, notify_digest = $14, digest_threshold = $15 ${tokenSql},
                version = version + 1, updated_at = now()
          WHERE id = $1 AND version = $2
      RETURNING id`,
        params,
      );
      if (!rows[0]) return null;
      const row = await manager
        .getRepository(AlertSettingsModel)
        .findOneBy({ id: ALERT_SETTINGS_ROW_ID });
      if (!row) throw missingRow();
      const after = toAlertSettings(row);
      await insertAuditRecord(manager, audit(after));
      return after;
    });
  }
}
