import type { MigrationInterface, QueryRunner } from 'typeorm';

// File integrity (FIM) changes are the security_events whose rule groups include 'syscheck'. The
// changed file's path is inside the stored alert (event -> 'syscheck' ->> 'path'), so these
// indexes read it from there: no new column, nothing for the ingest service to fill in, and the
// FIM alerts already stored are covered at once.
//
// Both are partial (FIM rows only), so they cost space only for FIM alerts. Queries must repeat
// the predicate literally (rule_groups @> ARRAY['syscheck']::text[]) and, for the path index, the
// same expression; infrastructure/database/queries/fim-change.query.ts does, and a test checks
// that the plans use them.
export const FIM_PREDICATE = `rule_groups @> ARRAY['syscheck']::text[]`;
export const FIM_PATH_EXPRESSION = `(event -> 'syscheck' ->> 'path')`;

export class AddFimChangeIndexes1794787200000 implements MigrationInterface {
  name = 'AddFimChangeIndexes1794787200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Newest first, for the File integrity page with no path filter.
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_fim_time" ON "security_events" ("event_time" DESC, "id" DESC)
         WHERE ${FIM_PREDICATE}`,
    );
    // Exact path and "under this folder" (LIKE 'prefix%'): text_pattern_ops makes prefix matching
    // use the index whatever the database's collation.
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_fim_path" ON "security_events"
         (${FIM_PATH_EXPRESSION} text_pattern_ops, "event_time" DESC)
         WHERE ${FIM_PREDICATE}`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_security_events_fim_path"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_security_events_fim_time"`);
  }
}
