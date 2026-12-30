import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { actorFrom } from '../http/actor.ts';
import { agentParamsSchema } from '../validators/agents.schema.ts';
import {
  scaChecksParamsSchema,
  scaChecksQuerySchema,
  scaHistoryQuerySchema,
} from '../validators/sca.schema.ts';
import type {
  IGetScaScoreHistoryUseCase,
  IListAgentScaChecksUseCase,
  IListAgentScaPoliciesUseCase,
} from '../../application/interfaces/use-cases/agent-sca.interface.ts';

// /api/agents/:id/sca: the agent's Configuration assessment tab.
@injectable()
export class AgentScaController {
  constructor(
    @inject(TYPES.ListAgentScaPoliciesUseCase)
    private readonly _policies: IListAgentScaPoliciesUseCase,
    @inject(TYPES.ListAgentScaChecksUseCase) private readonly _checks: IListAgentScaChecksUseCase,
    @inject(TYPES.GetScaScoreHistoryUseCase)
    private readonly _history: IGetScaScoreHistoryUseCase,
  ) {}

  policies = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { id } = agentParamsSchema.parse(req.params);
    const policies = await this._policies.execute({ actor: actorFrom(req), wazuhId: id });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(HttpStatusCode.OK, policies, SuccessMessage.AGENT_SCA_POLICIES_FETCHED),
      );
  });

  checks = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { id, policyId } = scaChecksParamsSchema.parse(req.params);
    const { limit, offset, search, result, id: checkId } = scaChecksQuerySchema.parse(req.query);
    const page = await this._checks.execute({
      actor: actorFrom(req),
      wazuhId: id,
      policyId,
      query: {
        limit,
        offset,
        ...(search !== undefined && { search }),
        ...(result !== undefined && { result }),
        ...(checkId !== undefined && { id: checkId }),
      },
    });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, page, SuccessMessage.AGENT_SCA_CHECKS_FETCHED));
  });

  history = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { id, policyId } = scaChecksParamsSchema.parse(req.params);
    const { days } = scaHistoryQuerySchema.parse(req.query);
    const history = await this._history.execute({
      actor: actorFrom(req),
      wazuhId: id,
      policyId,
      days,
    });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, history, SuccessMessage.AGENT_SCA_HISTORY_FETCHED));
  });
}
