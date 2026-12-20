import type { MigrationInterface, QueryRunner } from 'typeorm';

// Remembers which channels have been reported as not delivering, so one break is announced once
// and its recovery once, across restarts and replicas. notify_channel_failures turns it off.
export class CreateAlertChannelState1795563600000 implements MigrationInterface {
  name = 'CreateAlertChannelState1795563600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "alert_channel_state" (
        "channel" character varying(16) NOT NULL,
        "failing_since" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "notice_sent_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "CHK_alert_channel_state_channel" CHECK ("channel" IN ('email', 'telegram')),
        CONSTRAINT "PK_alert_channel_state" PRIMARY KEY ("channel")
      )`);
    await queryRunner.query(
      `ALTER TABLE "alert_settings" ADD "notify_channel_failures" boolean NOT NULL DEFAULT true`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "alert_settings" DROP COLUMN "notify_channel_failures"`);
    await queryRunner.query(`DROP TABLE "alert_channel_state"`);
  }
}
