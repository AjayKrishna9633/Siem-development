import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IScaCheckQuery } from '../services/agent-sca.interface.ts';
import type { IScaCheck, IScaPolicy } from '../../../domain/types/agent-sca.types.ts';
import type { IScaScoreSyncResult } from '../../types/use-case/agent-sca.types.ts';
import type { IInventoryList } from '../../types/use-case/agent-inventory.types.ts';

export interface IListAgentScaPoliciesUseCase {
  execute(input: { actor: IActor; wazuhId: string }): Promise<IScaPolicy[]>;
}

export interface ISyncScaScoresUseCase {
  execute(): Promise<IScaScoreSyncResult>;
}

export interface IListAgentScaChecksUseCase {
  execute(input: {
    actor: IActor;
    wazuhId: string;
    policyId: string;
    query: IScaCheckQuery;
  }): Promise<IInventoryList<IScaCheck>>;
}
