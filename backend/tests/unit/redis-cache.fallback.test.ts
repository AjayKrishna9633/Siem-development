import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisCacheService } from '../../src/infrastructure/redis/redis-cache.service.ts';
import { RefreshSessionService } from '../../src/infrastructure/services/refresh-session.service.ts';
import type { IRedisClient } from '../../src/application/interfaces/infrastructure/redis/redis-client.interface.ts';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import type { ITokenService } from '../../src/application/interfaces/services/token.service.interface.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';

const silent: ILogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => silent,
};

const tokens: ITokenService = {
  generateAccessToken: () => 'access',
  verifyAccessToken: () => {
    throw new Error('not used');
  },
};

// 'down': every command fails, so the cache uses its in-memory store.
// 'empty': Redis answers but holds nothing, as right after it comes back.
class StubRedis {
  mode: 'down' | 'empty' = 'down';
  status = 'end';
  private answer<T>(value: T): Promise<T> {
    return this.mode === 'down'
      ? Promise.reject(new Error('connection is closed'))
      : Promise.resolve(value);
  }
  set = () => this.answer(null);
  get = () => this.answer(null);
  del = () => this.answer(0);
  ping = () => this.answer('PONG');
}

const payload = { userId: 'u1', email: 'a@x.co', role: 'admin', tokenVersion: 0 };

describe('RedisCacheService in-memory fallback', () => {
  let redis: StubRedis;
  let cache: RedisCacheService;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    redis = new StubRedis();
    cache = new RedisCacheService(redis as unknown as IRedisClient, silent);
  });
  afterEach(() => vi.useRealTimers());

  it('refuses to set a key that does not exist, and leaves it absent', async () => {
    await expect(cache.setIfPresent('lock:a', 1, 60)).resolves.toBe(false);
    await expect(cache.get('lock:a')).resolves.toBeNull();
  });

  it('replaces a live key and renews its lifetime', async () => {
    await cache.set('lock:a', 1, 5);

    await expect(cache.setIfPresent('lock:a', 2, 600)).resolves.toBe(true);
    vi.advanceTimersByTime(60_000);
    await expect(cache.get('lock:a')).resolves.toBe(2);
  });

  it('refuses an expired key', async () => {
    await cache.set('lock:a', 1, 5);
    vi.advanceTimersByTime(5_001);

    await expect(cache.setIfPresent('lock:a', 2, 60)).resolves.toBe(false);
  });

  it('refuses once the key is deleted, as after a sign-out', async () => {
    await cache.set('lock:a', 1, 60);
    await cache.delete('lock:a');

    await expect(cache.setIfPresent('lock:a', 2, 60)).resolves.toBe(false);
  });

  it('extends a key written while Redis was down, after Redis is back', async () => {
    await cache.set('lock:a', 1, 60);
    redis.mode = 'empty';

    await expect(cache.setIfPresent('lock:a', 2, 60)).resolves.toBe(true);
    await expect(cache.get('lock:a')).resolves.toBe(2);
  });

  it('keeps a session revoked when sign-out lands between consume and issue', async () => {
    const sessions = new RefreshSessionService(cache, tokens);
    const { refreshToken } = await sessions.issue(payload);
    const record = await sessions.consume(refreshToken);

    await sessions.revokeFamily(record.familyId);

    await expect(sessions.issue(payload, record.familyId)).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });
    await expect(cache.get(`refresh-family:${record.familyId}`)).resolves.toBeNull();
  });
});
