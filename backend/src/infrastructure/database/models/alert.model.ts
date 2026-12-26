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
import { DetectionRuleModel } from './detection-rule.model.ts';
import { UserModel } from './user.model.ts';

const OPEN = `"status" IN ('new', 'acknowledged', 'investigating')`;

// Read and written through raw SQL in alert.repository.ts; the model keeps migration:check honest.
@Entity({ name: 'alerts' })
@Check('CHK_alerts_source', `"source" IN ('wazuh', 'rule')`)
@Check('CHK_alerts_rule_ref', `"source" <> 'rule' OR "rule_ref" IS NOT NULL`)
@Check(
  'CHK_alerts_wazuh_fields',
  `"source" <> 'wazuh' OR ("rule_level" IS NOT NULL AND "last_event_id" IS NOT NULL AND "last_event_time" IS NOT NULL)`,
)
@Check(
  'CHK_alerts_siemple_fields',
  `"source" <> 'rule' OR ("group_key" IS NOT NULL AND "rule_name" IS NOT NULL)`,
)
@Check('CHK_alerts_last_event', '("last_event_id" IS NULL) = ("last_event_time" IS NULL)')
@Check('CHK_alerts_rule_level', '"rule_level" BETWEEN 0 AND 16')
@Check('CHK_alerts_severity', `"severity" IN ('low', 'medium', 'high', 'critical')`)
@Check(
  'CHK_alerts_status',
  `"status" IN ('new', 'acknowledged', 'investigating', 'resolved', 'false_positive')`,
)
@Check('CHK_alerts_count', '"count" >= 1')
@Check('CHK_alerts_seen', '"first_seen" <= "last_seen"')
@Index('IDX_alerts_open_last_seen', ['lastSeen', 'id'], { where: OPEN })
@Index('IDX_alerts_status_last_seen', ['status', 'lastSeen', 'id'])
@Index('IDX_alerts_severity_last_seen', ['severity', 'lastSeen'])
@Index('IDX_alerts_assignee_last_seen', ['assigneeId', 'lastSeen'], {
  where: '"assignee_id" IS NOT NULL',
})
@Index('IDX_alerts_agent_last_seen', ['agentId', 'lastSeen'])
@Index('IDX_alerts_open_group', ['source', 'ruleId', 'agentId', 'lastSeen'], { where: OPEN })
@Index('IDX_alerts_notified', ['source', 'ruleId', 'agentId', 'notifiedAt'], {
  where: '"notified_at" IS NOT NULL',
})
@Index('IDX_alerts_rule_group', ['ruleRef', 'groupKey', 'lastSeen'], {
  where: `"source" = 'rule'`,
})
@Index('IDX_alerts_rule_notified', ['ruleRef', 'groupKey', 'notifiedAt'], {
  where: `"source" = 'rule' AND "notified_at" IS NOT NULL`,
})
export class AlertModel {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 16, default: 'wazuh' })
  source!: string;

  @Column({ type: 'varchar', length: 64, name: 'rule_id' })
  ruleId!: string;

  // The SIEMple rule that raised it; null for Wazuh alerts.
  @Column({ type: 'uuid', name: 'rule_ref', nullable: true })
  ruleRef!: string | null;

  @ManyToOne(() => DetectionRuleModel)
  @JoinColumn({ name: 'rule_ref', foreignKeyConstraintName: 'FK_alerts_rule_ref' })
  detectionRule?: DetectionRuleModel;

  // The SIEMple rule's name when the alert was raised; null for Wazuh alerts.
  @Column({ type: 'varchar', length: 120, name: 'rule_name', nullable: true })
  ruleName!: string | null;

  // What a SIEMple rule grouped on, e.g. a source IP; null for Wazuh alerts.
  @Column({ type: 'varchar', length: 255, name: 'group_key', nullable: true })
  groupKey!: string | null;

  // Null only for SIEMple rules, as are the last event's id and time.
  @Column({ type: 'smallint', name: 'rule_level', nullable: true })
  ruleLevel!: number | null;

  @Column({ type: 'text', name: 'rule_description', nullable: true })
  ruleDescription!: string | null;

  @Column({ type: 'varchar', length: 8 })
  severity!: string;

  @Column({ type: 'varchar', length: 16, name: 'agent_id', nullable: true })
  agentId!: string | null;

  @Column({ type: 'varchar', length: 255, name: 'agent_name', nullable: true })
  agentName!: string | null;

  @Column({ type: 'text', name: 'mitre_ids', array: true, default: () => "'{}'" })
  mitreIds!: string[];

  @Column({ type: 'integer', default: 1 })
  count!: number;

  @Column({ type: 'timestamptz', name: 'first_seen' })
  firstSeen!: Date;

  @Column({ type: 'timestamptz', name: 'last_seen' })
  lastSeen!: Date;

  @Column({ type: 'bigint', name: 'last_event_id', nullable: true })
  lastEventId!: string | null;

  @Column({ type: 'timestamptz', name: 'last_event_time', nullable: true })
  lastEventTime!: Date | null;

  @Column({ type: 'varchar', length: 16, default: 'new' })
  status!: string;

  @Column({ type: 'uuid', name: 'assignee_id', nullable: true })
  assigneeId!: string | null;

  @ManyToOne(() => UserModel, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'assignee_id' })
  assignee?: UserModel;

  @Column({ type: 'boolean', default: false })
  escalated!: boolean;

  @Column({ type: 'timestamptz', name: 'notified_at', nullable: true })
  notifiedAt!: Date | null;

  // Moves on workflow changes only, never when repeats are grouped in.
  @Column({ type: 'integer', default: 0 })
  version!: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
