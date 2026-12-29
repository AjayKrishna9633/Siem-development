import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import type { IScaScoreSyncResult } from '../../src/application/types/use-case/agent-sca.types.ts';
import {
  SCA_SCORE_SYNC_INTERVAL_MS,
  SCA_SCORE_SYNC_LOCK_KEY,
  SCA_SCORE_SYNC_LOCK_TTL_SECONDS,
  ScaScoreSyncJob,
} from '../../src/infrastructure/jobs/sca-score-sync.job.ts';

const RESULT: IScaScoreSyncResult = {
  agents: 4,
  saved: 4,
  skipped: 0,
  failed: 0,
  stoppedEarly: false,
};

const setup = (execute = vi.fn().mockResolvedValue(RESULT), claimed = true) => {
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const logger = { ...log, child: () => logger } as unknown as ILogger;
  const setIfAbsent = vi.fn().mockResolvedValue(claimed);
  const cache = { setIfAbsent } as unknown as ICacheService;
  return { job: new ScaScoreSyncJob({ execute }, cache, logger), execute, setIfAbsent, log };
};

describe('ScaScoreSyncJob', () => {
  afterEach(() => vi.useRealTimers());

  it('runs under a lock shorter than its interval, and says nothing when all went well', async () => {
    const { job, setIfAbsent, log } = setup();
    expect(await job.tick()).toEqual(RESULT);
    expect(setIfAbsent).toHaveBeenCalledWith(SCA_SCORE_SYNC_LOCK_KEY, expect.any(Number), 840);
    expect(SCA_SCORE_SYNC_LOCK_TTL_SECONDS * 1000).toBeLessThan(SCA_SCORE_SYNC_INTERVAL_MS);
    for (const write of Object.values(log)) expect(write).not.toHaveBeenCalled();
  });

  it('skips a tick another replica has', async () => {
    const { job, execute } = setup(undefined, false);
    expect(await job.tick()).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });

  it('never overlaps itself', async () => {
    let finish = (_: IScaScoreSyncResult) => {};
    const execute = vi.fn(() => new Promise<IScaScoreSyncResult>((r) => (finish = r)));
    const { job } = setup(execute);
    const first = job.tick();
    expect(await job.tick()).toBeNull();
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    finish(RESULT);
    expect(await first).toEqual(RESULT);
  });

  it.each([{ failed: 1 }, { skipped: 1 }, { stoppedEarly: true }])(
    'logs a summary of a run with %j',
    async (over) => {
      const result = { ...RESULT, ...over };
      const { job, log } = setup(vi.fn().mockResolvedValue(result));
      await job.tick();
      expect(log.warn).toHaveBeenCalledWith('Some SCA scores were not saved', result);
    },
  );

  it('logs a failed tick and runs the next one', async () => {
    const execute = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(RESULT);
    const { job, log } = setup(execute);
    expect(await job.tick()).toBeNull();
    expect(log.error).toHaveBeenCalledWith('SCA score sync failed', { reason: 'down' });
    expect(await job.tick()).toEqual(RESULT);
  });

  it('runs at start, then every 15 minutes, until stopped', async () => {
    vi.useFakeTimers();
    const { job, execute } = setup();
    job.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    expect(execute).toHaveBeenCalledTimes(2);
    job.stop();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
