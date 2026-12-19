import type { MigrationInterface, QueryRunner } from 'typeorm';

// The bot a stored token belongs to, learned from Telegram when the token is saved, so the
// settings page can say which bot it is without calling Telegram on every load. Null for tokens
// saved before this, or when Telegram could not be reached at the time.
export class AddAlertTelegramBotUsername1795390800000 implements MigrationInterface {
  name = 'AddAlertTelegramBotUsername1795390800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "alert_settings" ADD "telegram_bot_username" character varying(64)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "alert_settings" DROP COLUMN "telegram_bot_username"`);
  }
}
