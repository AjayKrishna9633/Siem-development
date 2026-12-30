import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { container } from '../../src/infrastructure/di/container.ts';
import TYPES from '../../src/domain/constants/types.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';
import { FakeAgentSca, makeScaCheck, makeScaPolicy } from '../helpers/fake-agent-sca.ts';
import type { ISignedInUser } from '../helpers/users.ts';

// Bound before the app is imported, so DI keeps these instead of the real Wazuh adapters.
const manager = new FakeAgentManager();
const sca = new FakeAgentSca();
container.bind(TYPES.AgentManager).toConstantValue(manager);
container.bind(TYPES.AgentSca).toConstantValue(sca);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { PostgresScaScoreRepository } =
  await import('../../src/infrastructure/database/repositories/sca-score.repository.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

const POLICY = 'cis_ubuntu24-04';
const CHECKS = Array.from({ length: 30 }, (_, i) =>
  makeScaCheck(100 + i, {
    result: i % 3 === 0 ? 'failed' : i % 3 === 1 ? 'passed' : 'not_applicable',
    reason: i % 3 === 2 ? "Could not open dir '/etc/x'" : null,
    title: i === 4 ? 'Ensure SSH root login is disabled.' : `Ensure check ${i} is set.`,
  }),
);

describe('agent SCA API', () => {
  let admin: ISignedInUser;
  let t1: ISignedInUser;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');
  });

  afterAll(async () => {
    await closeDatabase();
  });

  beforeEach(() => {
    sca.reset();
    manager.reset();
    sca.policies.set('006', [makeScaPolicy(POLICY), makeScaPolicy('cis_other')]);
    sca.checks.set(`006:${POLICY}`, CHECKS);
    sca.policies.set('003', [makeScaPolicy('cis_win11_enterprise')]);
    sca.empty.add('005');
    manager.agents = [makeAgent({ wazuhId: '006', name: 'ubuntu-01' })];
  });

  it('lists the policies to every role, and needs a login', async () => {
    const res = await request(app).get('/api/agents/006/sca').set(as(t1)).expect(200);
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toMatchObject({
      policyId: POLICY,
      passed: 3,
      failed: 1,
      notApplicable: 1,
      total: 5,
      score: 75,
      lastScanAt: '2026-12-18T03:53:27+00:00',
    });
    expect((await request(app).get('/api/agents/006/sca')).status).toBe(401);
    expect((await request(app).get(`/api/agents/006/sca/${POLICY}/checks`)).status).toBe(401);
  });

  it('pages the checks of a policy', async () => {
    const res = await request(app)
      .get(`/api/agents/006/sca/${POLICY}/checks?limit=20&offset=20`)
      .set(as(t1))
      .expect(200);
    expect(res.body.data).toMatchObject({ total: 30, limit: 20, offset: 20 });
    expect(res.body.data.items).toHaveLength(10);
    expect(res.body.data.items[0]).toMatchObject({
      id: 120,
      policyId: POLICY,
      targets: { file: '/etc/ssh/sshd_config' },
      compliance: [{ framework: 'cis', label: 'CIS', values: ['5.1.1'] }],
    });
  });

  it('filters by result and by search, and passes both to the reader', async () => {
    const na = await request(app)
      .get(`/api/agents/006/sca/${POLICY}/checks?result=not_applicable`)
      .set(as(t1))
      .expect(200);
    expect(na.body.data.total).toBe(10);
    expect(
      na.body.data.items.every(
        (c: { result: string; reason: string }) => c.result === 'not_applicable' && c.reason,
      ),
    ).toBe(true);
    expect(sca.lastQuery).toMatchObject({ result: 'not_applicable' });

    const found = await request(app)
      .get(`/api/agents/006/sca/${POLICY}/checks?search=ssh&result=`)
      .set(as(t1))
      .expect(200);
    expect(found.body.data.items.map((c: { id: number }) => c.id)).toEqual([104]);
    expect(sca.lastQuery).toEqual({ limit: 50, offset: 0, search: 'ssh' });
  });

  it('opens one check by id, wherever it is in the list', async () => {
    const res = await request(app)
      .get(`/api/agents/006/sca/${POLICY}/checks?id=129&limit=20`)
      .set(as(t1))
      .expect(200);
    expect(res.body.data.items.map((c: { id: number }) => c.id)).toEqual([129]);
    expect(sca.lastQuery).toMatchObject({ id: 129 });
    const none = await request(app)
      .get(`/api/agents/006/sca/${POLICY}/checks?id=5`)
      .set(as(t1))
      .expect(200);
    expect(none.body.data).toMatchObject({ items: [], total: 0 });
  });

  it('refuses a bad policy id, result, search or paging before reaching Wazuh', async () => {
    const bad = [
      [`/api/agents/006/sca/${encodeURIComponent('a b')}/checks`, 'policy with a space'],
      [`/api/agents/006/sca/${'x'.repeat(65)}/checks`, 'policy too long'],
      [`/api/agents/006/sca/${POLICY}/checks?result=bogus`, 'unknown result'],
      [`/api/agents/006/sca/${POLICY}/checks?result=not%20applicable`, 'spaced result'],
      [`/api/agents/006/sca/${POLICY}/checks?limit=101`, 'limit over the cap'],
      [`/api/agents/006/sca/${POLICY}/checks?limit=0`, 'limit zero'],
      [`/api/agents/006/sca/${POLICY}/checks?offset=-1`, 'negative offset'],
      [`/api/agents/006/sca/${POLICY}/checks?search=-ssh`, 'leading hyphen'],
      [`/api/agents/006/sca/${POLICY}/checks?search=a%3Bb`, 'odd characters'],
      ['/api/agents/abc/sca', 'agent id'],
    ] as const;
    for (const [url, why] of bad) {
      expect((await request(app).get(url).set(as(t1))).status, why).toBe(400);
    }
    expect(sca.lastQuery).toBeNull();
  });

  it('answers 404 for an unknown agent, and for a policy the agent does not have', async () => {
    const agent = await request(app).get('/api/agents/999/sca').set(as(t1));
    expect(agent.status).toBe(404);
    expect(agent.body.error?.code ?? agent.body.code).toBe('AGENT_NOT_FOUND');
    expect(
      (await request(app).get(`/api/agents/999/sca/${POLICY}/checks`).set(as(t1))).status,
    ).toBe(404);

    const policy = await request(app).get('/api/agents/006/sca/cis_missing/checks').set(as(t1));
    expect(policy.status).toBe(404);
    expect(JSON.stringify(policy.body)).toContain('SCA_POLICY_NOT_FOUND');
  });

  it('gives an empty page for a policy with no checks, not a 404', async () => {
    const res = await request(app)
      .get('/api/agents/006/sca/cis_other/checks')
      .set(as(t1))
      .expect(200);
    expect(res.body.data).toMatchObject({ items: [], total: 0 });
  });

  it('shows an agent with no SCA data yet as an empty list', async () => {
    const res = await request(app).get('/api/agents/005/sca').set(as(t1)).expect(200);
    expect(res.body.data).toEqual([]);
  });

  it('answers 503 when the manager is down', async () => {
    sca.down = true;
    expect((await request(app).get('/api/agents/006/sca').set(as(t1))).status).toBe(503);
  });

  it('has no write route: Wazuh cannot start an SCA scan', async () => {
    for (const method of ['post', 'put', 'delete'] as const) {
      expect(
        (await request(app)[method]('/api/agents/006/sca').set(as(admin))).status,
        method,
      ).toBe(404);
    }
  });

  it('gives the score history without asking Wazuh', async () => {
    const url = `/api/agents/006/sca/${POLICY}/history`;
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000);
    const save = (days: number, score: number) =>
      new PostgresScaScoreRepository(AppDataSource).save(
        '006',
        [
          {
            policyId: POLICY,
            policyName: 'CIS',
            passed: score,
            failed: 100 - score,
            notApplicable: 0,
            total: 100,
            score,
            lastScanAt: daysAgo(days),
          },
        ],
        daysAgo(days),
      );
    await save(200, 40);
    await save(60, 50);
    await save(1, 60);
    const scores = async (query: string) => {
      const res = await request(app)
        .get(url + query)
        .set(as(t1))
        .expect(200);
      return res.body.data.points.map((p: { score: number }) => p.score);
    };
    expect(await scores('?days=30')).toEqual([50, 60]);
    expect(await scores('')).toEqual([40, 50, 60]);
    expect(await scores('?days=365')).toEqual([40, 50, 60]);

    await request(app).get(url).expect(401);
    await request(app).get(`${url}?days=7`).set(as(t1)).expect(400);
    const none = await request(app).get('/api/agents/999/sca/none/history').set(as(t1)).expect(200);
    expect(none.body.data).toEqual({ points: [], checkedAt: null });
  });
});
