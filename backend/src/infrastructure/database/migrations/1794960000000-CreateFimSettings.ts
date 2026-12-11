import type { MigrationInterface, QueryRunner } from 'typeorm';

// The paths administrators add to SIEMple's file integrity baseline (Settings → File integrity).
// One row, created empty, so the baseline job always has something to read.
export class CreateFimSettings1794960000000 implements MigrationInterface {
  name = 'CreateFimSettings1794960000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "fim_settings" (
        "id" smallint NOT NULL DEFAULT '1',
        "extras" jsonb NOT NULL,
        "version" integer NOT NULL DEFAULT '0',
        "updated_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "CHK_fim_settings_version" CHECK ("version" >= 0),
        CONSTRAINT "CHK_fim_settings_single_row" CHECK ("id" = 1),
        CONSTRAINT "PK_7265a0a646c77ad2b40077146ba" PRIMARY KEY ("id")
      )`);
    await queryRunner.query(`
      ALTER TABLE "fim_settings" ADD CONSTRAINT "FK_8ac441fc2d4b013e4ad1a523982"
        FOREIGN KEY ("updated_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    await queryRunner.query(`
      INSERT INTO "fim_settings" ("id", "extras")
      VALUES (1, '{"linux":{"watch":[],"ignore":[]},"windows":{"watch":[],"ignore":[]}}')`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "fim_settings" DROP CONSTRAINT "FK_8ac441fc2d4b013e4ad1a523982"`,
    );
    await queryRunner.query(`DROP TABLE "fim_settings"`);
  }
}
