import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Check,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { UserModel } from './user.model.ts';

// Read and written through raw SQL; the model keeps migration:check honest.
@Entity({ name: 'detection_rules' })
@Check('CHK_detection_rules_name', `btrim("name") <> ''`)
@Check('CHK_detection_rules_type', `"type" IN ('match', 'threshold')`)
@Check('CHK_detection_rules_source', `"source" IN ('events', 'audit')`)
@Check('CHK_detection_rules_severity', `"severity" IN ('low', 'medium', 'high', 'critical')`)
@Check(
  'CHK_detection_rules_conditions',
  `CASE WHEN jsonb_typeof("conditions") = 'array' THEN jsonb_array_length("conditions") BETWEEN 1 AND 5 ELSE false END`,
)
@Check(
  'CHK_detection_rules_group_by',
  `("source" = 'events' AND "group_by" IN ('src_ip', 'src_user', 'dst_user', 'agent_id')) OR ("source" = 'audit' AND "group_by" = 'ip_address')`,
)
@Check(
  'CHK_detection_rules_threshold',
  `("type" = 'match' AND "threshold_count" IS NULL AND "window_minutes" IS NULL) OR ("type" = 'threshold' AND "threshold_count" IS NOT NULL AND "window_minutes" IS NOT NULL AND "threshold_count" BETWEEN 2 AND 1000 AND "window_minutes" BETWEEN 1 AND 1440)`,
)
@Check('CHK_detection_rules_mitre', `cardinality("mitre_ids") >= 1`)
@Check('CHK_detection_rules_archived', `"archived_at" IS NULL OR (NOT "enabled" AND NOT "builtin")`)
@Check(
  'CHK_detection_rules_cursor',
  `("source" = 'events' AND "last_event_id" IS NOT NULL AND "last_audit_at" IS NULL AND "last_audit_id" IS NULL) OR ("source" = 'audit' AND "last_event_id" IS NULL AND "last_audit_at" IS NOT NULL AND "last_audit_id" IS NOT NULL)`,
)
@Index('UQ_detection_rules_name', ['name'], { unique: true, where: '"archived_at" IS NULL' })
export class DetectionRuleModel {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 16 })
  type!: string;

  @Column({ type: 'varchar', length: 16 })
  source!: string;

  // [{ field, op, value }], checked by ruleProblems() before it is saved.
  @Column({ type: 'jsonb' })
  conditions!: unknown;

  @Column({ type: 'varchar', length: 16, name: 'group_by' })
  groupBy!: string;

  // Both null for match rules.
  @Column({ type: 'smallint', name: 'threshold_count', nullable: true })
  thresholdCount!: number | null;

  @Column({ type: 'smallint', name: 'window_minutes', nullable: true })
  windowMinutes!: number | null;

  @Column({ type: 'varchar', length: 8 })
  severity!: string;

  @Column({ type: 'text', name: 'mitre_ids', array: true })
  mitreIds!: string[];

  @Column({ type: 'boolean', default: false })
  enabled!: boolean;

  @Column({ type: 'boolean', default: false })
  builtin!: boolean;

  @Column({ type: 'timestamptz', name: 'archived_at', nullable: true })
  archivedAt!: Date | null;

  // Moves on people's edits only, never when the engine saves its progress.
  @Column({ type: 'integer', default: 0 })
  version!: number;

  // The engine's place: an event id, or an audit row's time and id.
  @Column({ type: 'bigint', name: 'last_event_id', nullable: true })
  lastEventId!: string | null;

  @Column({ type: 'timestamptz', name: 'last_audit_at', nullable: true })
  lastAuditAt!: Date | null;

  @Column({ type: 'uuid', name: 'last_audit_id', nullable: true })
  lastAuditId!: string | null;

  @Column({ type: 'timestamptz', name: 'last_fired_at', nullable: true })
  lastFiredAt!: Date | null;

  // Why the last run failed; null while the rule works.
  @Column({ type: 'varchar', length: 500, name: 'last_error', nullable: true })
  lastError!: string | null;

  @Column({ type: 'uuid', name: 'created_by', nullable: true })
  createdBy!: string | null;

  @ManyToOne(() => UserModel, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'created_by',
    foreignKeyConstraintName: 'FK_detection_rules_created_by',
  })
  creator?: UserModel;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy!: string | null;

  @ManyToOne(() => UserModel, { onDelete: 'SET NULL' })
  @JoinColumn({
    name: 'updated_by',
    foreignKeyConstraintName: 'FK_detection_rules_updated_by',
  })
  updater?: UserModel;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
