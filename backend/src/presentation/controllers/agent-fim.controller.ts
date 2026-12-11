import { injectable, inject } from 'inversify';
import type { Request, Response } from 'express';
import TYPES from '../../domain/constants/types.ts';
import { catchAsync } from '../middlewares/catch-async.ts';
import { ApiResponse } from '../http/helpers/implementation/apiResponse.ts';
import { HttpStatusCode } from '../../domain/enums/HttpStatusCode.ts';
import { SuccessMessage } from '../../domain/enums/SuccessMessage.ts';
import { actorFrom } from '../http/actor.ts';
import { agentParamsSchema } from '../validators/agents.schema.ts';
import { agentFimFilesQuerySchema } from '../validators/fim.schema.ts';
import type {
  IGetAgentFimCapabilitiesUseCase,
  IGetAgentFimScanUseCase,
  IListAgentFimFilesUseCase,
  IStartAgentFimScanUseCase,
} from '../../application/interfaces/use-cases/agent-fim.interface.ts';

// /api/agents/:id/fim: the agent's Files tab and Scan now.
@injectable()
export class AgentFimController {
  constructor(
    @inject(TYPES.ListAgentFimFilesUseCase) private readonly _files: IListAgentFimFilesUseCase,
    @inject(TYPES.GetAgentFimScanUseCase) private readonly _scan: IGetAgentFimScanUseCase,
    @inject(TYPES.StartAgentFimScanUseCase) private readonly _start: IStartAgentFimScanUseCase,
    @inject(TYPES.GetAgentFimCapabilitiesUseCase)
    private readonly _capabilities: IGetAgentFimCapabilitiesUseCase,
  ) {}

  files = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { id } = agentParamsSchema.parse(req.params);
    const { limit, offset, search, file } = agentFimFilesQuerySchema.parse(req.query);
    const page = await this._files.execute({
      actor: actorFrom(req),
      wazuhId: id,
      query: { limit, offset, ...(search !== undefined && { search }), ...(file && { file }) },
    });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, page, SuccessMessage.AGENT_FIM_FILES_FETCHED));
  });

  lastScan = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { id } = agentParamsSchema.parse(req.params);
    const scan = await this._scan.execute({ actor: actorFrom(req), wazuhId: id });
    res
      .status(HttpStatusCode.OK)
      .json(new ApiResponse(HttpStatusCode.OK, scan, SuccessMessage.AGENT_FIM_SCAN_FETCHED));
  });

  capabilities = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { id } = agentParamsSchema.parse(req.params);
    const result = await this._capabilities.execute({ actor: actorFrom(req), wazuhId: id });
    res
      .status(HttpStatusCode.OK)
      .json(
        new ApiResponse(HttpStatusCode.OK, result, SuccessMessage.AGENT_FIM_CAPABILITIES_FETCHED),
      );
  });

  // 202: the scan runs on the agent; the page polls the last scan to see it finish.
  startScan = catchAsync(async (req: Request, res: Response): Promise<void> => {
    const { id } = agentParamsSchema.parse(req.params);
    await this._start.execute({ actor: actorFrom(req), wazuhId: id });
    res
      .status(HttpStatusCode.ACCEPTED)
      .json(new ApiResponse(HttpStatusCode.ACCEPTED, null, SuccessMessage.AGENT_FIM_SCAN_STARTED));
  });
}
