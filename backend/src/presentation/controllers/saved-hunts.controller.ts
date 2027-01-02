import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { toSavedHuntDto } from '../../application/dtos/hunts/response/saved-hunt-response.dto.ts';
import type {
  IDeleteSavedHuntUseCase,
  IListSavedHuntsUseCase,
  ISaveHuntUseCase,
  IUnshareSavedHuntUseCase,
  IUpdateSavedHuntUseCase,
} from '../../application/interfaces/use-cases/saved-hunts.interface.ts';
import { actorFrom, idParamFrom } from '../http/actor.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { savedHuntSchema } from '../validators/hunts.schema.ts';

const send = (res: Response, status: HttpStatusCode, data: unknown, message: SuccessMessage) => {
  res.status(status).json(new ApiResponse(status, data, message));
};

@injectable()
export class SavedHuntsController {
  constructor(
    @inject(TYPES.ListSavedHuntsUseCase) private readonly _list: IListSavedHuntsUseCase,
    @inject(TYPES.SaveHuntUseCase) private readonly _save: ISaveHuntUseCase,
    @inject(TYPES.UpdateSavedHuntUseCase) private readonly _update: IUpdateSavedHuntUseCase,
    @inject(TYPES.UnshareSavedHuntUseCase) private readonly _unshare: IUnshareSavedHuntUseCase,
    @inject(TYPES.DeleteSavedHuntUseCase) private readonly _delete: IDeleteSavedHuntUseCase,
  ) {}

  list = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const hunts = await this._list.execute({ actor: actorFrom(req) });
    send(res, HttpStatusCode.OK, hunts.map(toSavedHuntDto), SuccessMessage.SAVED_HUNTS_FETCHED);
  });

  save = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const contents = savedHuntSchema.parse(req.body);
    const hunt = await this._save.execute({ actor: actorFrom(req), contents });
    send(res, HttpStatusCode.CREATED, toSavedHuntDto(hunt), SuccessMessage.HUNT_SAVED);
  });

  update = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const contents = savedHuntSchema.parse(req.body);
    const input = { actor: actorFrom(req), id: idParamFrom(req, 'id'), contents };
    const hunt = await this._update.execute(input);
    send(res, HttpStatusCode.OK, toSavedHuntDto(hunt), SuccessMessage.HUNT_SAVED);
  });

  unshare = catchAsync(async (req: Request, res: Response): Promise<void> => {
    await this._unshare.execute({ actor: actorFrom(req), id: idParamFrom(req, 'id') });
    send(res, HttpStatusCode.OK, null, SuccessMessage.HUNT_UNSHARED);
  });

  delete = catchAsync(async (req: Request, res: Response): Promise<void> => {
    await this._delete.execute({ actor: actorFrom(req), id: idParamFrom(req, 'id') });
    send(res, HttpStatusCode.OK, null, SuccessMessage.HUNT_DELETED);
  });
}
