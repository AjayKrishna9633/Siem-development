import { describe, expect, it } from 'vitest';
import 'reflect-metadata';
import { FetchTelegramClient } from '../../src/infrastructure/integrations/telegram/telegram-client.ts';
import { TelegramError, isRateLimit } from '../../src/domain/errors/TelegramError.ts';
import {
  isTooOldToRetry,
  rateLimitRetryAt,
} from '../../src/domain/policies/alert-notification.policy.ts';
import { explainDeliveryError } from '../../src/domain/policies/alert-delivery-error.policy.ts';
import { PurgeAlertNotificationsUseCase } from '../../src/application/use-cases/alerts/purge-alert-notifications.usecase.ts';
import { AlertNotificationCleanupJob } from '../../src/infrastructure/jobs/alert-notification-cleanup.job.ts';
import { ALERT_NOTIFICATION_PURGE } from '../../src/domain/constants/alerts.ts';
import type { IAlertChannelCheckRepository } from '../../src/application/interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IAlertNotificationRepository } from '../../src/application/interfaces/repositories/alert-notification.repository.interface.ts';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import { FAKE_TELEGRAM_TOKEN as TOKEN } from '../helpers/fake-secrets.ts';

const NOW = new Date('2026-12-01T10:00:00Z');
const after = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

const refused = (status: number, body: Record<string, unknown>) =>
  new FetchTelegramClient(
    (async () =>
      new Response(JSON.stringify({ ok: false, ...body }), { status })) as unknown as typeof fetch,
  );

describe('Telegram client, rate limit', () => {
  it('reads how long Telegram asked us to wait', async () => {
    const err = (await refused(429, {
      description: 'Too Many Requests: retry after 5',
      parameters: { retry_after: 5 },
    })
      .sendMessage(TOKEN, '1', 'hi')
      .catch((e: unknown) => e)) as TelegramError;
    expect(isRateLimit(err)).toBe(true);
    expect(err.retryAfterSeconds).toBe(5);
    expect(explainDeliveryError('telegram', err.message)?.cause).toBe(
      'Telegram is rate-limiting this bot',
    );
  });

  it.each([
    [{}],
    [{ parameters: { retry_after: 'soon' } }],
    [{ parameters: { retry_after: 0 } }],
    [{ parameters: { retry_after: 2.5 } }],
  ])('has no wait when Telegram gave none we can use: %j', async (body) => {
    const err = (await refused(429, body)
      .sendMessage(TOKEN, '1', 'hi')
      .catch((e: unknown) => e)) as TelegramError;
    expect(isRateLimit(err)).toBe(true);
    expect(err.retryAfterSeconds).toBeNull();
  });

  it('is not a rate limit for other refusals', async () => {
    const err = await refused(400, { description: 'Bad Request: chat not found' })
      .sendMessage(TOKEN, '1', 'hi')
      .catch((e: unknown) => e);
    expect(isRateLimit(err)).toBe(false);
    expect(isRateLimit(new Error('x'))).toBe(false);
  });
});

describe('rateLimitRetryAt', () => {
  it('waits what Telegram asked, plus a margin', () => {
    expect(rateLimitRetryAt(30, NOW)).toEqual(after(31));
  });

  it('waits a minute when Telegram did not say', () => {
    expect(rateLimitRetryAt(null, NOW)).toEqual(after(61));
  });

  it('never waits longer than 15 minutes', () => {
    expect(rateLimitRetryAt(86_400, NOW)).toEqual(after(15 * 60));
  });
});

describe('isTooOldToRetry', () => {
  it('drops a notification that has waited more than an hour', () => {
    expect(isTooOldToRetry(after(-61 * 60), NOW)).toBe(true);
    expect(isTooOldToRetry(after(-59 * 60), NOW)).toBe(false);
  });
});

class FakeOutbox {
  removals: number[];
  cutoffs: Date[] = [];
  constructor(removals: number[]) {
    this.removals = removals;
  }
  async deleteSettledBefore(cutoff: Date): Promise<number> {
    this.cutoffs.push(cutoff);
    return this.removals.shift() ?? 0;
  }
}
const outbox = (removals: number[]) => new FakeOutbox(removals);
const checks = { deleteBefore: async () => 4 } as unknown as IAlertChannelCheckRepository;
const purgeWith = (fake: FakeOutbox, retentionDays = 90) =>
  new PurgeAlertNotificationsUseCase(
    fake as unknown as IAlertNotificationRepository,
    checks,
    { retentionDays },
    { now: () => NOW },
  );

describe('PurgeAlertNotificationsUseCase', () => {
  const batch = ALERT_NOTIFICATION_PURGE.BATCH_SIZE;

  it('removes everything older than the retention period', async () => {
    const fake = outbox([12]);
    expect(await purgeWith(fake, 30).execute()).toEqual({ deleted: 12, checksDeleted: 4 });
    expect(fake.cutoffs[0]).toEqual(new Date('2026-11-01T10:00:00Z'));
  });

  it('keeps going while batches come back full', async () => {
    const fake = outbox([batch, batch, 7]);
    expect(await purgeWith(fake).execute()).toEqual({ deleted: batch * 2 + 7, checksDeleted: 4 });
    expect(fake.cutoffs).toHaveLength(3);
  });

  it('stops at once when there is nothing to remove', async () => {
    const fake = outbox([0]);
    expect(await purgeWith(fake).execute()).toEqual({ deleted: 0, checksDeleted: 4 });
    expect(fake.cutoffs).toHaveLength(1);
  });

  it('stops at the safety limit', async () => {
    const fake = outbox(Array(ALERT_NOTIFICATION_PURGE.MAX_BATCHES + 5).fill(batch));
    await purgeWith(fake).execute();
    expect(fake.cutoffs).toHaveLength(ALERT_NOTIFICATION_PURGE.MAX_BATCHES);
  });
});

describe('AlertNotificationCleanupJob', () => {
  const logger = {
    child: () => logger,
    info: () => {},
    warn: () => {},
    error: () => {},
  } as unknown as ILogger;
  const cacheThat = (grants: boolean) =>
    ({ setIfAbsent: async () => grants }) as unknown as ICacheService;
  const purge = (calls: { n: number }, fail = false) => ({
    execute: async () => {
      calls.n += 1;
      if (fail) throw new Error('database down');
      return { deleted: 3, checksDeleted: 0 };
    },
  });

  it('runs when it holds the lock', async () => {
    const calls = { n: 0 };
    const job = new AlertNotificationCleanupJob(purge(calls), cacheThat(true), logger);
    expect(await job.tick()).toEqual({ deleted: 3, checksDeleted: 0 });
    expect(calls.n).toBe(1);
  });

  it('does nothing when another replica holds the lock', async () => {
    const calls = { n: 0 };
    const job = new AlertNotificationCleanupJob(purge(calls), cacheThat(false), logger);
    expect(await job.tick()).toBeNull();
    expect(calls.n).toBe(0);
  });

  it('survives a failed run and can run again', async () => {
    const calls = { n: 0 };
    const job = new AlertNotificationCleanupJob(purge(calls, true), cacheThat(true), logger);
    expect(await job.tick()).toBeNull();
    expect(await job.tick()).toBeNull();
    expect(calls.n).toBe(2);
  });
});
