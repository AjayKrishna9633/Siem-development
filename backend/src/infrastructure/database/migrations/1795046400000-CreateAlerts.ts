import type { MigrationInterface, QueryRunner } from 'typeorm';

const OPEN = `"status" IN ('new', 'acknowledged', 'investigating')`;

// The alert queue: alerts, their events and notes, its settings, the notification outbox and the
// creation job's cursor. alert_events and alert_checkpoints have no model (raw SQL only).
export class CreateAlerts1795046400000 implements MigrationInterface {
  name = 'CreateAlerts1795046400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "alerts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "source" character varying(16) NOT NULL DEFAULT 'wazuh',
        "rule_id" character varying(64) NOT NULL,
        "rule_ref" uuid,
        "rule_level" smallint NOT NULL,
        "rule_description" text,
        "severity" character varying(8) NOT NULL,
        "agent_id" character varying(16),
        "agent_name" character varying(255),
        "mitre_ids" text array NOT NULL DEFAULT '{}',
        "count" integer NOT NULL DEFAULT '1',
        "first_seen" TIMESTAMP WITH TIME ZONE NOT NULL,
        "last_seen" TIMESTAMP WITH TIME ZONE NOT NULL,
        "last_event_id" bigint NOT NULL,
        "last_event_time" TIMESTAMP WITH TIME ZONE NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'new',
        "assignee_id" uuid,
        "escalated" boolean NOT NULL DEFAULT false,
        "notified_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT '0',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_alerts_seen" CHECK ("first_seen" <= "last_seen"),
        CONSTRAINT "CHK_alerts_count" CHECK ("count" >= 1),
        CONSTRAINT "CHK_alerts_status" CHECK ("status" IN ('new', 'acknowledged', 'investigating', 'resolved', 'false_positive')),
        CONSTRAINT "CHK_alerts_severity" CHECK ("severity" IN ('low', 'medium', 'high', 'critical')),
        CONSTRAINT "CHK_alerts_rule_level" CHECK ("rule_level" BETWEEN 0 AND 16),
        CONSTRAINT "CHK_alerts_rule_ref" CHECK ("source" <> 'rule' OR "rule_ref" IS NOT NULL),
        CONSTRAINT "CHK_alerts_source" CHECK ("source" IN ('wazuh', 'rule')),
        CONSTRAINT "PK_60f895662df096bfcdfab7f4b96" PRIMARY KEY ("id")
      )`);
    // The default queue: open alerts, newest activity first.
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_open_last_seen" ON "alerts" ("last_seen" DESC, "id" DESC) WHERE ${OPEN}`,
    );
    // One status at a time; closed alerts grow without bound.
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_status_last_seen" ON "alerts" ("status", "last_seen" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_severity_last_seen" ON "alerts" ("severity", "last_seen" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_assignee_last_seen" ON "alerts" ("assignee_id", "last_seen" DESC) WHERE "assignee_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_agent_last_seen" ON "alerts" ("agent_id", "last_seen" DESC)`,
    );
    // The creation job: the open alert for a rule on an agent.
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_open_group" ON "alerts" ("source", "rule_id", "agent_id", "last_seen" DESC) WHERE ${OPEN}`,
    );
    // The notification cooldown.
    await queryRunner.query(
      `CREATE INDEX "IDX_alerts_notified" ON "alerts" ("source", "rule_id", "agent_id", "notified_at" DESC) WHERE "notified_at" IS NOT NULL`,
    );
    await queryRunner.query(`
      ALTER TABLE "alerts" ADD CONSTRAINT "FK_8260d4a98d9091b41cc2d4a4282"
        FOREIGN KEY ("assignee_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);

    // No foreign key to security_events: it would block dropping old partitions.
    await queryRunner.query(`
      CREATE TABLE "alert_events" (
        "alert_id" uuid NOT NULL,
        "event_id" bigint NOT NULL,
        "event_time" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_alert_events" PRIMARY KEY ("alert_id", "event_time", "event_id"),
        CONSTRAINT "UQ_alert_events_event" UNIQUE ("event_time", "event_id"),
        CONSTRAINT "FK_alert_events_alert" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id")
      )`);

    await queryRunner.query(`
      CREATE TABLE "alert_notes" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "alert_id" uuid NOT NULL,
        "author_id" uuid,
        "author_name" character varying(255) NOT NULL,
        "body" text NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp(),
        CONSTRAINT "CHK_alert_notes_body" CHECK (char_length("body") BETWEEN 1 AND 4000),
        CONSTRAINT "PK_a95fd471ec08a375c05fcc87653" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_alert_notes_alert" ON "alert_notes" ("alert_id", "created_at")`,
    );
    await queryRunner.query(`
      ALTER TABLE "alert_notes" ADD CONSTRAINT "FK_7d169668681bf628393767a7393"
        FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    await queryRunner.query(`
      ALTER TABLE "alert_notes" ADD CONSTRAINT "FK_fc76d982ab5a73690ef03703419"
        FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    await queryRunner.query(`
      CREATE FUNCTION "alert_notes_reject_change"() RETURNS trigger AS $$
      BEGIN
        RAISE EXCEPTION 'alert_notes is append-only (% rejected)', TG_OP;
      END;
      $$ LANGUAGE plpgsql`);
    await queryRunner.query(`
      CREATE TRIGGER "alert_notes_append_only"
      BEFORE UPDATE OR DELETE ON "alert_notes"
      FOR EACH ROW EXECUTE FUNCTION "alert_notes_reject_change"()`);
    await queryRunner.query(`
      CREATE TRIGGER "alert_notes_no_truncate"
      BEFORE TRUNCATE ON "alert_notes"
      FOR EACH STATEMENT EXECUTE FUNCTION "alert_notes_reject_change"()`);

    await queryRunner.query(`
      CREATE TABLE "alert_settings" (
        "id" smallint NOT NULL DEFAULT '1',
        "min_level" smallint NOT NULL DEFAULT '10',
        "group_window_minutes" integer NOT NULL DEFAULT '15',
        "notify_cooldown_minutes" integer NOT NULL DEFAULT '30',
        "email_enabled" boolean NOT NULL DEFAULT false,
        "email_recipients" text array NOT NULL DEFAULT '{}',
        "telegram_enabled" boolean NOT NULL DEFAULT false,
        "telegram_chat_id" character varying(64),
        "telegram_token_ciphertext" text,
        "telegram_token_iv" character varying(32),
        "telegram_token_auth_tag" character varying(32),
        "telegram_token_key_version" smallint,
        "version" integer NOT NULL DEFAULT '0',
        "updated_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_alert_settings_version" CHECK ("version" >= 0),
        CONSTRAINT "CHK_alert_settings_cooldown" CHECK ("notify_cooldown_minutes" BETWEEN 0 AND 1440),
        CONSTRAINT "CHK_alert_settings_window" CHECK ("group_window_minutes" BETWEEN 1 AND 1440),
        CONSTRAINT "CHK_alert_settings_min_level" CHECK ("min_level" BETWEEN 3 AND 16),
        CONSTRAINT "CHK_alert_settings_single_row" CHECK ("id" = 1),
        CONSTRAINT "PK_9f318561ba481069150ca1fff62" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(`
      ALTER TABLE "alert_settings" ADD CONSTRAINT "FK_9c4e3c98dc8427413621cc27fde"
        FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    await queryRunner.query(`INSERT INTO "alert_settings" ("id") VALUES (1)`);

    await queryRunner.query(`
      CREATE TABLE "alert_notifications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "alert_id" uuid NOT NULL,
        "channel" character varying(16) NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'pending',
        "attempts" smallint NOT NULL DEFAULT '0',
        "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "last_error" character varying(500),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "sent_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "CHK_alert_notifications_status" CHECK ("status" IN ('pending', 'sent', 'failed')),
        CONSTRAINT "CHK_alert_notifications_channel" CHECK ("channel" IN ('email', 'telegram')),
        CONSTRAINT "PK_4e0b86df24774d1111c4a02b9c9" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(
      `CREATE INDEX "IDX_alert_notifications_due" ON "alert_notifications" ("next_attempt_at") WHERE "status" = 'pending'`,
    );
    await queryRunner.query(`
      ALTER TABLE "alert_notifications" ADD CONSTRAINT "FK_4efd9357c55ffe0a97ecfacd020"
        FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);

    // Starts at the newest event, so history from before the upgrade isn't turned into alerts.
    await queryRunner.query(`
      CREATE TABLE "alert_checkpoints" (
        "source" character varying(32) NOT NULL,
        "last_event_id" bigint NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_alert_checkpoints" PRIMARY KEY ("source")
      )`);
    await queryRunner.query(`
      INSERT INTO "alert_checkpoints" ("source", "last_event_id")
      SELECT 'wazuh-events', COALESCE(max("id"), 0) FROM "security_events"`);

    // An alert's history, read from the audit log.
    await queryRunner.query(
      `CREATE INDEX "IDX_audit_logs_target" ON "audit_logs" ("target_type", "target_id", "occurred_at" DESC)`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_audit_logs_target"`);
    await queryRunner.query(`DROP TABLE "alert_checkpoints"`);
    await queryRunner.query(`DROP TABLE "alert_notifications"`);
    await queryRunner.query(`DROP TABLE "alert_settings"`);
    await queryRunner.query(`DROP TABLE "alert_notes"`);
    await queryRunner.query(`DROP FUNCTION "alert_notes_reject_change"()`);
    await queryRunner.query(`DROP TABLE "alert_events"`);
    await queryRunner.query(`DROP TABLE "alerts"`);
  }
}
