import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RefreshSessionService } from '../../src/infrastructure/services/refresh-session.service.ts';
import type { ICacheService } from '../../src/application/interfaces/services/cache.service.interface.ts';
import type {
  ITokenPayload,
  ITokenService,
} from '../../src/application/interfaces/services/token.service.interface.ts';
import { AppErrorCode } from '../../src/domain/enums/AppErrorCode.ts';

class MemoryCache implements ICacheService {
  readonly entries = new Map<string, { value: unknown; expiresAt: number }>();

  async set<T>(key: string, value: T, ttl: number) {
    this.entries.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
  }
  // Check and write with no await between them: atomic, like Redis SET NX and the real fallback.
  async setIfAbsent<T>(key: string, value: T, ttl: number) {
    if (this.read(key) !== null) return false;
    this.entries.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
    return true;
  }
  async setIfPresent<T>(key: string, value: T, ttl: number) {
    if (this.read(key) === null) return false;
    this.entries.set(key, { value, expiresAt: Date.now() + ttl * 1000 });
    return true;
  }
  async get<T>(key: string) {
    return this.read(key) as T | null;
  }
  private read(key: string) {
    const entry = this.entries.get(key);
    return !entry || Date.now() > entry.expiresAt ? null : entry.value;
  }
  async delete(key: string) {
    this.entries.delete(key);
  }
}

const tokens: ITokenService = {
  generateAccessToken: (payload) => `access-for-${payload.userId}`,
  verifyAccessToken: () => {
    throw new Error('not used');
  },
};

const payload: ITokenPayload = { userId: 'u1', email: 'a@x.co', role: 'admin', tokenVersion: 3 };
const GRACE_MS = 10_000;

describe('RefreshSessionService: rotation and reuse', () => {
  let cache: MemoryCache;
  let sessions: RefreshSessionService;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T10:00:00Z'));
    cache = new MemoryCache();
    sessions = new RefreshSessionService(cache, tokens);
  });
  afterEach(() => vi.useRealTimers());

  // Rotation as the refresh route does it: consume the old token, issue one in the same family.
  const rotate = async (refreshToken: string) => {
    const record = await sessions.consume(refreshToken);
    return sessions.issue(payload, record.familyId);
  };

  it('accepts a token once and returns who it belongs to', async () => {
    const { refreshToken } = await sessions.issue(payload);

    const record = await sessions.consume(refreshToken);
    expect(record).toEqual({ userId: 'u1', familyId: expect.any(String), tokenVersion: 3 });

    const rotated = await sessions.issue(payload, record.familyId);
    await expect(sessions.consume(rotated.refreshToken)).resolves.toMatchObject({
      familyId: record.familyId,
    });
  });

  it('refuses to rotate into a family that was never started', async () => {
    await expect(sessions.issue(payload, 'made-up-family')).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });
    expect(await cache.get('refresh-family:made-up-family')).toBeNull();
  });

  it('refuses an unknown token without touching any session', async () => {
    const { refreshToken } = await sessions.issue(payload);

    await expect(sessions.consume('not-a-real-token')).rejects.toMatchObject({
      code: AppErrorCode.INVALID_REFRESH_TOKEN,
    });
    await expect(sessions.consume(refreshToken)).resolves.toMatchObject({ userId: 'u1' });
  });

  it('refuses a replay inside the grace window but keeps the family, as two tabs racing would', async () => {
    const first = await sessions.issue(payload);
    const second = await rotate(first.refreshToken);

    vi.advanceTimersByTime(GRACE_MS);
    await expect(sessions.consume(first.refreshToken)).rejects.toMatchObject({
      code: AppErrorCode.INVALID_REFRESH_TOKEN,
    });
    await expect(sessions.consume(second.refreshToken)).resolves.toMatchObject({ userId: 'u1' });
  });

  it('revokes the whole family when a used token comes back after the grace window', async () => {
    const first = await sessions.issue(payload);
    const second = await rotate(first.refreshToken);
    const third = await rotate(second.refreshToken);

    vi.advanceTimersByTime(GRACE_MS + 1);
    await expect(sessions.consume(first.refreshToken)).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });

    // The newest token, held by whoever rotated last, dies with the family.
    await expect(sessions.consume(third.refreshToken)).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });
  });

  it('leaves other families alone when one is revoked for reuse', async () => {
    const stolen = await sessions.issue(payload);
    await rotate(stolen.refreshToken);
    const otherDevice = await sessions.issue(payload);

    vi.advanceTimersByTime(GRACE_MS + 1);
    await expect(sessions.consume(stolen.refreshToken)).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });
    await expect(sessions.consume(otherDevice.refreshToken)).resolves.toMatchObject({
      userId: 'u1',
    });
  });

  it('lets exactly one of two simultaneous uses of a token through', async () => {
    const { refreshToken } = await sessions.issue(payload);

    const results = await Promise.allSettled([
      sessions.consume(refreshToken),
      sessions.consume(refreshToken),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  });

  it('keeps a session revoked when sign-out lands between consume and issue', async () => {
    const { refreshToken } = await sessions.issue(payload);
    const record = await sessions.consume(refreshToken);

    await sessions.revokeFamily(record.familyId);

    await expect(sessions.issue(payload, record.familyId)).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });
    expect(await cache.get(`refresh-family:${record.familyId}`)).toBeNull();
  });

  it('revokes the family on sign-out, so the rotated token stops working too', async () => {
    const first = await sessions.issue(payload);
    const second = await rotate(first.refreshToken);

    await expect(sessions.revoke(second.refreshToken)).resolves.toBe('u1');
    await expect(sessions.consume(second.refreshToken)).rejects.toMatchObject({
      code: AppErrorCode.SESSION_REVOKED,
    });
    await expect(sessions.revoke('not-a-real-token')).resolves.toBeNull();
  });

  it('stores only hashes of refresh tokens', async () => {
    const { refreshToken } = await sessions.issue(payload);

    const keys = [...cache.entries.keys()].join('\n');
    expect(keys).not.toContain(refreshToken);
  });
});
