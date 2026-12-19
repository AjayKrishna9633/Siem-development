import type { MigrationInterface, QueryRunner } from 'typeorm';

// When a delivery gave up, so the settings page can say when a channel last failed.
// Rows that failed before this column existed stay null and fall back to created_at.
export class AddAlertNotificationFailedAt1795218000000 implements MigrationInterface {
  name = 'AddAlertNotificationFailedAt1795218000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "alert_notifications" ADD "failed_at" TIMESTAMPTZ`);
    await queryRunner.query(`
      CREATE INDEX "IDX_alert_notifications_failed" ON "alert_notifications"
        ("channel", (COALESCE("failed_at", "created_at")) DESC) WHERE "status" = 'failed'`);
    await queryRunner.query(`
      CREATE INDEX "IDX_alert_notifications_created" ON "alert_notifications" ("created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_alert_notifications_created"`);
    await queryRunner.query(`DROP INDEX "IDX_alert_notifications_failed"`);
    await queryRunner.query(`ALTER TABLE "alert_notifications" DROP COLUMN "failed_at"`);
  }
}
