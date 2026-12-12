import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type { IDeliverAlertNotificationsUseCase } from '../../application/interfaces/use-cases/alert-settings.interface.ts';
import type { IAlertDeliveryResult } from '../../application/types/use-case/alert-settings.types.ts';

export const ALERT_NOTIFICATION_INTERVAL_MS = 10_000;
export const ALERT_NOTIFICATION_LOCK_KEY = 'lock:alert-notifications';
// Rows are leased when claimed, so an overlapping tick on another replica can't resend them.
export const ALERT_NOTIFICATION_LOCK_TTL_SECONDS = 9;

@injectable()
export class AlertNotificationJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.DeliverAlertNotificationsUseCase)
    private readonly _deliver: IDeliverAlertNotificationsUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'alert-notifications' });
  }

  start(intervalMs = ALERT_NOTIFICATION_INTERVAL_MS): void {
    if (this._timer) return;
    this._timer = setInterval(() => void this.tick(), intervalMs);
    this._timer.unref();
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  // Null when this tick didn't run (another is going, here or on another replica).
  async tick(): Promise<IAlertDeliveryResult | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        ALERT_NOTIFICATION_LOCK_KEY,
        Date.now(),
        ALERT_NOTIFICATION_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._deliver.execute();
      if (result.claimed) this._logger.info('Alert notifications processed', { ...result });
      return result;
    } catch (err) {
      this._logger.error('Alert notification delivery failed', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    } finally {
      this._running = false;
    }
  }
}
