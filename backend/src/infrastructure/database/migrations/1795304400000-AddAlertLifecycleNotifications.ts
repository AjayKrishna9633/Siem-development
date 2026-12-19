import type { MigrationInterface, QueryRunner } from 'typeorm';

// Notifications for what happens to an alert after it is created. Each outbox row says which
// event it announces, with the actor's name copied at write time. Existing rows are 'created'.
// The settings choose which of these events are announced; escalated and reopened by default.
export class AddAlertLifecycleNotifications1795304400000 implements MigrationInterface {
  name = 'AddAlertLifecycleNotifications1795304400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // The failed-rows index from AddAlertNotificationFailedAt orders by an expression, which the
    // model can't declare, so migration:check saw it as drift. A plain partial index on created_at
    // serves the same queries: they filter by the window and sort the few failures found.
    await queryRunner.query(`DROP INDEX "IDX_alert_notifications_failed"`);
    await queryRunner.query(`
      CREATE INDEX "IDX_alert_notifications_failed" ON "alert_notifications" ("created_at")
        WHERE "status" = 'failed'`);
    await queryRunner.query(`
      ALTER TABLE "alert_notifications"
        ADD "event" character varying(16) NOT NULL DEFAULT 'created',
        ADD "context" jsonb`);
    await queryRunner.query(`
      ALTER TABLE "alert_notifications" ADD CONSTRAINT "CHK_alert_notifications_event"
        CHECK ("event" IN ('created', 'escalated', 'assigned', 'reopened', 'closed'))`);
    await queryRunner.query(`
      ALTER TABLE "alert_settings"
        ADD "notify_events" text[] NOT NULL DEFAULT '{escalated,reopened}'`);
    await queryRunner.query(`
      ALTER TABLE "alert_settings" ADD CONSTRAINT "CHK_alert_settings_notify_events"
        CHECK ("notify_events" <@ ARRAY['escalated', 'assigned', 'reopened', 'closed']::text[])`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_alert_notifications_failed"`);
    await queryRunner.query(`
      CREATE INDEX "IDX_alert_notifications_failed" ON "alert_notifications"
        ("channel", (COALESCE("failed_at", "created_at")) DESC) WHERE "status" = 'failed'`);
    await queryRunner.query(
      `ALTER TABLE "alert_settings" DROP CONSTRAINT "CHK_alert_settings_notify_events"`,
    );
    await queryRunner.query(`ALTER TABLE "alert_settings" DROP COLUMN "notify_events"`);
    await queryRunner.query(
      `ALTER TABLE "alert_notifications" DROP CONSTRAINT "CHK_alert_notifications_event"`,
    );
    await queryRunner.query(
      `ALTER TABLE "alert_notifications" DROP COLUMN "context", DROP COLUMN "event"`,
    );
  }
}
