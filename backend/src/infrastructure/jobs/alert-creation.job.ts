import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type { IProcessAlertEventsUseCase } from '../../application/interfaces/use-cases/alerts.interface.ts';
import type { IAlertCreationResult } from '../../application/types/use-case/alert.types.ts';

export const ALERT_CREATION_INTERVAL_MS = 5_000;
export const ALERT_CREATION_LOCK_KEY = 'lock:alert-creation';
// A tick that outlives the lock is still safe: the cursor row lock serializes batches.
export const ALERT_CREATION_LOCK_TTL_SECONDS = 4;

@injectable()
export class AlertCreationJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.ProcessAlertEventsUseCase) private readonly _process: IProcessAlertEventsUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'alert-creation' });
  }

  start(intervalMs = ALERT_CREATION_INTERVAL_MS): void {
    if (this._timer) return;
    this._timer = setInterval(() => void this.tick(), intervalMs);
    this._timer.unref();
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  // Null when this tick didn't run (another is going, here or on another replica).
  async tick(): Promise<IAlertCreationResult | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        ALERT_CREATION_LOCK_KEY,
        Date.now(),
        ALERT_CREATION_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._process.execute();
      if (result.alertsCreated || result.alertsUpdated) {
        this._logger.info('Alerts updated from new events', { ...result });
      }
      return result;
    } catch (err) {
      this._logger.error('Alert creation failed', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    } finally {
      this._running = false;
    }
  }
}
