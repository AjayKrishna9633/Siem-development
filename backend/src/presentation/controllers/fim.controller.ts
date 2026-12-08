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
import { listFimChangesQuerySchema } from '../validators/fim.schema.ts';
import { eventIdSchema } from '../validators/events.schema.ts';
import {
  toFimChangeDetailDto,
  toFimChangePageDto,
} from '../../application/dtos/fim/fim-response.dto.ts';
import type {
  IGetFimChangeUseCase,
  IListFimChangesUseCase,
} from '../../application/interfaces/use-cases/fim.interface.ts';

@injectable()
export class FimController {
  constructor(
    @inject(TYPES.ListFimChangesUseCase) private readonly _list: IListFimChangesUseCase,
    @inject(TYPES.GetFimChangeUseCase) private readonly _get: IGetFimChangeUseCase,
  ) {}

  listChanges = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { limit, cursor, ...query } = listFimChangesQuerySchema.parse(req.query);
    const page = await this._list.execute({ actor: actorFrom(req), query, limit, cursor });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(
          HttpStatusCode.OK,
          toFimChangePageDto(page),
          SuccessMessage.FIM_CHANGES_FETCHED,
        ),
      );
  });

  getChange = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const id = eventIdSchema.safeParse(req.params.id);
    if (!id.success) throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.INVALID_ID);
    const change = await this._get.execute({ actor: actorFrom(req), id: id.data });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(
          HttpStatusCode.OK,
          toFimChangeDetailDto(change),
          SuccessMessage.FIM_CHANGE_FETCHED,
        ),
      );
  });
}
