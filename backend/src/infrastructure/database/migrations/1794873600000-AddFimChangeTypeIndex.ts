import type { MigrationInterface, QueryRunner } from 'typeorm';
import { FIM_PREDICATE } from './1794787200000-AddFimChangeIndexes.ts';

// The File integrity page's "Added / Changed / Deleted" filter. Without this index Postgres walks
// every FIM change newest first until it has a page, which is quick for a common type but reads
// all of them when a type is rare in the range (a month with no deletions): 0.6 s with 200,000
// FIM changes. With the type first and the time after it, the rows come out already in order.
// Partial and on the same expression as the query, like the other FIM indexes (a test checks).
export const FIM_CHANGE_EXPRESSION = `(event -> 'syscheck' ->> 'event')`;

export class AddFimChangeTypeIndex1794873600000 implements MigrationInterface {
  name = 'AddFimChangeTypeIndex1794873600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE INDEX "IDX_security_events_fim_change" ON "security_events"
         (${FIM_CHANGE_EXPRESSION}, "event_time" DESC, "id" DESC)
         WHERE ${FIM_PREDICATE}`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "public"."IDX_security_events_fim_change"`);
  }
}
