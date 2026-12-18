import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentSca, IScaCheckQuery } from '../../interfaces/services/agent-sca.interface.ts';
import type {
  IListAgentScaChecksUseCase,
  IListAgentScaPoliciesUseCase,
} from '../../interfaces/use-cases/agent-sca.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IInventoryList } from '../../types/use-case/agent-inventory.types.ts';
import type { IScaCheck, IScaPolicy } from '../../../domain/types/agent-sca.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { assertPermission } from '../shared/access.ts';

// The agent's Configuration assessment tab: Wazuh's SCA results, read live (cached briefly).
// Viewing isn't audited, like the other inventory tabs.
@injectable()
export class ListAgentScaPoliciesUseCase implements IListAgentScaPoliciesUseCase {
  constructor(@inject(TYPES.AgentSca) private readonly _sca: IAgentSca) {}

  async execute(input: { actor: IActor; wazuhId: string }): Promise<IScaPolicy[]> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    return this._sca.listPolicies(input.wazuhId);
  }
}

@injectable()
export class ListAgentScaChecksUseCase implements IListAgentScaChecksUseCase {
  constructor(@inject(TYPES.AgentSca) private readonly _sca: IAgentSca) {}

  async execute(input: {
    actor: IActor;
    wazuhId: string;
    policyId: string;
    query: IScaCheckQuery;
  }): Promise<IInventoryList<IScaCheck>> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    const page = await this._sca.listChecks(input.wazuhId, input.policyId, input.query);
    return { ...page, limit: input.query.limit, offset: input.query.offset };
  }
}
