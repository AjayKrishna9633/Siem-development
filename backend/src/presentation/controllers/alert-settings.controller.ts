import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { actorFrom } from '../http/actor.ts';
import { updateAlertSettingsSchema } from '../validators/alert-settings.schema.ts';
import type {
  IGetAlertDeliveryStatusUseCase,
  IGetAlertSettingsUseCase,
  ITestAlertNotificationUseCase,
  IUpdateAlertSettingsUseCase,
} from '../../application/interfaces/use-cases/alert-settings.interface.ts';

@injectable()
export class AlertSettingsController {
  constructor(
    @inject(TYPES.GetAlertSettingsUseCase) private readonly _get: IGetAlertSettingsUseCase,
    @inject(TYPES.UpdateAlertSettingsUseCase) private readonly _update: IUpdateAlertSettingsUseCase,
    @inject(TYPES.TestAlertNotificationUseCase)
    private readonly _test: ITestAlertNotificationUseCase,
    @inject(TYPES.GetAlertDeliveryStatusUseCase)
    private readonly _delivery: IGetAlertDeliveryStatusUseCase,
  ) {}

  get = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const settings = await this._get.execute({ actor: actorFrom(req) });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, settings, SuccessMessage.ALERT_SETTINGS_FETCHED));
  });

  update = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { telegramToken, version, ...settings } = updateAlertSettingsSchema.parse(req.body);
    const saved = await this._update.execute({
      actor: actorFrom(req),
      settings,
      telegramToken,
      version,
    });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, saved, SuccessMessage.ALERT_SETTINGS_SAVED));
  });

  test = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const results = await this._test.execute({ actor: actorFrom(req) });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(
          HttpStatusCode.OK,
          { results },
          SuccessMessage.ALERT_NOTIFICATION_TEST_FINISHED,
        ),
      );
  });

  delivery = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const status = await this._delivery.execute({ actor: actorFrom(req) });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(HttpStatusCode.OK, status, SuccessMessage.ALERT_DELIVERY_STATUS_FETCHED),
      );
  });
}
