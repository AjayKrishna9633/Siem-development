import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type { IMonitorChannelHealthUseCase } from '../../application/interfaces/use-cases/alert-settings.interface.ts';
import type { IChannelMonitorResult } from '../../application/types/use-case/alert-settings.types.ts';

export const CHANNEL_MONITOR_INTERVAL_MS = 60_000;
export const CHANNEL_MONITOR_LOCK_KEY = 'lock:channel-health';
// Just under the interval: one run a minute across all API replicas.
export const CHANNEL_MONITOR_LOCK_TTL_SECONDS = 55;

// Runs inside the API process, once a minute: a few small queries unless a channel changed state.
@injectable()
export class ChannelHealthMonitorJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.MonitorChannelHealthUseCase)
    private readonly _monitor: IMonitorChannelHealthUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'channel-health' });
  }

  start(intervalMs = CHANNEL_MONITOR_INTERVAL_MS): void {
    if (this._timer) return;
    this._timer = setInterval(() => void this.tick(), intervalMs);
    this._timer.unref();
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  // Null when this run didn't happen: one is still going, or another replica has the lock.
  async tick(): Promise<IChannelMonitorResult | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        CHANNEL_MONITOR_LOCK_KEY,
        Date.now(),
        CHANNEL_MONITOR_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._monitor.execute();
      if (result.opened || result.closed || result.noticesSent) {
        this._logger.info('Channel health checked', { ...result });
      }
      return result;
    } catch (err) {
      this._logger.error('Channel health check failed', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    } finally {
      this._running = false;
    }
  }
}
