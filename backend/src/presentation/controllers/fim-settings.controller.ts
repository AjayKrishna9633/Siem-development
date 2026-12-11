import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { actorFrom } from '../http/actor.ts';
import { updateFimSettingsSchema } from '../validators/fim-settings.schema.ts';
import {
  toFimSettingsDto,
  toFimSettingsSaveDto,
} from '../../application/dtos/fim-settings/response/fim-settings-response.dto.ts';
import type {
  IGetFimSettingsUseCase,
  IUpdateFimSettingsUseCase,
} from '../../application/interfaces/use-cases/fim-settings.interface.ts';

@injectable()
export class FimSettingsController {
  constructor(
    @inject(TYPES.GetFimSettingsUseCase) private readonly _get: IGetFimSettingsUseCase,
    @inject(TYPES.UpdateFimSettingsUseCase) private readonly _update: IUpdateFimSettingsUseCase,
  ) {}

  get = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const view = await this._get.execute({ actor: actorFrom(req) });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(
          HttpStatusCode.OK,
          toFimSettingsDto(view),
          SuccessMessage.FIM_SETTINGS_FETCHED,
        ),
      );
  });

  update = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { expectedVersion, extras } = updateFimSettingsSchema.parse(req.body);
    const result = await this._update.execute({ actor: actorFrom(req), extras, expectedVersion });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(
          HttpStatusCode.OK,
          toFimSettingsSaveDto(result),
          SuccessMessage.FIM_SETTINGS_SAVED,
        ),
      );
  });
}
