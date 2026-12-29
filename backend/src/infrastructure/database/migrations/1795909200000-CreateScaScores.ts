import type { MigrationInterface, QueryRunner } from 'typeorm';

// Every SCA scan of every agent, one row per policy, so the dashboard needn't ask Wazuh about each
// agent. No foreign key to agents: that table isn't kept in sync with Wazuh.
export class CreateScaScores1795909200000 implements MigrationInterface {
  name = 'CreateScaScores1795909200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "sca_scores" (
        "agent_id" character varying(16) NOT NULL,
        "policy_id" character varying(64) NOT NULL,
        "last_scan_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "policy_name" text NOT NULL,
        "passed" integer NOT NULL,
        "failed" integer NOT NULL,
        "not_applicable" integer NOT NULL,
        "total" integer NOT NULL,
        "score" smallint,
        "checked_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "CHK_sca_scores_counts"
          CHECK ("passed" >= 0 AND "failed" >= 0 AND "not_applicable" >= 0 AND "total" >= 0),
        CONSTRAINT "CHK_sca_scores_score" CHECK ("score" BETWEEN 0 AND 100),
        CONSTRAINT "PK_sca_scores" PRIMARY KEY ("agent_id", "policy_id", "last_scan_at")
      )`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "sca_scores"`);
  }
}
