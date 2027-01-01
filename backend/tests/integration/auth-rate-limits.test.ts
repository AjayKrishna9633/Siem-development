import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from '../../src/app.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { PASSWORD, setupFirstAdmin, type ISignedInUser } from '../helpers/users.ts';

// Each limiter keeps its own count per client address for 15 minutes, for the life of the app.
const attempts = async (count: number, send: (i: number) => Promise<request.Response>) => {
  const statuses: number[] = [];
  for (let i = 0; i < count; i++) statuses.push((await send(i)).status);
  return statuses;
};

describe('rate limits on sign-in, refresh and verification codes', () => {
  let admin: ISignedInUser;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
  });
  afterAll(closeDatabase);

  it('allows 10 sign-in attempts per address, whatever X-Forwarded-For claims', async () => {
    const wrong = await attempts(10, (i) =>
      request(app)
        .post('/api/auth/login')
        .set('X-Forwarded-For', `203.0.113.${i + 1}`)
        .send({ email: 'admin@example.com', password: 'not-the-password' }),
    );
    expect(wrong).toEqual(Array(10).fill(401));

    // The right password doesn't get through once the budget is spent.
    const blocked = await request(app)
      .post('/api/auth/login')
      .set('X-Forwarded-For', '198.51.100.7')
      .send({ email: 'admin@example.com', password: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe('Too many login attempts, please try again later.');
    expect(blocked.headers['ratelimit-policy']).toContain('q=10');
  });

  it('allows 60 refresh attempts per address', async () => {
    const statuses = await attempts(60, () => request(app).post('/api/auth/refresh'));
    expect(statuses).toEqual(Array(60).fill(401));

    const blocked = await request(app).post('/api/auth/refresh');
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe('Too many session refresh attempts, please try again later.');
  });

  it('allows 5 verification-code requests per address', async () => {
    const auth = { Authorization: `Bearer ${admin.token}` };
    const statuses = await attempts(5, () =>
      request(app)
        .post('/api/auth/email/code')
        .set(auth)
        .send({ newEmail: 'new@example.com', currentPassword: 'not-the-password' }),
    );
    expect(statuses).not.toContain(429);

    const blocked = await request(app)
      .post('/api/auth/email/code')
      .set(auth)
      .send({ newEmail: 'new@example.com', currentPassword: PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toBe(
      'Too many verification codes requested, please try again later.',
    );
  });

  it('allows 10 verification-code guesses per address', async () => {
    const auth = { Authorization: `Bearer ${admin.token}` };
    const statuses = await attempts(10, (i) =>
      request(app)
        .post('/api/auth/email')
        .set(auth)
        .send({ code: String(100000 + i) }),
    );
    expect(statuses).not.toContain(429);

    const blocked = await request(app).post('/api/auth/email').set(auth).send({ code: '123456' });
    expect(blocked.status).toBe(429);
  });
});
