import type { MigrationInterface, QueryRunner } from 'typeorm';

// The result of each test notification, so a channel that was failing is seen to work again
// once a test goes through. The error is scrubbed text, never the bot token.
export class CreateAlertChannelChecks1795477200000 implements MigrationInterface {
  name = 'CreateAlertChannelChecks1795477200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "alert_channel_checks" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "channel" character varying(16) NOT NULL,
        "ok" boolean NOT NULL,
        "error" character varying(500),
        "checked_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_alert_channel_checks_channel" CHECK ("channel" IN ('email', 'telegram')),
        CONSTRAINT "PK_alert_channel_checks" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_alert_channel_checks_channel_time" ON "alert_channel_checks" ("channel", "checked_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "alert_channel_checks"`);
  }
}
