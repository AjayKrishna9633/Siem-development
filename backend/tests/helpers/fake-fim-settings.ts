import type { IFimSettingsRepository } from '../../src/application/interfaces/repositories/fim-settings.repository.interface.ts';
import {
  emptyFimExtras,
  type FimExtras,
  type IFimSettings,
} from '../../src/domain/types/fim-settings.types.ts';

// In-memory fim_settings row, with the same version rule as the real repository.
export class FakeFimSettingsRepository implements IFimSettingsRepository {
  settings: IFimSettings = {
    extras: emptyFimExtras(),
    version: 0,
    updatedBy: null,
    updatedAt: null,
  };

  async get(): Promise<IFimSettings> {
    return structuredClone(this.settings);
  }

  async save(
    extras: FimExtras,
    expectedVersion: number,
    updatedBy: string | null,
  ): Promise<IFimSettings | null> {
    if (this.settings.version !== expectedVersion) return null;
    this.settings = {
      extras: structuredClone(extras),
      version: expectedVersion + 1,
      updatedBy,
      updatedAt: new Date(),
    };
    return this.get();
  }
}
