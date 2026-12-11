import type { FimExtras, IFimSettings } from '../../../domain/types/fim-settings.types.ts';

export interface IFimSettingsRepository {
  get(): Promise<IFimSettings>;
  // Saves only if the stored version is still expectedVersion, raising it by one. null when
  // someone else saved in between.
  save(
    extras: FimExtras,
    expectedVersion: number,
    updatedBy: string | null,
  ): Promise<IFimSettings | null>;
}
