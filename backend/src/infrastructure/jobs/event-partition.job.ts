import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type { IMaintainEventPartitionsUseCase } from '../../application/interfaces/use-cases/events.interface.ts';
import type { IPartitionMaintenanceResult } from '../../application/types/use-case/event.types.ts';

export const PARTITION_INTERVAL_MS = 60 * 60_000;
export const PARTITION_LOCK_KEY = 'lock:event-partitions';
// Just under the interval: one run an hour across all API replicas.
export const PARTITION_LOCK_TTL_SECONDS = 55 * 60;

// Runs inside the API process: once at start, then hourly. Each run is a handful of catalogue
// queries unless a day needs creating or dropping.
@injectable()
export class EventPartitionJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.MaintainEventPartitionsUseCase)
    private readonly _maintain: IMaintainEventPartitionsUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'event-partitions' });
  }

  start(intervalMs = PARTITION_INTERVAL_MS): void {
    if (this._timer) return;
    void this.tick();
    this._timer = setInterval(() => void this.tick(), intervalMs);
    this._timer.unref();
  }

  stop(): void {
    if (this._timer) clearInterval(this._timer);
    this._timer = null;
  }

  // Returns null when this run didn't happen: one is still going, or another replica has the lock.
  async tick(): Promise<IPartitionMaintenanceResult | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        PARTITION_LOCK_KEY,
        Date.now(),
        PARTITION_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._maintain.execute();
      if (result.created.length || result.dropped.length) {
        this._logger.info('Event partitions maintained', { ...result });
      }
      return result;
    } catch (err) {
      this._logger.error('Event partition maintenance failed', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return null;
    } finally {
      this._running = false;
    }
  }
}
