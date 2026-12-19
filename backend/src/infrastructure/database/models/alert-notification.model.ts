import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Check,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { AlertModel } from './alert.model.ts';

// The outbox: written with the alert, delivered by the notification job.
@Entity({ name: 'alert_notifications' })
@Check('CHK_alert_notifications_channel', `"channel" IN ('email', 'telegram')`)
@Check(
  'CHK_alert_notifications_event',
  `"event" IN ('created', 'escalated', 'assigned', 'reopened', 'closed')`,
)
@Check('CHK_alert_notifications_status', `"status" IN ('pending', 'sent', 'failed')`)
@Index('IDX_alert_notifications_due', ['nextAttemptAt'], { where: `"status" = 'pending'` })
@Index('IDX_alert_notifications_created', ['createdAt'])
@Index('IDX_alert_notifications_failed', ['createdAt'], { where: `"status" = 'failed'` })
export class AlertNotificationModel {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'alert_id' })
  alertId!: string;

  @ManyToOne(() => AlertModel)
  @JoinColumn({ name: 'alert_id' })
  alert?: AlertModel;

  @Column({ type: 'varchar', length: 16 })
  channel!: string;

  // What this announces: the alert being created, or what happened to it since.
  @Column({ type: 'varchar', length: 16, default: 'created' })
  event!: string;

  // Who did it and what changed, copied when queued so a later rename doesn't rewrite it.
  @Column({ type: 'jsonb', nullable: true })
  context!: Record<string, string | null> | null;

  @Column({ type: 'varchar', length: 16, default: 'pending' })
  status!: string;

  @Column({ type: 'smallint', default: 0 })
  attempts!: number;

  @Column({ type: 'timestamptz', name: 'next_attempt_at', default: () => 'now()' })
  nextAttemptAt!: Date;

  // Scrubbed before it's stored; never holds the bot token.
  @Column({ type: 'varchar', length: 500, name: 'last_error', nullable: true })
  lastError!: string | null;

  @Column({ type: 'timestamptz', name: 'created_at', default: () => 'now()' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt!: Date | null;

  // When delivery gave up; null for rows that failed before this was recorded.
  @Column({ type: 'timestamptz', name: 'failed_at', nullable: true })
  failedAt!: Date | null;
}
