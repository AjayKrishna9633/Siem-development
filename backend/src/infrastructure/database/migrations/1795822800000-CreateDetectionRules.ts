import type { MigrationInterface, QueryRunner } from 'typeorm';

// SIEMple's own detection rules, with four to start from.
export class CreateDetectionRules1795822800000 implements MigrationInterface {
  name = 'CreateDetectionRules1795822800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "detection_rules" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "name" character varying(120) NOT NULL,
        "description" character varying(500),
        "type" character varying(16) NOT NULL,
        "source" character varying(16) NOT NULL,
        "conditions" jsonb NOT NULL,
        "group_by" character varying(16) NOT NULL,
        "threshold_count" smallint,
        "window_minutes" smallint,
        "severity" character varying(8) NOT NULL,
        "mitre_ids" text array NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "builtin" boolean NOT NULL DEFAULT false,
        "archived_at" TIMESTAMP WITH TIME ZONE,
        "version" integer NOT NULL DEFAULT '0',
        "last_event_id" bigint,
        "last_audit_at" TIMESTAMP WITH TIME ZONE,
        "last_audit_id" uuid,
        "last_fired_at" TIMESTAMP WITH TIME ZONE,
        "last_error" character varying(500),
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_detection_rules" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_detection_rules_name" CHECK (btrim("name") <> ''),
        CONSTRAINT "CHK_detection_rules_type" CHECK ("type" IN ('match', 'threshold')),
        CONSTRAINT "CHK_detection_rules_source" CHECK ("source" IN ('events', 'audit')),
        CONSTRAINT "CHK_detection_rules_severity" CHECK ("severity" IN ('low', 'medium', 'high', 'critical')),
        CONSTRAINT "CHK_detection_rules_conditions" CHECK (CASE WHEN jsonb_typeof("conditions") = 'array' THEN jsonb_array_length("conditions") BETWEEN 1 AND 5 ELSE false END),
        CONSTRAINT "CHK_detection_rules_group_by" CHECK (("source" = 'events' AND "group_by" IN ('src_ip', 'src_user', 'dst_user', 'agent_id')) OR ("source" = 'audit' AND "group_by" = 'ip_address')),
        CONSTRAINT "CHK_detection_rules_threshold" CHECK (("type" = 'match' AND "threshold_count" IS NULL AND "window_minutes" IS NULL) OR ("type" = 'threshold' AND "threshold_count" IS NOT NULL AND "window_minutes" IS NOT NULL AND "threshold_count" BETWEEN 2 AND 1000 AND "window_minutes" BETWEEN 1 AND 1440)),
        CONSTRAINT "CHK_detection_rules_mitre" CHECK (cardinality("mitre_ids") >= 1),
        CONSTRAINT "CHK_detection_rules_archived" CHECK ("archived_at" IS NULL OR (NOT "enabled" AND NOT "builtin")),
        CONSTRAINT "CHK_detection_rules_cursor" CHECK (("source" = 'events' AND "last_event_id" IS NOT NULL AND "last_audit_at" IS NULL AND "last_audit_id" IS NULL) OR ("source" = 'audit' AND "last_event_id" IS NULL AND "last_audit_at" IS NOT NULL AND "last_audit_id" IS NOT NULL)),
        CONSTRAINT "FK_detection_rules_created_by" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION,
        CONSTRAINT "FK_detection_rules_updated_by" FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION
      )`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_detection_rules_name" ON "detection_rules" ("name") WHERE "archived_at" IS NULL`);
    // Rules are archived, never deleted, so an alert always finds the rule that raised it.
    await queryRunner.query(`
      ALTER TABLE "alerts" ADD CONSTRAINT "FK_alerts_rule_ref"
        FOREIGN KEY ("rule_ref") REFERENCES "detection_rules"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    // Seeded here, not at startup, so an update never overwrites an administrator's changes. Fixed ids
    // let a later migration correct one. Each starts at the newest row: no alerts for history.
    await queryRunner.query(`
      INSERT INTO "detection_rules"
        ("id", "name", "description", "type", "source", "conditions", "group_by", "threshold_count", "window_minutes", "severity", "mitre_ids", "enabled", "builtin", "last_event_id", "last_audit_at", "last_audit_id")
      SELECT v.id::uuid, v.name, v.description, v.type, v.source, v.conditions::jsonb, v.group_by, v.n, v.w, 'high', v.mitre::text[], v.enabled, true,
             CASE WHEN v.source = 'events' THEN (SELECT COALESCE(max("id"), 0) FROM "security_events") END,
             CASE WHEN v.source = 'audit' THEN now() END,
             CASE WHEN v.source = 'audit' THEN '00000000-0000-0000-0000-000000000000'::uuid END
        FROM (VALUES
          ('5e1f0000-0000-4000-8000-000000000001', 'SIEMple login guessing', 'Repeated failed sign-ins to SIEMple from one address.', 'threshold', 'audit',
           '[{"field": "action", "op": "equals", "value": "auth.login.failure"}]', 'ip_address', 5, 5, '{T1110}', true),
          ('5e1f0000-0000-4000-8000-000000000002', 'SSH password guessing', 'Repeated failed SSH logins from one address, including ones too slow for Wazuh''s own rules.', 'threshold', 'events',
           '[{"field": "rule_id", "op": "in", "value": ["5710", "5712", "5716", "5760", "5763"]}]', 'src_ip', 5, 10, '{T1110}', true),
          ('5e1f0000-0000-4000-8000-000000000003', 'User account created or enabled', 'A user account was created on Linux, or created or enabled on Windows.', 'match', 'events',
           '[{"field": "rule_id", "op": "in", "value": ["5902", "60109"]}]', 'agent_id', NULL, NULL, '{T1136,T1098}', true),
          ('5e1f0000-0000-4000-8000-000000000004', 'Windows password guessing', 'Repeated failed Windows logons from one address.', 'threshold', 'events',
           '[{"field": "rule_id", "op": "equals", "value": "60122"}]', 'src_ip', 5, 10, '{T1110}', false)
        ) AS v(id, name, description, type, source, conditions, group_by, n, w, mitre, enabled)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Locked first, so nothing can be added between the check and the drop.
    await queryRunner.query(`
      LOCK TABLE "alerts", "detection_rules" IN ACCESS EXCLUSIVE MODE`);
    await queryRunner.query(`
      DO $$
      DECLARE
        raised integer;
        custom integer;
      BEGIN
        SELECT count(*) INTO raised FROM "alerts" WHERE "source" = 'rule';
        SELECT count(*) INTO custom FROM "detection_rules" WHERE NOT "builtin";
        IF raised > 0 OR custom > 0 THEN
          RAISE EXCEPTION 'Cannot undo CreateDetectionRules: % alert(s) raised by SIEMple rules and % custom rule(s) exist, and the older version cannot store them. To go back, restore the backup taken before the update.', raised, custom;
        END IF;
      END
      $$`);
    await queryRunner.query(`
      ALTER TABLE "alerts" DROP CONSTRAINT "FK_alerts_rule_ref"`);
    await queryRunner.query(`
      DROP TABLE "detection_rules"`);
  }
}
