import { Entity, PrimaryGeneratedColumn, Column, Check, Index } from 'typeorm';

// One test notification and how it went.
@Entity({ name: 'alert_channel_checks' })
@Check('CHK_alert_channel_checks_channel', `"channel" IN ('email', 'telegram')`)
@Index('IDX_alert_channel_checks_channel_time', ['channel', 'checkedAt'])
export class AlertChannelCheckModel {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 16 })
  channel!: string;

  @Column({ type: 'boolean' })
  ok!: boolean;

  // Scrubbed before it's stored; never holds the bot token.
  @Column({ type: 'varchar', length: 500, nullable: true })
  error!: string | null;

  @Column({ type: 'timestamptz', name: 'checked_at', default: () => 'now()' })
  checkedAt!: Date;
}
