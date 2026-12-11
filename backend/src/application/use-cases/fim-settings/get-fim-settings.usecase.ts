import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IFimSettingsRepository } from '../../interfaces/repositories/fim-settings.repository.interface.ts';
import type { IGetFimSettingsUseCase } from '../../interfaces/use-cases/fim-settings.interface.ts';
import type { IFimSettingsActorInput } from '../../dtos/fim-settings/request/fim-settings-request.dto.ts';
import type { IFimSettingsView } from '../../types/use-case/fim-settings.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { assertPermission } from '../shared/access.ts';
import { toFimSettingsView } from './fim-settings-view.ts';

// agents.manage: these paths change what every agent watches, like Scan now and enrollment.
@injectable()
export class GetFimSettingsUseCase implements IGetFimSettingsUseCase {
  constructor(
    @inject(TYPES.FimSettingsRepository) private readonly _settings: IFimSettingsRepository,
  ) {}

  async execute(input: IFimSettingsActorInput): Promise<IFimSettingsView> {
    assertPermission(input.actor, Permission.AGENTS_MANAGE);
    return toFimSettingsView(await this._settings.get());
  }
}
