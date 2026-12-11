import type {
  FimBaselineApply,
  IFimSettingsSaveResult,
  IFimSettingsView,
} from '../../../types/use-case/fim-settings.types.ts';
import { iso } from '../../dates.ts';

export interface IFimSettingsDto extends Omit<IFimSettingsView, 'updatedAt'> {
  updatedAt: string | null;
}

export interface IFimSettingsSaveDto {
  settings: IFimSettingsDto;
  baseline: FimBaselineApply | null;
}

export const toFimSettingsDto = (view: IFimSettingsView): IFimSettingsDto => ({
  defaults: view.defaults,
  extras: view.extras,
  version: view.version,
  updatedAt: view.updatedAt ? iso(view.updatedAt) : null,
  limits: view.limits,
});

export const toFimSettingsSaveDto = (result: IFimSettingsSaveResult): IFimSettingsSaveDto => ({
  settings: toFimSettingsDto(result.settings),
  baseline: result.baseline,
});
