import type { MigrationInterface, QueryRunner } from 'typeorm';

// Agent events: the Wazuh alerts the ingest service reads from the manager's alerts.json.
//
// security_events is split into one partition per UTC day, so retention drops whole partitions
// instead of deleting rows. The columns are the fields every alert has (see
// tests/fixtures/wazuh-alerts/README.md) plus the few that filters need; the whole alert is kept
// in "event". Wazuh's alert id is unique per manager, and a re-read alert carries the same id and
// timestamp, so (alert_id, event_time) stops duplicates.
//
// ingest_checkpoints holds how far the ingest service has read: the dated alerts file and a byte
// offset, saved in the same transaction as the events.
//
// siemple_ingest is the role the ingest service connects as. It may only insert events, keep its
// checkpoint, and create a day's partition through security_events_ensure_partition(). It can't
// read events, drop partitions or touch any other table. Created NOLOGIN; the migrate step sets
// its password from INGEST_DB_PASSWORD.

const ENSURE = 'public.security_events_ensure_partition(date)';

export class CreateSecurityEvents1794614400000 implements MigrationInterface {
  name = 'CreateSecurityEvents1794614400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "security_events" (
        "id" bigserial NOT NULL,
        "event_time" TIMESTAMP WITH TIME ZONE NOT NULL,
        "received_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "alert_id" character varying(64) NOT NULL,
        "rule_id" character varying(16) NOT NULL,
        "rule_level" smallint NOT NULL,
        "rule_description" text,
        "rule_groups" text[] NOT NULL DEFAULT '{}',
        "mitre_ids" text[] NOT NULL DEFAULT '{}',
        "mitre_tactics" text[] NOT NULL DEFAULT '{}',
        "agent_id" character varying(16) NOT NULL,
        "agent_name" character varying(255) NOT NULL,
        "agent_ip" character varying(64),
        "manager_name" character varying(255) NOT NULL,
        "decoder" character varying(255) NOT NULL,
        "location" text NOT NULL,
        "src_ip" character varying(64),
        "src_user" character varying(255),
        "dst_user" character varying(255),
        "event" jsonb NOT NULL,
        CONSTRAINT "CHK_security_events_rule_level" CHECK ("rule_level" BETWEEN 0 AND 16),
        CONSTRAINT "PK_security_events" PRIMARY KEY ("id", "event_time"),
        CONSTRAINT "UQ_security_events_alert" UNIQUE ("alert_id", "event_time")
      ) PARTITION BY RANGE ("event_time")`);
    // Newest first, with id breaking ties: the order every list uses and pages by.
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_time" ON "security_events" ("event_time" DESC, "id" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_agent_time" ON "security_events" ("agent_id", "event_time" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_level_time" ON "security_events" ("rule_level", "event_time" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_rule_time" ON "security_events" ("rule_id", "event_time" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_groups" ON "security_events" USING gin ("rule_groups")`,
    );

    await queryRunner.query(`
      CREATE TABLE "ingest_checkpoints" (
        "source" character varying(32) NOT NULL,
        "file" character varying(255) NOT NULL,
        "offset" bigint NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_ingest_checkpoints_offset" CHECK ("offset" >= 0),
        CONSTRAINT "PK_ingest_checkpoints" PRIMARY KEY ("source")
      )`);

    // Creates the partition for one UTC day if it's missing; true when it created one. Runs as
    // the owner, so partitions always belong to the owner (who drops them for retention). The day
    // must be within ten years back and a week ahead, so a bad timestamp can't make thousands.
    await queryRunner.query(`
      CREATE FUNCTION public.security_events_ensure_partition(p_day date)
      RETURNS boolean
      LANGUAGE plpgsql
      SECURITY DEFINER
      SET search_path = pg_catalog, pg_temp
      AS $fn$
      DECLARE
        today date := (now() AT TIME ZONE 'UTC')::date;
        part text;
      BEGIN
        IF p_day IS NULL OR p_day > today + 7 OR p_day < today - 3660 THEN
          RAISE EXCEPTION 'security_events_ensure_partition: day out of range' USING ERRCODE = '22023';
        END IF;
        part := 'security_events_p' || to_char(p_day, 'YYYYMMDD');
        IF to_regclass('public.' || part) IS NOT NULL THEN
          RETURN false;
        END IF;
        EXECUTE format(
          'CREATE TABLE public.%I PARTITION OF public.security_events FOR VALUES FROM (%L) TO (%L)',
          part,
          to_char(p_day, 'YYYY-MM-DD') || ' 00:00:00+00',
          to_char(p_day + 1, 'YYYY-MM-DD') || ' 00:00:00+00');
        RETURN true;
      EXCEPTION WHEN duplicate_table THEN
        -- Another session created it between the check and the CREATE.
        RETURN false;
      END
      $fn$`);
    await queryRunner.query(`REVOKE ALL ON FUNCTION ${ENSURE} FROM PUBLIC`);

    // As for siemple_enroll: roles are cluster-wide, so it may exist already; reset it either way.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'siemple_ingest') THEN
          CREATE ROLE siemple_ingest NOLOGIN;
        END IF;
      END
      $$`);
    await queryRunner.query(
      `ALTER ROLE siemple_ingest NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 5`,
    );
    await queryRunner.query(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM siemple_ingest`);
    await queryRunner.query(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM siemple_ingest`);
    await queryRunner.query(`GRANT USAGE ON SCHEMA public TO siemple_ingest`);
    // INSERT alone is enough for a bare INSERT ... ON CONFLICT DO NOTHING (naming the conflict
    // columns would need SELECT on them). The only unique key that can clash is the alert's.
    // Rows go in through the parent, where Postgres checks the rights, so new partitions need no
    // grants of their own.
    await queryRunner.query(`GRANT INSERT ON "security_events" TO siemple_ingest`);
    await queryRunner.query(`GRANT USAGE ON SEQUENCE "security_events_id_seq" TO siemple_ingest`);
    await queryRunner.query(
      `GRANT SELECT, INSERT, UPDATE ON "ingest_checkpoints" TO siemple_ingest`,
    );
    await queryRunner.query(`GRANT EXECUTE ON FUNCTION ${ENSURE} TO siemple_ingest`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The role stays (another database may use it); dropping the objects drops their grants.
    await queryRunner.query(`REVOKE USAGE ON SCHEMA public FROM siemple_ingest`);
    await queryRunner.query(`DROP FUNCTION ${ENSURE}`);
    await queryRunner.query(`DROP TABLE "ingest_checkpoints"`);
    // Dropping the parent drops every partition with it.
    await queryRunner.query(`DROP TABLE "security_events"`);
  }
}
