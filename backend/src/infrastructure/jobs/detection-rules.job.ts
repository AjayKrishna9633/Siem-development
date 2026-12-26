import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type { IProcessDetectionRulesUseCase } from '../../application/interfaces/use-cases/detection-rules.interface.ts';
import type { IDetectionRulesResult } from '../../application/types/use-case/detection-rule.types.ts';

export const DETECTION_RULES_INTERVAL_MS = 10_000;
export const DETECTION_RULES_LOCK_KEY = 'lock:detection-rules';
// A tick that outlives the lock is still safe: the rule row lock serializes batches.
export const DETECTION_RULES_LOCK_TTL_SECONDS = 9;

@injectable()
export class DetectionRulesJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.ProcessDetectionRulesUseCase)
    private readonly _process: IProcessDetectionRulesUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'detection-rules' });
  }

  start(intervalMs = DETECTION_RULES_INTERVAL_MS): void {
    if (this._timer) return;
    this._timer = setInterval(() => void this.tick(), intervalMs);
    this._timer.unref();
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  // Null when this tick didn't run (another is going, here or on another replica).
  async tick(): Promise<IDetectionRulesResult | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        DETECTION_RULES_LOCK_KEY,
        Date.now(),
        DETECTION_RULES_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._process.execute();
      if (result.alertsCreated || result.alertsUpdated) {
        this._logger.info('Detection rules raised or updated alerts', { ...result });
      }
      return result;
    } catch (err) {
      this._logger.error('Detection rules failed', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    } finally {
      this._running = false;
    }
  }
}
