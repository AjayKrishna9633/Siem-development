import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type { ISyncScaScoresUseCase } from '../../application/interfaces/use-cases/agent-sca.interface.ts';
import type { IScaScoreSyncResult } from '../../application/types/use-case/agent-sca.types.ts';

export const SCA_SCORE_SYNC_INTERVAL_MS = 15 * 60_000;
export const SCA_SCORE_SYNC_LOCK_KEY = 'lock:sca-score-sync';
// Just under the interval: one run every 15 minutes across all API replicas.
export const SCA_SCORE_SYNC_LOCK_TTL_SECONDS = 14 * 60;

// Runs inside the API process: once at start, then every 15 minutes.
@injectable()
export class ScaScoreSyncJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.SyncScaScoresUseCase) private readonly _sync: ISyncScaScoresUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'sca-score-sync' });
  }

  start(intervalMs = SCA_SCORE_SYNC_INTERVAL_MS): void {
    if (this._timer) return;
    void this.tick();
    this._timer = setInterval(() => void this.tick(), intervalMs);
    this._timer.unref();
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  // Null when this run didn't happen: one is still going, or another replica has the lock.
  async tick(): Promise<IScaScoreSyncResult | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        SCA_SCORE_SYNC_LOCK_KEY,
        Date.now(),
        SCA_SCORE_SYNC_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._sync.execute();
      if (result.failed || result.skipped || result.stoppedEarly) {
        this._logger.warn('Some SCA scores were not saved', { ...result });
      }
      return result;
    } catch (err) {
      this._logger.error('SCA score sync failed', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    } finally {
      this._running = false;
    }
  }
}
