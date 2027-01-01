import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import app from '../../src/app.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { PASSWORD, setupFirstAdmin } from '../helpers/users.ts';

const GRACE_MS = 10_000;

const refreshCookieOf = (res: request.Response): string => {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find(
    (c) => c.startsWith('refreshToken=') && !c.startsWith('refreshToken=;'),
  );
  const pair = cookie?.split(';')[0];
  if (!pair) throw new Error(`No refresh cookie (status ${res.status})`);
  return pair;
};

const signIn = async () =>
  refreshCookieOf(
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@example.com', password: PASSWORD })
      .expect(200),
  );

const refresh = (cookie: string) => request(app).post('/api/auth/refresh').set('Cookie', cookie);

describe('refresh token reuse over HTTP', () => {
  beforeAll(async () => {
    await recreateDatabase();
    await setupFirstAdmin(app);
  });
  afterEach(() => vi.useRealTimers());
  afterAll(closeDatabase);

  it('rotates the refresh token on every use', async () => {
    const first = await signIn();
    const res = await refresh(first).expect(200);

    expect(refreshCookieOf(res)).not.toBe(first);
    expect(res.body.data.accessToken).toEqual(expect.any(String));
  });

  it('refuses a replay inside the grace window and keeps the session', async () => {
    const first = await signIn();
    const second = refreshCookieOf(await refresh(first).expect(200));

    const replay = await refresh(first);
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('INVALID_REFRESH_TOKEN');

    await refresh(second).expect(200);
  });

  it('signs every holder of the session out when an old token comes back later', async () => {
    const stolen = await signIn();
    const second = refreshCookieOf(await refresh(stolen).expect(200));
    const latest = refreshCookieOf(await refresh(second).expect(200));
    const otherDevice = await signIn();

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + GRACE_MS + 1 });

    const replay = await refresh(stolen);
    expect(replay.status).toBe(401);
    expect(replay.body.code).toBe('SESSION_REVOKED');

    const victim = await refresh(latest);
    expect(victim.status).toBe(401);
    expect(victim.body.code).toBe('SESSION_REVOKED');

    await refresh(otherDevice).expect(200);
  });

  it('ends the session on sign-out, including tokens rotated from it', async () => {
    const first = await signIn();
    const second = refreshCookieOf(await refresh(first).expect(200));

    await request(app).post('/api/auth/logout').set('Cookie', second).expect(200);

    const after = await refresh(second);
    expect(after.status).toBe(401);
    expect(after.body.code).toBe('SESSION_REVOKED');
  });
});
