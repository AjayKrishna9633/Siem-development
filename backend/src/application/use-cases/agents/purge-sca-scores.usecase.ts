import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IScaScoreRepository } from '../../interfaces/repositories/sca-score.repository.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IPurgeScaScoresUseCase } from '../../interfaces/use-cases/agent-sca.interface.ts';
import type {
  IScaScorePurgeResult,
  IScaScoreRetentionConfig,
} from '../../types/use-case/agent-sca.types.ts';

const DAY_MS = 86_400_000;
export const SCA_SCORE_PURGE = {
  BATCH_SIZE: 5000,
  // A safety stop: one run never loops longer than this.
  MAX_BATCHES: 1000,
} as const;

// Removes scans that SIEMple last saw longer ago than the retention period. Not by scan date: Wazuh
// keeps the last result of a machine that is off, however old, and the score sync would save it
// again. Deleting in batches keeps each lock short.
@injectable()
export class PurgeScaScoresUseCase implements IPurgeScaScoresUseCase {
  constructor(
    @inject(TYPES.ScaScoreRepository) private readonly _scores: IScaScoreRepository,
    @inject(TYPES.ScaScoreRetentionConfig) private readonly _config: IScaScoreRetentionConfig,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(): Promise<IScaScorePurgeResult> {
    const cutoff = new Date(this._clock.now().getTime() - this._config.retentionDays * DAY_MS);
    let deleted = 0;
    for (let i = 0; i < SCA_SCORE_PURGE.MAX_BATCHES; i++) {
      const removed = await this._scores.deleteCheckedBefore(cutoff, SCA_SCORE_PURGE.BATCH_SIZE);
      deleted += removed;
      if (removed < SCA_SCORE_PURGE.BATCH_SIZE) break;
    }
    return { deleted };
  }
}
