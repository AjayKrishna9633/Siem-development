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
@Entity({ name: 'saved_hunts' })
@Check('CHK_saved_hunts_name', `btrim("name") <> ''`)
@Check(
  'CHK_saved_hunts_conditions',
  `CASE WHEN jsonb_typeof("conditions") = 'array' THEN jsonb_array_length("conditions") BETWEEN 1 AND 5 ELSE false END`,
)
@Check('CHK_saved_hunts_q', `"q" <> ''`)
@Check('CHK_saved_hunts_range', `"range" IN ('1h', '24h', '7d', '30d')`)
@Index('UQ_saved_hunts_owner_name', ['ownerId', 'name'], { unique: true })
export class SavedHuntModel {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'owner_id' })
  ownerId!: string;

  // No cascade: deleting a user must not delete hunts without an audit entry.
  @ManyToOne(() => UserModel)
  @JoinColumn({ name: 'owner_id', foreignKeyConstraintName: 'FK_saved_hunts_owner' })
  owner?: UserModel;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  // [{ field, op, value }], checked by savedHuntProblems() before it is saved.
  @Column({ type: 'jsonb' })
  conditions!: unknown;

  @Column({ type: 'varchar', length: 100, nullable: true })
  q!: string | null;

  @Column({ type: 'varchar', length: 8 })
  range!: string;

  @Column({ type: 'boolean', default: false })
  shared!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
