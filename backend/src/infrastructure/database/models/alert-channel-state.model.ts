import { Entity, PrimaryColumn, Column, Check } from 'typeorm';

// A channel that has been reported as not delivering. A row exists only while that's so.
@Entity({ name: 'alert_channel_state' })
@Check('CHK_alert_channel_state_channel', `"channel" IN ('email', 'telegram')`)
export class AlertChannelStateModel {
  @PrimaryColumn({ type: 'varchar', length: 16 })
  channel!: string;

  @Column({ type: 'timestamptz', name: 'failing_since', default: () => 'now()' })
  failingSince!: Date;

  // When the other channel carried the notice; null while it still has to be sent.
  @Column({ type: 'timestamptz', name: 'notice_sent_at', nullable: true })
  noticeSentAt!: Date | null;
}
