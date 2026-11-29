import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import type { Express } from 'express';
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { syncEnrollRolePassword } from '../../src/infrastructure/database/enroll-role.ts';
import { AesGcmSecretCipher } from '../../src/infrastructure/services/aes-gcm-secret-cipher.service.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';
import { agentKeyAad } from '../../src/domain/policies/enrollment-link.policy.ts';
import { createEnrollDataSource } from '../../src/enroll/data-source.ts';
import { createEnrollApp, type IEnrollAppDeps } from '../../src/enroll/app.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { ENROLL_ATTEMPTS } from '../../src/domain/constants/enroll-attempts.ts';

const PASSWORD = 'test-enroll-password-0123456789';
const cipher = new AesGcmSecretCipher(Buffer.alloc(32, 7).toString('base64'), 'ENROLL_KEY_SECRET');
const silent = new PinoLogger(
  createRootLogger({ service: 'test', level: 'silent', pretty: false }),
);
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const PERMISSION_DENIED = '42501';

const enrollUrl = (): string => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? '');
  url.username = 'siemple_enroll';
  url.password = PASSWORD;
  return url.toString();
};

let counter = 100;
const seedLink = async (
  options: { status?: string; expiresInSeconds?: number; used?: boolean } = {},
) => {
  const name = `agent-${randomBytes(3).toString('hex')}`;
  const wazuhId = String(counter++);
  const key = Buffer.from(`${wazuhId} ${name} any ${randomBytes(32).toString('hex')}`).toString(
    'base64',
  );
  const [agent] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO pending_agents (name, group_name, os, arch, wazuh_agent_id, agent_version,
       agent_key_ciphertext, agent_key_iv, agent_key_auth_tag, key_version, status)
     VALUES ($1, 'default', 'linux-deb', 'x86_64', $2, '4.14.10', 'x', 'x', 'x', 1, $3) RETURNING id`,
    [name, wazuhId, options.status ?? 'pending'],
  );
  const id = agent?.id ?? '';
  const secret = cipher.encrypt(key, agentKeyAad(id));
  await AppDataSource.query(
    `UPDATE pending_agents SET agent_key_ciphertext = $2, agent_key_iv = $3, agent_key_auth_tag = $4
       WHERE id = $1`,
    [id, secret.ciphertext, secret.iv, secret.authTag],
  );
  const token = randomBytes(32).toString('hex');
  await AppDataSource.query(
    `INSERT INTO enrollment_tokens (pending_agent_id, token_hash, expires_at, used_at)
     VALUES ($1, $2, now() + make_interval(secs => $3), $4)`,
    [id, sha256(token), options.expiresInSeconds ?? 3600, options.used ? new Date() : null],
  );
  return { id, token, name, wazuhId };
};

interface IAuditRow {
  action: string;
  outcome: string;
  actor_id: string | null;
  actor_username: string;
  category: string;
  target_type: string | null;
  target_id: string | null;
  target_label: string | null;
  ip_address: string | null;
  user_agent: string | null;
  metadata: object;
}

// audit_logs is append-only, so each test only reads rows written since it started.
let since = new Date(0);
const enrollAudit = () =>
  AppDataSource.query<IAuditRow[]>(
    `SELECT action, outcome, actor_id, actor_username, category, target_type, target_id,
            target_label, ip_address, user_agent, metadata
       FROM audit_logs WHERE action LIKE 'agent.enroll.%' AND occurred_at >= $1
      ORDER BY occurred_at`,
    [since],
  );

describe('enrollment attempts in the audit log', () => {
  let db: DataSource;
  let client: pg.Client;
  const deps = (overrides: Partial<IEnrollAppDeps> = {}): IEnrollAppDeps => ({
    db,
    logger: silent,
    cipher,
    managerAddress: '192.168.1.20',
    publicUrl: 'https://192.168.1.20:8443',
    ...overrides,
  });

  beforeAll(async () => {
    await recreateDatabase();
    await syncEnrollRolePassword(AppDataSource, PASSWORD, silent);
    db = createEnrollDataSource(enrollUrl());
    await db.initialize();
    client = new pg.Client({ connectionString: enrollUrl() });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end();
    if (db?.isInitialized) await db.destroy();
    await closeDatabase();
  });

  beforeEach(async () => {
    const [now] = await AppDataSource.query<{ t: Date }[]>('SELECT clock_timestamp() AS t');
    since = now?.t ?? new Date();
  });

  describe('the enroll_record_attempt() function', () => {
    it('runs as its owner with a fixed search_path, and only siemple_enroll may call it', async () => {
      const [fn] = await AppDataSource.query<
        { definer: boolean; config: string[]; public_can: boolean; enroll_can: boolean }[]
      >(
        `SELECT p.prosecdef AS definer, p.proconfig AS config,
                has_function_privilege('public', p.oid, 'EXECUTE') AS public_can,
                has_function_privilege('siemple_enroll', p.oid, 'EXECUTE') AS enroll_can
           FROM pg_proc p WHERE p.proname = 'enroll_record_attempt'`,
      );
      expect(fn).toMatchObject({ definer: true, public_can: false, enroll_can: true });
      expect(fn?.config).toEqual(['search_path=pg_catalog, pg_temp']);
    });

    it('lets siemple_enroll record an attempt, filling actor and target itself', async () => {
      const link = await seedLink();
      await client.query('SELECT enroll_record_attempt($1, $2, $3, $4, $5)', [
        'agent.enroll.page_opened',
        'success',
        link.id,
        '203.0.113.7',
        'curl/8.5.0',
      ]);
      const [row] = await enrollAudit();
      expect(row).toEqual({
        action: 'agent.enroll.page_opened',
        outcome: 'success',
        actor_id: null,
        actor_username: 'enrollment-service',
        category: 'agent',
        target_type: 'agent',
        target_id: link.wazuhId,
        target_label: link.name,
        ip_address: '203.0.113.7',
        user_agent: 'curl/8.5.0',
        metadata: {},
      });
    });

    it('accepts every action the service can send, with its outcome (the two lists agree)', async () => {
      const link = await seedLink();
      for (const [action, { outcome, withAgent }] of Object.entries(ENROLL_ATTEMPTS)) {
        await client.query('SELECT enroll_record_attempt($1, $2, $3, $4, $5)', [
          action,
          outcome,
          withAgent ? link.id : null,
          '203.0.113.7',
          'test',
        ]);
      }
      const recorded = (await enrollAudit()).map((r) => r.action).sort();
      expect(recorded).toEqual(Object.keys(ENROLL_ATTEMPTS).sort());
    });

    it('still gives siemple_enroll no INSERT on audit_logs', async () => {
      await expect(
        client.query(
          `INSERT INTO audit_logs (action, category, outcome, metadata)
           VALUES ('agent.enroll.page_opened', 'agent', 'success', '{}')`,
        ),
      ).rejects.toMatchObject({ code: PERMISSION_DENIED });
    });

    it.each([
      ['an action outside the allowlist', ['user.delete', 'failure', null]],
      ['an API action', ['agent.enrollment_link.created', 'success', null]],
      ['the wrong outcome for an action', ['agent.enroll.refused_unknown', 'success', null]],
      ['a successful action without its agent', ['agent.enroll.page_opened', 'success', null]],
    ])('rejects %s and writes nothing', async (_label, [action, outcome, agentId]) => {
      await expect(
        client.query('SELECT enroll_record_attempt($1, $2, $3, $4, $5)', [
          action,
          outcome,
          agentId,
          '203.0.113.7',
          'curl/8.5.0',
        ]),
      ).rejects.toMatchObject({ code: '22023' });
      expect(await enrollAudit()).toEqual([]);
    });

    it('takes only typed fields: the IP must be an address', async () => {
      await expect(
        client.query('SELECT enroll_record_attempt($1, $2, $3, $4, $5)', [
          'agent.enroll.refused_unknown',
          'failure',
          null,
          'not-an-ip',
          'x',
        ]),
      ).rejects.toMatchObject({ code: '22P02' });
    });

    it('caps the user agent, strips control characters, and ignores an agent id where none belongs', async () => {
      const link = await seedLink();
      await client.query('SELECT enroll_record_attempt($1, $2, $3, $4, $5)', [
        'agent.enroll.refused_unknown',
        'failure',
        link.id,
        '2001:db8::1',
        `Agent\nInjected${'x'.repeat(2000)}`,
      ]);
      const [row] = await enrollAudit();
      expect(row?.target_id).toBeNull();
      expect(row?.ip_address).toBe('2001:db8::1');
      expect(row?.user_agent).toHaveLength(512);
      expect(row?.user_agent?.startsWith('AgentInjected')).toBe(true);
    });
  });

  describe('what the service records', () => {
    let app: Express;
    beforeEach(() => {
      app = createEnrollApp(deps());
    });

    it('records a page open and a download, naming the agent', async () => {
      const link = await seedLink();
      await request(app).get(`/e/${link.token}`).set('User-Agent', 'Mozilla/5.0 test').expect(200);
      await request(app).get(`/e/${link.token}/script?os=linux-deb`).expect(200);

      const rows = await enrollAudit();
      expect(rows.map((r) => [r.action, r.outcome, r.target_id])).toEqual([
        ['agent.enroll.page_opened', 'success', link.wazuhId],
        ['agent.enroll.script_downloaded', 'success', link.wazuhId],
      ]);
      expect(rows[0]?.user_agent).toBe('Mozilla/5.0 test');
      // An IPv4 client is stored plainly, not as ::ffff:127.0.0.1.
      expect(['127.0.0.1', '::1']).toContain(rows[0]?.ip_address);
    });

    it('does not record successful status polls', async () => {
      const link = await seedLink();
      for (let i = 0; i < 3; i++) await request(app).get(`/e/${link.token}/status`).expect(200);
      expect(await enrollAudit()).toEqual([]);
    });

    it('records each refusal with its reason, while answering the same 404', async () => {
      const expired = await seedLink({ expiresInSeconds: -1 });
      const downloaded = await seedLink({ used: true });
      const connected = await seedLink({ status: 'connected' });
      const unknownToken = randomBytes(32).toString('hex');

      const bodies = [
        await request(app).get(`/e/${unknownToken}`),
        await request(app).get(`/e/${expired.token}`),
        await request(app).get(`/e/${downloaded.token}/script?os=windows`),
        await request(app).get(`/e/${connected.token}/script?os=windows`),
        await request(app).get(`/e/${expired.token}/status`),
      ].map((r) => [r.status, r.text]);
      expect(new Set(bodies.map((b) => JSON.stringify(b))).size).toBe(1);

      const rows = await enrollAudit();
      expect(rows.map((r) => [r.action, r.outcome, r.target_id])).toEqual([
        ['agent.enroll.refused_unknown', 'failure', null],
        ['agent.enroll.refused_expired', 'failure', expired.wazuhId],
        ['agent.enroll.refused_already_downloaded', 'failure', downloaded.wazuhId],
        ['agent.enroll.refused_connected', 'failure', connected.wazuhId],
        ['agent.enroll.refused_expired', 'failure', expired.wazuhId],
      ]);
      const dump = JSON.stringify(rows);
      for (const token of [unknownToken, expired.token, downloaded.token, connected.token]) {
        expect(dump).not.toContain(token);
        expect(dump).not.toContain(sha256(token));
      }
    });

    it('records bad options and an unavailable service', async () => {
      const link = await seedLink();
      await request(app).get(`/e/${link.token}/script?os=macos`).expect(400);
      const broken = createEnrollApp(deps({ managerAddress: undefined }));
      await request(broken).get(`/e/${link.token}/script?os=linux-deb`).expect(503);

      const rows = await enrollAudit();
      expect(rows.map((r) => [r.action, r.outcome, r.target_id])).toEqual([
        ['agent.enroll.bad_request', 'failure', null],
        ['agent.enroll.unavailable', 'failure', null],
      ]);
    });
  });

  describe('when Docker hides client IPs', () => {
    it("warns once when requests arrive from the container's gateway", async () => {
      const link = await seedLink();
      const warnings: string[] = [];
      const logger = new PinoLogger(
        createRootLogger({ service: 'test', level: 'silent', pretty: false }),
      );
      logger.warn = (message: string) => void warnings.push(message);
      // supertest connects from 127.0.0.1: pretend that is the gateway.
      const app = createEnrollApp(deps({ logger, gatewayIp: '127.0.0.1' }));
      await request(app).get(`/e/${link.token}`).expect(200);
      await request(app).get(`/e/${link.token}/status`).expect(200);
      await request(app).get(`/e/${link.token}/status`).expect(200);

      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/client IPs aren't visible/);
      expect(warnings[0]).toMatch(/ENROLL_RATE_LIMIT_/);
    });

    it('stays quiet when clients come from their own addresses', async () => {
      const link = await seedLink();
      const warnings: string[] = [];
      const logger = new PinoLogger(
        createRootLogger({ service: 'test', level: 'silent', pretty: false }),
      );
      logger.warn = (message: string) => void warnings.push(message);
      const app = createEnrollApp(deps({ logger, gatewayIp: '172.24.0.1' }));
      await request(app).get(`/e/${link.token}`).expect(200);
      expect(warnings).toEqual([]);
    });
  });

  describe('per-IP budgets', () => {
    const hammer = async (app: Express, path: string, times: number) => {
      const statuses: number[] = [];
      for (let i = 0; i < times; i++) statuses.push((await request(app).get(path)).status);
      return statuses;
    };

    it('allows 30 status checks a minute, then answers 429', async () => {
      const link = await seedLink();
      const statuses = await hammer(createEnrollApp(deps()), `/e/${link.token}/status`, 31);
      expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
      expect(statuses[30]).toBe(429);
    });

    it('allows 120 page and asset requests per 5 minutes, sharing one budget', async () => {
      const link = await seedLink();
      const app = createEnrollApp(deps());
      const pages = await hammer(app, `/e/${link.token}`, 60);
      const assets = await hammer(app, '/e/assets/enroll.css', 60);
      expect([...pages, ...assets].every((s) => s === 200)).toBe(true);
      expect((await request(app).get('/e/assets/enroll.js')).status).toBe(429);
    });

    it('allows 10 script requests per 15 minutes', async () => {
      const link = await seedLink();
      const statuses = await hammer(createEnrollApp(deps()), `/e/${link.token}/script?os=nope`, 11);
      expect(statuses.slice(0, 10).every((s) => s === 400)).toBe(true);
      expect(statuses[10]).toBe(429);
    });

    it('keeps each budget separate', async () => {
      const link = await seedLink();
      const app = createEnrollApp(deps());
      await hammer(app, `/e/${link.token}/script?os=nope`, 11);
      expect((await request(app).get(`/e/${link.token}/status`)).status).toBe(200);
      expect((await request(app).get(`/e/${link.token}`)).status).toBe(200);
    });

    it('writes one audit row for a whole burst of 429s', async () => {
      const link = await seedLink();
      const statuses = await hammer(createEnrollApp(deps()), `/e/${link.token}/status`, 60);
      expect(statuses.filter((s) => s === 429)).toHaveLength(30);

      const limited = (await enrollAudit()).filter((r) => r.action === 'agent.enroll.rate_limited');
      expect(limited).toHaveLength(1);
      expect(limited[0]).toMatchObject({ outcome: 'denied', target_id: null });
    });

    it('answers 429 with the same safety headers and no rate-limit counters', async () => {
      const link = await seedLink();
      const statuses = await hammer(createEnrollApp(deps()), `/e/${link.token}/status`, 30);
      expect(statuses.every((s) => s === 200)).toBe(true);
      const app = createEnrollApp(deps({ limits: { status: { limit: 0, windowMs: 60_000 } } }));
      const res = await request(app).get(`/e/${link.token}/status`);
      expect(res.status).toBe(429);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
      expect(Object.keys(res.headers).filter((h) => /ratelimit|retry-after/i.test(h))).toEqual([]);
      expect(res.text).not.toContain(link.token);
    });
  });
});
