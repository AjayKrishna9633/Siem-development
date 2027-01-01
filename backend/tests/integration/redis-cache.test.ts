import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisCacheService } from '../../src/infrastructure/redis/redis-cache.service.ts';
import { RefreshSessionService } from '../../src/infrastructure/services/refresh-session.service.ts';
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

const payload = { userId: 'u1', email: 'a@x.co', role: 'admin', tokenVersion: 0 };

describe('RedisCacheService against a real Redis', () => {
  let client: Redis;
  let cache: RedisCacheService;
  const keys: string[] = [];
  const key = () => {
    const k = `lock:test-${randomUUID()}` as const;
    keys.push(k);
    return k;
  };

  beforeAll(async () => {
    const url = process.env.TEST_REDIS_URL;
    if (!url) throw new Error('TEST_REDIS_URL is not set: this test needs a real Redis.');
    client = new Redis(url, { lazyConnect: true, maxRetriesPerRequest: 1 });
    await client.connect();
    cache = new RedisCacheService(client, silent);
  });
  afterAll(async () => {
    if (keys.length) await client.del(...keys);
    await client.quit();
  });

  it('refuses to set a key that does not exist, and leaves it absent', async () => {
    const k = key();

    await expect(cache.setIfPresent(k, { a: 1 }, 60)).resolves.toBe(false);
    expect(await client.exists(k)).toBe(0);
  });

  it('replaces a live key and renews its lifetime', async () => {
    const k = key();
    await cache.set(k, { a: 1 }, 5);

    await expect(cache.setIfPresent(k, { a: 2 }, 600)).resolves.toBe(true);
    await expect(cache.get(k)).resolves.toEqual({ a: 2 });
    expect(await client.ttl(k)).toBeGreaterThan(5);
  });

  it('refuses once the key is deleted, as after a sign-out', async () => {
    const k = key();
    await cache.set(k, { a: 1 }, 60);
    await cache.delete(k);

    await expect(cache.setIfPresent(k, { a: 2 }, 60)).resolves.toBe(false);
    expect(await client.exists(k)).toBe(0);
  });

  it('keeps a session revoked when sign-out lands between consume and issue', async () => {
    const sessions = new RefreshSessionService(cache, tokens);
    const { refreshToken } = await sessions.issue(payload);
    const record = await sessions.consume(refreshToken);
    keys.push(`refresh-family:${record.familyId}`);

    await sessions.revokeFamily(record.familyId);

    await expect(sessions.issue(payload, record.familyId)).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });
    expect(await client.exists(`refresh-family:${record.familyId}`)).toBe(0);
  });

  it('still rotates a live session', async () => {
    const sessions = new RefreshSessionService(cache, tokens);
    const first = await sessions.issue(payload);
    const record = await sessions.consume(first.refreshToken);
    keys.push(`refresh-family:${record.familyId}`);

    const second = await sessions.issue(payload, record.familyId);
    await expect(sessions.consume(second.refreshToken)).resolves.toMatchObject({
      familyId: record.familyId,
    });
  });
});
