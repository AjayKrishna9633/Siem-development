import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Check,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { UserModel } from './user.model.ts';
import { AlertModel } from './alert.model.ts';

// Append-only: a trigger rejects UPDATE, DELETE and TRUNCATE.
@Entity({ name: 'alert_notes' })
@Check('CHK_alert_notes_body', 'char_length("body") BETWEEN 1 AND 4000')
@Index('IDX_alert_notes_alert', ['alertId', 'createdAt'])
export class AlertNoteModel {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'alert_id' })
  alertId!: string;

  @ManyToOne(() => AlertModel)
  @JoinColumn({ name: 'alert_id' })
  alert?: AlertModel;

  @Column({ type: 'uuid', name: 'author_id', nullable: true })
  authorId!: string | null;

  @ManyToOne(() => UserModel, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'author_id' })
  author?: UserModel;

  // Copied at write time, like the audit actor.
  @Column({ type: 'varchar', length: 255, name: 'author_name' })
  authorName!: string;

  @Column({ type: 'text' })
  body!: string;

  @Column({ type: 'timestamptz', name: 'created_at', default: () => 'clock_timestamp()' })
  createdAt!: Date;
}
