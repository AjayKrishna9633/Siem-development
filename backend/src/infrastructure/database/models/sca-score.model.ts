import { Entity, PrimaryColumn, Column, Check } from 'typeorm';

// The result of one SCA scan of an agent against one policy. The rows with an agent's newest
// checked_at are its current policies; the others are history.
@Entity({ name: 'sca_scores' })
@Check(
  'CHK_sca_scores_counts',
  `"passed" >= 0 AND "failed" >= 0 AND "not_applicable" >= 0 AND "total" >= 0`,
)
@Check('CHK_sca_scores_score', '"score" BETWEEN 0 AND 100')
export class ScaScoreModel {
  // Wazuh's id. Not a foreign key: the agents table isn't kept in sync with Wazuh.
  @PrimaryColumn({
    type: 'varchar',
    length: 16,
    name: 'agent_id',
    primaryKeyConstraintName: 'PK_sca_scores',
  })
  agentId!: string;

  @PrimaryColumn({
    type: 'varchar',
    length: 64,
    name: 'policy_id',
    primaryKeyConstraintName: 'PK_sca_scores',
  })
  policyId!: string;

  // When the agent's scan ended, by Wazuh.
  @PrimaryColumn({
    type: 'timestamptz',
    name: 'last_scan_at',
    primaryKeyConstraintName: 'PK_sca_scores',
  })
  lastScanAt!: Date;

  // Text: Wazuh doesn't limit it, and one long name shouldn't fail the save.
  @Column({ type: 'text', name: 'policy_name' })
  policyName!: string;

  @Column({ type: 'integer' })
  passed!: number;

  @Column({ type: 'integer' })
  failed!: number;

  @Column({ type: 'integer', name: 'not_applicable' })
  notApplicable!: number;

  @Column({ type: 'integer' })
  total!: number;

  // Null when no check was applicable.
  @Column({ type: 'smallint', nullable: true })
  score!: number | null;

  // When SIEMple last saw this result.
  @Column({ type: 'timestamptz', name: 'checked_at' })
  checkedAt!: Date;
}
