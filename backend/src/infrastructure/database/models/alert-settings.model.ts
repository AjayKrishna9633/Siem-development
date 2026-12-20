import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Check,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { UserModel } from './user.model.ts';

export const ALERT_SETTINGS_ROW_ID = 1;

@Entity({ name: 'alert_settings' })
@Check('CHK_alert_settings_single_row', '"id" = 1')
@Check('CHK_alert_settings_min_level', '"min_level" BETWEEN 3 AND 16')
@Check('CHK_alert_settings_window', '"group_window_minutes" BETWEEN 1 AND 1440')
@Check('CHK_alert_settings_cooldown', '"notify_cooldown_minutes" BETWEEN 0 AND 1440')
@Check('CHK_alert_settings_version', '"version" >= 0')
@Check(
  'CHK_alert_settings_notify_severity',
  `"notify_min_severity" IN ('low', 'medium', 'high', 'critical')`,
)
@Check(
  'CHK_alert_settings_notify_events',
  `"notify_events" <@ ARRAY['escalated', 'assigned', 'reopened', 'closed']::text[]`,
)
@Check('CHK_alert_settings_digest_threshold', '"digest_threshold" BETWEEN 2 AND 50')
export class AlertSettingsModel {
  @PrimaryColumn({ type: 'smallint', default: ALERT_SETTINGS_ROW_ID })
  id!: number;

  @Column({ type: 'smallint', name: 'min_level', default: 10 })
  minLevel!: number;

  @Column({ type: 'integer', name: 'group_window_minutes', default: 15 })
  groupWindowMinutes!: number;

  @Column({ type: 'integer', name: 'notify_cooldown_minutes', default: 30 })
  notifyCooldownMinutes!: number;

  @Column({ type: 'varchar', length: 8, name: 'notify_min_severity', default: 'high' })
  notifyMinSeverity!: string;

  @Column({
    type: 'text',
    name: 'notify_events',
    array: true,
    default: () => "'{escalated,reopened}'",
  })
  notifyEvents!: string[];

  // Tell the recipients, through the other channel, when a channel stops delivering.
  @Column({ type: 'boolean', name: 'notify_channel_failures', default: true })
  notifyChannelFailures!: boolean;

  // Fold a burst of new-alert messages into one digest.
  @Column({ type: 'boolean', name: 'notify_digest', default: true })
  notifyDigest!: boolean;

  @Column({ type: 'smallint', name: 'digest_threshold', default: 5 })
  digestThreshold!: number;

  @Column({ type: 'boolean', name: 'email_enabled', default: false })
  emailEnabled!: boolean;

  @Column({ type: 'text', name: 'email_recipients', array: true, default: () => "'{}'" })
  emailRecipients!: string[];

  @Column({ type: 'boolean', name: 'telegram_enabled', default: false })
  telegramEnabled!: boolean;

  @Column({ type: 'varchar', length: 64, name: 'telegram_chat_id', nullable: true })
  telegramChatId!: string | null;

  // AES-256-GCM, base64. Never the plain token.
  @Column({ type: 'text', name: 'telegram_token_ciphertext', nullable: true })
  telegramTokenCiphertext!: string | null;

  @Column({ type: 'varchar', length: 32, name: 'telegram_token_iv', nullable: true })
  telegramTokenIv!: string | null;

  @Column({ type: 'varchar', length: 32, name: 'telegram_token_auth_tag', nullable: true })
  telegramTokenAuthTag!: string | null;

  @Column({ type: 'smallint', name: 'telegram_token_key_version', nullable: true })
  telegramTokenKeyVersion!: number | null;

  // Learned from Telegram when the token was saved; null if unchecked.
  @Column({ type: 'varchar', length: 64, name: 'telegram_bot_username', nullable: true })
  telegramBotUsername!: string | null;

  @Column({ type: 'integer', default: 0 })
  version!: number;

  @Column({ type: 'uuid', name: 'updated_by', nullable: true })
  updatedBy!: string | null;

  @ManyToOne(() => UserModel, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by' })
  updater?: UserModel;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
