import type {
  ICurrentScaScore,
  IScaScore,
  IScaScoreHistory,
} from '../../../domain/types/agent-sca.types.ts';

export interface IScaScoreRepository {
  // Saves an agent's policies together, all with this checkedAt, so the rows with its newest
  // checkedAt are its current policies. A scan already saved is refreshed; a new one adds a row.
  // Each policy may appear only once.
  save(agentId: string, scores: readonly IScaScore[], checkedAt: Date): Promise<void>;
  // Every agent's current policies. An agent last checked before `since` is left out: it was
  // removed, or has no policies any more, and only looks current. `weekAgo` is for scoreWeekAgo.
  findCurrent(since: Date, weekAgo: Date): Promise<ICurrentScaScore[]>;
  // One policy's scores: the last scan of each UTC day since `from`, and the last one before it.
  // Scans without a score are left out.
  findHistory(agentId: string, policyId: string, from: Date): Promise<IScaScoreHistory>;
  // Deletes at most `limit` scans last seen before `cutoff`, and says how many.
  deleteCheckedBefore(cutoff: Date, limit: number): Promise<number>;
}
