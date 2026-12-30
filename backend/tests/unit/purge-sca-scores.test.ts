import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import type { IScaScoreRepository } from '../../src/application/interfaces/repositories/sca-score.repository.interface.ts';
import {
  PurgeScaScoresUseCase,
  SCA_SCORE_PURGE,
} from '../../src/application/use-cases/agents/purge-sca-scores.usecase.ts';
import {
  SCA_SCORE_CLEANUP_INTERVAL_MS,
  SCA_SCORE_CLEANUP_LOCK_KEY,
  SCA_SCORE_CLEANUP_LOCK_TTL_SECONDS,
  ScaScoreCleanupJob,
} from '../../src/infrastructure/jobs/sca-score-cleanup.job.ts';

const { BATCH_SIZE, MAX_BATCHES } = SCA_SCORE_PURGE;

describe('PurgeScaScoresUseCase', () => {
  const setup = (deleteCheckedBefore: IScaScoreRepository['deleteCheckedBefore']) =>
    new PurgeScaScoresUseCase(
      { deleteCheckedBefore, save: vi.fn(), findCurrent: vi.fn(), findHistory: vi.fn() },
      { retentionDays: 365 },
      { now: () => new Date('2026-12-29T18:00:00Z') },
    );

  it('deletes in batches until one is not full', async () => {
    const remove = vi.fn().mockResolvedValueOnce(BATCH_SIZE).mockResolvedValueOnce(7);
    expect(await setup(remove).execute()).toEqual({ deleted: BATCH_SIZE + 7 });
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove).toHaveBeenCalledWith(new Date('2025-12-29T18:00:00Z'), BATCH_SIZE);
  });

  it('stops at the most batches one run may take', async () => {
    const remove = vi.fn().mockResolvedValue(BATCH_SIZE);
    await setup(remove).execute();
    expect(remove).toHaveBeenCalledTimes(MAX_BATCHES);
  });
});

describe('ScaScoreCleanupJob', () => {
  const setup = (execute = vi.fn().mockResolvedValue({ deleted: 0 }), claimed = true) => {
    const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const logger = { ...log, child: () => logger } as unknown as ILogger;
    const setIfAbsent = vi.fn().mockResolvedValue(claimed);
    const cache = { setIfAbsent } as unknown as ICacheService;
    return { job: new ScaScoreCleanupJob({ execute }, cache, logger), execute, setIfAbsent, log };
  };
  afterEach(() => vi.useRealTimers());

  it('runs under a lock shorter than its interval, and skips when another replica has it', async () => {
    const { job, setIfAbsent } = setup();
    expect(await job.tick()).toEqual({ deleted: 0 });
    expect(setIfAbsent).toHaveBeenCalledWith(
      SCA_SCORE_CLEANUP_LOCK_KEY,
      expect.any(Number),
      SCA_SCORE_CLEANUP_LOCK_TTL_SECONDS,
    );
    expect(SCA_SCORE_CLEANUP_LOCK_TTL_SECONDS * 1000).toBeLessThan(SCA_SCORE_CLEANUP_INTERVAL_MS);

    const other = setup(undefined, false);
    expect(await other.job.tick()).toBeNull();
    expect(other.execute).not.toHaveBeenCalled();
  });

  it('logs what it removed, only when there was something, and survives a failure', async () => {
    const execute = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce({ deleted: 0 })
      .mockResolvedValueOnce({ deleted: 3 });
    const { job, log } = setup(execute);
    expect(await job.tick()).toBeNull();
    expect(log.error).toHaveBeenCalledWith('SCA score cleanup failed', { reason: 'down' });
    await job.tick();
    expect(log.info).not.toHaveBeenCalled();
    await job.tick();
    expect(log.info).toHaveBeenCalledWith('Old SCA scores removed', { deleted: 3 });
  });

  it('runs at start, then daily, until stopped', async () => {
    vi.useFakeTimers();
    const { job, execute } = setup();
    job.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(execute).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(SCA_SCORE_CLEANUP_INTERVAL_MS);
    expect(execute).toHaveBeenCalledTimes(2);
    job.stop();
    await vi.advanceTimersByTimeAsync(3 * SCA_SCORE_CLEANUP_INTERVAL_MS);
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
