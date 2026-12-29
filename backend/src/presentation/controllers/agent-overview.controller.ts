import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { actorFrom } from '../http/actor.ts';
import type { IGetAgentOverviewUseCase } from '../../application/interfaces/use-cases/agent-overview.interface.ts';

// /api/agents/overview: every agent with its alerts, events and SCA score.
@injectable()
export class AgentOverviewController {
  constructor(
    @inject(TYPES.GetAgentOverviewUseCase) private readonly _overview: IGetAgentOverviewUseCase,
  ) {}

  get = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const overview = await this._overview.execute({ actor: actorFrom(req) });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, overview, SuccessMessage.AGENT_OVERVIEW_FETCHED));
  });
}
