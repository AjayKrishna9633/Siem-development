import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { toEventPageDto } from '../../application/dtos/events/response/events-response.dto.ts';
import type { ISearchHuntUseCase } from '../../application/interfaces/use-cases/hunts.interface.ts';
import { actorFrom } from '../http/actor.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { searchHuntSchema } from '../validators/hunts.schema.ts';

@injectable()
export class HuntsController {
  constructor(@inject(TYPES.SearchHuntUseCase) private readonly _search: ISearchHuntUseCase) {}

  search = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { limit, cursor, ...query } = searchHuntSchema.parse(req.body);
    const page = await this._search.execute({ actor: actorFrom(req), query, limit, cursor });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, toEventPageDto(page), SuccessMessage.HUNT_SEARCHED));
  });
}
