import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type { ICacheService } from '../../application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../application/interfaces/services/logger.interface.ts';
import type {
  IApplyCollectionBaselineUseCase,
  ICollectionBaselineResult,
} from '../../application/interfaces/use-cases/collection-baseline.interface.ts';

// Checked hourly: an admin who removes the block gets it back, and a new SIEMple version's
// baseline reaches agents within the hour. While Wazuh isn't reachable yet (a fresh install
// starts the API before the manager is ready) it retries every minute.
export const BASELINE_CHECK_MS = 60 * 60_000;
export const BASELINE_RETRY_MS = 60_000;
export const BASELINE_LOCK_KEY = 'lock:collection-baseline';
// Under the retry interval: one replica per run.
export const BASELINE_LOCK_TTL_SECONDS = 50;

@injectable()
export class CollectionBaselineJob {
  private _timer: NodeJS.Timeout | null = null;
  private _running = false;
  private _stopped = true;
  private _lastProblem: string | null = null;
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.ApplyCollectionBaselineUseCase)
    private readonly _apply: IApplyCollectionBaselineUseCase,
    @inject(TYPES.CacheService) private readonly _cache: ICacheService,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'collection-baseline' });
  }

  start(): void {
    if (!this._stopped) return;
    this._stopped = false;
    void this._run();
  }

  stop(): void {
    this._stopped = true;
    if (this._timer) clearTimeout(this._timer);
    this._timer = null;
  }

  private async _run(): Promise<void> {
    const result = await this.tick();
    if (this._stopped) return;
    const ok = result !== null && result !== 'failed';
    this._timer = setTimeout(() => void this._run(), ok ? BASELINE_CHECK_MS : BASELINE_RETRY_MS);
    this._timer.unref();
  }

  // 'failed' when Wazuh couldn't be reached or refused the change; null when this replica
  // skipped the run (another holds the lock, or a run is still going).
  async tick(): Promise<ICollectionBaselineResult | 'failed' | null> {
    if (this._running) return null;
    this._running = true;
    try {
      const claimed = await this._cache.setIfAbsent(
        BASELINE_LOCK_KEY,
        Date.now(),
        BASELINE_LOCK_TTL_SECONDS,
      );
      if (!claimed) return null;
      const result = await this._apply.execute();
      if (result.status === 'updated') {
        this._logger.info(
          'Agent baseline (log collection and file watching) written to the agent group',
          { ...result },
        );
      }
      if (result.status === 'conflict') {
        this._problem(`The SIEMple block in agent.conf can't be updated: ${result.reason}`, {
          group: result.group,
        });
      } else {
        this._recovered();
      }
      return result;
    } catch (err) {
      this._problem('Could not check the agent baseline; retrying in a minute', {
        reason: err instanceof Error ? err.message : 'unknown',
      });
      return 'failed';
    } finally {
      this._running = false;
    }
  }

  // Logged once per distinct problem, not on every retry.
  private _problem(message: string, fields: Record<string, unknown>): void {
    const key = `${message}|${JSON.stringify(fields)}`;
    if (key === this._lastProblem) return;
    this._lastProblem = key;
    this._logger.warn(message, fields);
  }

  private _recovered(): void {
    if (this._lastProblem !== null) this._logger.info('The agent baseline is in place again');
    this._lastProblem = null;
  }
}
