import type { IScaScore } from '../../../domain/types/agent-sca.types.ts';

export interface IScaScoreRepository {
  // Saves an agent's policies together, all with this checkedAt, so the rows with its newest
  // checkedAt are its current policies. A scan already saved is refreshed; a new one adds a row.
  // Each policy may appear only once.
  save(agentId: string, scores: readonly IScaScore[], checkedAt: Date): Promise<void>;
}
