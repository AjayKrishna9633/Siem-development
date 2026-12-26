import type { MigrationInterface, QueryRunner } from 'typeorm';

// Makes room for alerts raised by SIEMple's own rules, which may have no agent, Wazuh level or
// event. An event can now be in one Wazuh alert and also in rule alerts.
export class PrepareRuleAlerts1795736400000 implements MigrationInterface {
  name = 'PrepareRuleAlerts1795736400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "alert_events"
        ADD "source" character varying(16) NOT NULL DEFAULT 'wazuh',
        ADD CONSTRAINT "CHK_alert_events_source" CHECK ("source" IN ('wazuh', 'rule'))`);
    await queryRunner.query(`ALTER TABLE "alert_events" DROP CONSTRAINT "UQ_alert_events_event"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_alert_events_wazuh_event" ON "alert_events" ("event_time", "event_id") WHERE "source" = 'wazuh'`,
    );
    // The retention purge deletes links of both kinds by time, which the partial index can't serve.
    await queryRunner.query(
      `CREATE INDEX "IDX_alert_events_event" ON "alert_events" ("event_time", "event_id")`,
    );

    await queryRunner.query(`
      ALTER TABLE "alerts"
        ADD "group_key" character varying(255),
        ADD "rule_name" character varying(120),
        ALTER COLUMN "rule_level" DROP NOT NULL,
        ALTER COLUMN "last_event_id" DROP NOT NULL,
        ALTER COLUMN "last_event_time" DROP NOT NULL,
        ADD CONSTRAINT "CHK_alerts_wazuh_fields" CHECK ("source" <> 'wazuh' OR ("rule_level" IS NOT NULL AND "last_event_id" IS NOT NULL AND "last_event_time" IS NOT NULL)),
        ADD CONSTRAINT "CHK_alerts_siemple_fields" CHECK ("source" <> 'rule' OR ("group_key" IS NOT NULL AND "rule_name" IS NOT NULL)),
        ADD CONSTRAINT "CHK_alerts_last_event" CHECK (("last_event_id" IS NULL) = ("last_event_time" IS NULL))`);
    // Closed alerts too: a rule must not count again what its last closed alert already covered.
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_rule_group" ON "alerts" ("rule_ref", "group_key", "last_seen" DESC) WHERE "source" = 'rule'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_rule_notified" ON "alerts" ("rule_ref", "group_key", "notified_at" DESC) WHERE "source" = 'rule' AND "notified_at" IS NOT NULL`,
    );
  }

  // Refuses while rule alerts exist: the older version can't store them, and deleting alerts is
  // never a side effect of going back. The lock keeps one from arriving after the check.
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`LOCK TABLE "alerts", "alert_events" IN ACCESS EXCLUSIVE MODE`);
    await queryRunner.query(`
      DO $$
      DECLARE
        n integer;
      BEGIN
        SELECT count(*) INTO n FROM "alerts" WHERE "source" = 'rule';
        IF n > 0 OR EXISTS (SELECT 1 FROM "alert_events" WHERE "source" = 'rule') THEN
          RAISE EXCEPTION 'Cannot undo PrepareRuleAlerts: % alert(s) raised by SIEMple rules exist, and the older version cannot store them. To go back, restore the backup taken before the update.', n;
        END IF;
      END
      $$`);
    await queryRunner.query(`DROP INDEX "IDX_alerts_rule_notified"`);
    await queryRunner.query(`DROP INDEX "IDX_alerts_rule_group"`);
    await queryRunner.query(`
      ALTER TABLE "alerts"
        DROP CONSTRAINT "CHK_alerts_last_event",
        DROP CONSTRAINT "CHK_alerts_siemple_fields",
        DROP CONSTRAINT "CHK_alerts_wazuh_fields",
        ALTER COLUMN "last_event_time" SET NOT NULL,
        ALTER COLUMN "last_event_id" SET NOT NULL,
        ALTER COLUMN "rule_level" SET NOT NULL,
        DROP COLUMN "rule_name",
        DROP COLUMN "group_key"`);
    await queryRunner.query(`DROP INDEX "IDX_alert_events_event"`);
    await queryRunner.query(`DROP INDEX "UQ_alert_events_wazuh_event"`);
    await queryRunner.query(`
      ALTER TABLE "alert_events"
        DROP CONSTRAINT "CHK_alert_events_source",
        DROP COLUMN "source"`);
    await queryRunner.query(
      `ALTER TABLE "alert_events" ADD CONSTRAINT "UQ_alert_events_event" UNIQUE ("event_time", "event_id")`,
    );
  }
}
