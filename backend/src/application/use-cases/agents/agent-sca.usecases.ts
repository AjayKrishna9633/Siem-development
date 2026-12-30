import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAgentSca, IScaCheckQuery } from '../../interfaces/services/agent-sca.interface.ts';
import type { IScaScoreRepository } from '../../interfaces/repositories/sca-score.repository.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type {
  IGetScaScoreHistoryUseCase,
  IListAgentScaChecksUseCase,
  IListAgentScaPoliciesUseCase,
} from '../../interfaces/use-cases/agent-sca.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IInventoryList } from '../../types/use-case/agent-inventory.types.ts';
import type {
  IScaCheck,
  IScaPolicy,
  IScaScoreHistory,
} from '../../../domain/types/agent-sca.types.ts';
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

const DAY_MS = 86_400_000;

// A policy's score over time, from the scans SIEMple saved. Wazuh isn't asked, so an agent or
// policy it doesn't know has no history rather than being an error.
@injectable()
export class GetScaScoreHistoryUseCase implements IGetScaScoreHistoryUseCase {
  constructor(
    @inject(TYPES.ScaScoreRepository) private readonly _scores: IScaScoreRepository,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(input: {
    actor: IActor;
    wazuhId: string;
    policyId: string;
    days: number;
  }): Promise<IScaScoreHistory> {
    assertPermission(input.actor, Permission.AGENTS_VIEW);
    const from = new Date(this._clock.now().getTime() - input.days * DAY_MS);
    return this._scores.findHistory(input.wazuhId, input.policyId, from);
  }
}
