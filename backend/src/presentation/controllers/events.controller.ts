import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { ErrorMessage } from '../../domain/enums/ErrorMessage.ts';
import { AppError } from '../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../domain/enums/AppErrorCode.ts';
import { actorFrom } from '../http/actor.ts';
import { eventIdSchema, listEventsQuerySchema } from '../validators/events.schema.ts';
import {
  toEventDetailDto,
  toEventPageDto,
} from '../../application/dtos/events/response/events-response.dto.ts';
import type {
  IGetEventUseCase,
  IListEventsUseCase,
} from '../../application/interfaces/use-cases/events.interface.ts';

@injectable()
export class EventsController {
  constructor(
    @inject(TYPES.ListEventsUseCase) private readonly _list: IListEventsUseCase,
    @inject(TYPES.GetEventUseCase) private readonly _get: IGetEventUseCase,
  ) {}

  list = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { limit, cursor, ...query } = listEventsQuerySchema.parse(req.query);
    const page = await this._list.execute({ actor: actorFrom(req), query, limit, cursor });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(HttpStatusCode.OK, toEventPageDto(page), SuccessMessage.EVENTS_FETCHED),
      );
  });

  get = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const id = eventIdSchema.safeParse(req.params.id);
    if (!id.success) throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.INVALID_ID);
    const event = await this._get.execute({ actor: actorFrom(req), id: id.data });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(HttpStatusCode.OK, toEventDetailDto(event), SuccessMessage.EVENT_FETCHED),
      );
  });
}
