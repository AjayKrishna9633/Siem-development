import { describe, expect, it, vi } from 'vitest';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import type { IDetectionRulesResult } from '../../src/application/types/use-case/detection-rule.types.ts';
import {
  DETECTION_RULES_LOCK_KEY,
  DetectionRulesJob,
} from '../../src/infrastructure/jobs/detection-rules.job.ts';

const RESULT: IDetectionRulesResult = {
  rules: 1,
  failed: 0,
  alertsCreated: 1,
  alertsUpdated: 0,
  notificationsQueued: 0,
};

const setup = (execute = vi.fn().mockResolvedValue(RESULT), claimed = true) => {
  const error = vi.fn();
  const logger = { info: vi.fn(), error, child: () => logger } as unknown as ILogger;
  const setIfAbsent = vi.fn().mockResolvedValue(claimed);
  const cache = { setIfAbsent } as unknown as ICacheService;
  return { job: new DetectionRulesJob({ execute }, cache, logger), execute, setIfAbsent, error };
};

describe('DetectionRulesJob', () => {
  it('runs the rules under its lock', async () => {
    const { job, setIfAbsent } = setup();
    expect(await job.tick()).toEqual(RESULT);
    expect(setIfAbsent).toHaveBeenCalledWith(DETECTION_RULES_LOCK_KEY, expect.any(Number), 9);
  });

  it('skips a tick another replica has', async () => {
    const { job, execute } = setup(undefined, false);
    expect(await job.tick()).toBeNull();
    expect(execute).not.toHaveBeenCalled();
  });

  it('never overlaps itself', async () => {
    let finish = (_: IDetectionRulesResult) => {};
    const execute = vi.fn(() => new Promise<IDetectionRulesResult>((r) => (finish = r)));
    const { job } = setup(execute);
    const first = job.tick();
    expect(await job.tick()).toBeNull();
    await vi.waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
    finish(RESULT);
    expect(await first).toEqual(RESULT);
  });

  it('logs a failed tick and runs the next one', async () => {
    const execute = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(RESULT);
    const { job, error } = setup(execute);
    expect(await job.tick()).toBeNull();
    expect(error).toHaveBeenCalledWith('Detection rules failed', { reason: 'down' });
    expect(await job.tick()).toEqual(RESULT);
  });
});
