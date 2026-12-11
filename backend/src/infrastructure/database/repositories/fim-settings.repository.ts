import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type { IFimSettingsRepository } from '../../../application/interfaces/repositories/fim-settings.repository.interface.ts';
import type { FimExtras, IFimSettings } from '../../../domain/types/fim-settings.types.ts';
import { FIM_SETTINGS_ROW_ID, FimSettingsModel } from '../models/fim-settings.model.ts';
import { toFimSettings } from '../mappers/fim-settings.mapper.ts';

interface IFimSettingsRow {
  extras: unknown;
  version: number;
  updated_by: string | null;
  updated_at: Date;
}

@injectable()
export class TypeOrmFimSettingsRepository implements IFimSettingsRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async get(): Promise<IFimSettings> {
    const row = await this._db
      .getRepository(FimSettingsModel)
      .findOneBy({ id: FIM_SETTINGS_ROW_ID });
    if (!row) throw new Error('The fim_settings row is missing. Run the database migrations.');
    return toFimSettings(row);
  }

  // One conditional UPDATE, so two saves of the same version can't both succeed.
  async save(
    extras: FimExtras,
    expectedVersion: number,
    updatedBy: string | null,
  ): Promise<IFimSettings | null> {
    // TypeORM answers an UPDATE with [rows, rowCount].
    const [rows] = await this._db.query<[IFimSettingsRow[], number]>(
      `UPDATE "fim_settings"
          SET "extras" = $1::jsonb, "version" = "version" + 1, "updated_by" = $2, "updated_at" = now()
        WHERE "id" = $3 AND "version" = $4
    RETURNING "extras", "version", "updated_by", "updated_at"`,
      [JSON.stringify(extras), updatedBy, FIM_SETTINGS_ROW_ID, expectedVersion],
    );
    const row = rows[0];
    if (!row) return null;
    return toFimSettings({
      extras: row.extras,
      version: row.version,
      updatedBy: row.updated_by,
      updatedAt: row.updated_at,
    });
  }
}
