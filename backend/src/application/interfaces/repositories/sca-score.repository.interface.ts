import type { ICurrentScaScore, IScaScore } from '../../../domain/types/agent-sca.types.ts';

export interface IScaScoreRepository {
  // Saves an agent's policies together, all with this checkedAt, so the rows with its newest
  // checkedAt are its current policies. A scan already saved is refreshed; a new one adds a row.
  // Each policy may appear only once.
  save(agentId: string, scores: readonly IScaScore[], checkedAt: Date): Promise<void>;
  // Every agent's current policies. An agent last checked before `since` is left out: it was
  // removed, or has no policies any more, and only looks current.
  findCurrent(since: Date): Promise<ICurrentScaScore[]>;
}
