import type {
  IFimSettingsActorInput,
  IUpdateFimSettingsInput,
} from '../../dtos/fim-settings/request/fim-settings-request.dto.ts';
import type {
  IFimSettingsSaveResult,
  IFimSettingsView,
} from '../../types/use-case/fim-settings.types.ts';

export interface IGetFimSettingsUseCase {
  execute(input: IFimSettingsActorInput): Promise<IFimSettingsView>;
}

export interface IUpdateFimSettingsUseCase {
  execute(input: IUpdateFimSettingsInput): Promise<IFimSettingsSaveResult>;
}
