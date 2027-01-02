import type { MigrationInterface, QueryRunner } from 'typeorm';

// Hunts people keep under a name, private or shared with everyone.
export class CreateSavedHunts1795995600000 implements MigrationInterface {
  name = 'CreateSavedHunts1795995600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "saved_hunts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "owner_id" uuid NOT NULL,
        "name" character varying(120) NOT NULL,
        "conditions" jsonb NOT NULL,
        "q" character varying(100),
        "range" character varying(8) NOT NULL,
        "shared" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_saved_hunts" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_saved_hunts_name" CHECK (btrim("name") <> ''),
        CONSTRAINT "CHK_saved_hunts_conditions" CHECK (CASE WHEN jsonb_typeof("conditions") = 'array' THEN jsonb_array_length("conditions") BETWEEN 1 AND 5 ELSE false END),
        CONSTRAINT "CHK_saved_hunts_q" CHECK ("q" <> ''),
        CONSTRAINT "CHK_saved_hunts_range" CHECK ("range" IN ('1h', '24h', '7d', '30d')),
        CONSTRAINT "FK_saved_hunts_owner" FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION
      )`);
    await queryRunner.query(`
      CREATE UNIQUE INDEX "UQ_saved_hunts_owner_name" ON "saved_hunts" ("owner_id", "name")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "saved_hunts"`);
  }
}
