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

export const FIM_SETTINGS_ROW_ID = 1;

// One row: the paths administrators add to SIEMple's file integrity baseline.
@Entity({ name: 'fim_settings' })
@Check('CHK_fim_settings_single_row', '"id" = 1')
@Check('CHK_fim_settings_version', '"version" >= 0')
export class FimSettingsModel {
  @PrimaryColumn({ type: 'smallint', default: FIM_SETTINGS_ROW_ID })
  id!: number;

  // { linux: { watch: [], ignore: [] }, windows: { watch: [], ignore: [] } }, read through
  // fim-settings.mapper.ts, which accepts nothing else.
  @Column({ type: 'jsonb' })
  extras!: unknown;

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
