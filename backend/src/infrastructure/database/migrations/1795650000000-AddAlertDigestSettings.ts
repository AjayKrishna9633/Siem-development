import type { MigrationInterface, QueryRunner } from 'typeorm';

// During a burst, the alerts past a threshold are held for a couple of minutes and sent as one
// digest. On by default; the threshold counts new-alert messages to a channel in two minutes.
export class AddAlertDigestSettings1795650000000 implements MigrationInterface {
  name = 'AddAlertDigestSettings1795650000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "alert_settings"
        ADD "notify_digest" boolean NOT NULL DEFAULT true,
        ADD "digest_threshold" smallint NOT NULL DEFAULT 5`);
    await queryRunner.query(`
      ALTER TABLE "alert_settings" ADD CONSTRAINT "CHK_alert_settings_digest_threshold"
        CHECK ("digest_threshold" BETWEEN 2 AND 50)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "alert_settings" DROP CONSTRAINT "CHK_alert_settings_digest_threshold"`,
    );
    await queryRunner.query(
      `ALTER TABLE "alert_settings" DROP COLUMN "digest_threshold", DROP COLUMN "notify_digest"`,
    );
  }
}
