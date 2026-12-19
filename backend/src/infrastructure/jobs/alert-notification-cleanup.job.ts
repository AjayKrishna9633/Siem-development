import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type { IPurgeAlertNotificationsUseCase } from '../../application/interfaces/use-cases/alert-settings.interface.ts';
import type { IAlertNotificationPurgeResult } from '../../application/types/use-case/alert-settings.types.ts';

export const NOTIFICATION_CLEANUP_INTERVAL_MS = 24 * 60 * 60_000;
export const NOTIFICATION_CLEANUP_LOCK_KEY = 'lock:alert-notification-cleanup';
// Just under the interval: one run a day across all API replicas.
export const NOTIFICATION_CLEANUP_LOCK_TTL_SECONDS = 23 * 60 * 60;

// Runs inside the API process: once at start, then daily.
@injectable()
export class AlertNotificationCleanupJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.PurgeAlertNotificationsUseCase)
    private readonly _purge: IPurgeAlertNotificationsUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'alert-notification-cleanup' });
  }

  start(intervalMs = NOTIFICATION_CLEANUP_INTERVAL_MS): void {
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
  async tick(): Promise<IAlertNotificationPurgeResult | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        NOTIFICATION_CLEANUP_LOCK_KEY,
        Date.now(),
        NOTIFICATION_CLEANUP_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._purge.execute();
      if (result.deleted) this._logger.info('Old alert notifications removed', { ...result });
      return result;
    } catch (err) {
      this._logger.error('Alert notification cleanup failed', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    } finally {
      this._running = false;
    }
  }
}
