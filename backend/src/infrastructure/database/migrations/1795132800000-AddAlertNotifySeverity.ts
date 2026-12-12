import type { MigrationInterface, QueryRunner } from 'typeorm';

// The lowest alert severity that is announced. 'high' keeps what installs already had.
export class AddAlertNotifySeverity1795132800000 implements MigrationInterface {
  name = 'AddAlertNotifySeverity1795132800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "alert_settings"
        ADD "notify_min_severity" character varying(8) NOT NULL DEFAULT 'high'`);
    await queryRunner.query(`
      ALTER TABLE "alert_settings" ADD CONSTRAINT "CHK_alert_settings_notify_severity"
        CHECK ("notify_min_severity" IN ('low', 'medium', 'high', 'critical'))`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "alert_settings" DROP CONSTRAINT "CHK_alert_settings_notify_severity"`,
    );
    await queryRunner.query(`ALTER TABLE "alert_settings" DROP COLUMN "notify_min_severity"`);
  }
}
