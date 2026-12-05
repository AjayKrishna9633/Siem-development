import type { MigrationInterface, QueryRunner } from 'typeorm';

// Free-text search over agent events: a trigram index on the text analysts search for (the
// rule's description, the agent, the users and source IP, and the raw log line). pg_trgm ships
// with Postgres and is a trusted extension, so the database owner can enable it.
//
// The query must use exactly this expression to use the index; it is repeated in
// infrastructure/database/queries/security-event.query.ts (EVENT_SEARCH_TEXT), and a test checks
// that the two still match.
export const EVENT_SEARCH_TEXT_V1 = `(coalesce(rule_description, '') || ' ' || agent_name || ' ' || coalesce(src_ip, '') || ' ' || coalesce(src_user, '') || ' ' || coalesce(dst_user, '') || ' ' || coalesce(event ->> 'full_log', ''))`;

export class AddSecurityEventSearch1794700800000 implements MigrationInterface {
  name = 'AddSecurityEventSearch1794700800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_search" ON "security_events"
         USING gin (${EVENT_SEARCH_TEXT_V1} gin_trgm_ops)`,
    );
    // The MITRE technique filter.
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_mitre" ON "security_events" USING gin ("mitre_ids")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_security_events_mitre"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_security_events_search"`);
    // The extension stays: other schemas may use it, and it costs nothing unused.
  }
}
