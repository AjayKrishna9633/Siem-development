import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import { SCA_POLICY_ID } from '../../../domain/constants/sca-frameworks.ts';
import { AgentStatus } from '../../../domain/enums/AgentStatus.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import type { IScaPolicy, IScaScore } from '../../../domain/types/agent-sca.types.ts';
import type { IScaScoreRepository } from '../../interfaces/repositories/sca-score.repository.interface.ts';
import {
  AGENT_LIST_LIMIT,
  type IAgentManager,
} from '../../interfaces/services/agent-manager.interface.ts';
import type { IAgentSca } from '../../interfaces/services/agent-sca.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { ILogger } from '../../interfaces/services/logger.interface.ts';
import type { ISyncScaScoresUseCase } from '../../interfaces/use-cases/agent-sca.interface.ts';
import type { IScaScoreSyncResult, IScaSyncPacing } from '../../types/use-case/agent-sca.types.ts';

// Wazuh's API takes 300 requests a minute from everyone together and refuses the rest. This keeps
// a run at 120 or fewer, so the pages that read from Wazuh keep working meanwhile.
export const SCA_SYNC_PAUSE_MS = 500;
// By then it's Wazuh that is down, not one agent's data.
export const SCA_SYNC_MAX_FAILURES_IN_A_ROW = 3;

const toScore = (policy: IScaPolicy): IScaScore | null => {
  const lastScanAt = new Date(policy.lastScanAt ?? NaN);
  if (Number.isNaN(lastScanAt.getTime()) || !SCA_POLICY_ID.test(policy.policyId)) return null;
  const { policyId, passed, failed, notApplicable, total } = policy;
  const score = passed + failed === 0 ? null : policy.score;
  return {
    policyId,
    policyName: policy.name,
    passed,
    failed,
    notApplicable,
    total,
    score,
    lastScanAt,
  };
};

const hasCode = (err: unknown, code: AppErrorCode): boolean =>
  err instanceof AppError && err.code === code;

// Copies every agent's current SCA results from Wazuh into sca_scores, one agent at a time.
@injectable()
export class SyncScaScoresUseCase implements ISyncScaScoresUseCase {
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.AgentManager) private readonly _manager: IAgentManager,
    @inject(TYPES.AgentSca) private readonly _sca: IAgentSca,
    @inject(TYPES.ScaScoreRepository) private readonly _scores: IScaScoreRepository,
    @inject(TYPES.Clock) private readonly _clock: IClock,
    @inject(TYPES.ScaSyncPacing) private readonly _pacing: IScaSyncPacing,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'sca-score-sync' });
  }

  async execute(): Promise<IScaScoreSyncResult> {
    const result = { agents: 0, saved: 0, skipped: 0, failed: 0, stoppedEarly: false };
    let failuresInARow = 0;

    for (const wazuhId of await this.agentsToCheck()) {
      if (result.agents > 0) await this._pacing.pause(SCA_SYNC_PAUSE_MS);
      result.agents++;

      let policies: IScaPolicy[];
      try {
        policies = await this._sca.listPolicies(wazuhId);
      } catch (err) {
        if (hasCode(err, AppErrorCode.AGENT_NOT_FOUND)) {
          // Removed since the list was read. Wazuh did answer, so it isn't down.
          result.skipped++;
          failuresInARow = 0;
          continue;
        }
        if (!hasCode(err, AppErrorCode.AGENT_MANAGER_UNAVAILABLE)) throw err;
        result.failed++;
        failuresInARow++;
        if (failuresInARow < SCA_SYNC_MAX_FAILURES_IN_A_ROW) continue;
        result.stoppedEarly = true;
        break;
      }
      failuresInARow = 0;

      const scores = policies.map(toScore).filter((s) => s !== null);
      result.skipped += policies.length - scores.length;
      // One row per policy: Postgres refuses a statement that updates the same row twice.
      const unique = [...new Map(scores.map((s) => [s.policyId, s])).values()];
      if (unique.length === 0) continue;
      await this._scores.save(wazuhId, unique, this._clock.now());
      result.saved += unique.length;
    }
    return result;
  }

  // Starts at a different agent each run. Wazuh's order never changes, so otherwise three failing
  // agents next to each other would stop every run at the same place, before the agents behind them.
  private async agentsToCheck(): Promise<string[]> {
    const agents = await this._manager.listAgents();
    if (agents.length >= AGENT_LIST_LIMIT) {
      this._logger.warn('Agent list is full; SCA scores of agents beyond it are not saved', {
        limit: AGENT_LIST_LIMIT,
      });
    }
    // An agent that never connected has no SCA results.
    const ids = agents
      .filter((a) => a.status !== AgentStatus.NEVER_CONNECTED)
      .map((a) => a.wazuhId);
    if (ids.length === 0) return ids;
    const start = this._pacing.pickStart(ids.length);
    return [...ids.slice(start), ...ids.slice(0, start)];
  }
}
