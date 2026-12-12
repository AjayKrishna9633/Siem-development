import type { IAlertSettings } from '../../../domain/types/alert.types.ts';

export interface IAlertSettingsRepository {
  get(): Promise<IAlertSettings>;
}
