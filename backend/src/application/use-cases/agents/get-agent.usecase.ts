import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentManager } from '../../interfaces/services/agent-manager.interface.ts';
import type { IGetAgentUseCase } from '../../interfaces/use-cases/agents.interface.ts';
import type { IGetAgentInput } from '../../dtos/agent/request/agent-request.dto.ts';
import type { IAgent } from '../../../domain/types/agent.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { assertPermission } from '../shared/access.ts';

// The detail page's header: one agent, live from Wazuh. The manager's own 000 is never an agent.
@injectable()
export class GetAgentUseCase implements IGetAgentUseCase {
  constructor(@inject(TYPES.AgentManager) private readonly _manager: IAgentManager) {}

  async execute(input: IGetAgentInput): Promise<IAgent> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    const [agent] = await this._manager.getAgentsById([input.wazuhId]);
    if (!agent) throw new AppError(AppErrorCode.AGENT_NOT_FOUND, ErrorMessage.AGENT_NOT_FOUND);
    return agent;
  }
}
