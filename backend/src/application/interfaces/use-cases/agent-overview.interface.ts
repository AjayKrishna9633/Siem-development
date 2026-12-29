import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IAgentOverview } from '../../types/use-case/agent-overview.types.ts';

export interface IGetAgentOverviewUseCase {
  execute(input: { actor: IActor }): Promise<IAgentOverview>;
}
