import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { container } from '../../src/infrastructure/di/container.ts';
import TYPES from '../../src/domain/constants/types.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';
import { FakeAgentFim, makeFimFile } from '../helpers/fake-agent-fim.ts';
import type { ISignedInUser } from '../helpers/users.ts';

// Bound before the app is imported, so DI keeps these instead of the real Wazuh adapters.
const manager = new FakeAgentManager();
const fim = new FakeAgentFim();
container.bind(TYPES.AgentManager).toConstantValue(manager);
container.bind(TYPES.AgentFim).toConstantValue(fim);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase, auditActions } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

const FILES = Array.from({ length: 60 }, (_, i) =>
  makeFimFile(`/etc/conf-${String(i).padStart(2, '0')}`),
);

describe('agent FIM API', () => {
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
    fim.reset();
    manager.reset();
    fim.files.set('001', [...FILES, makeFimFile('/etc/ssh/sshd_config')]);
    fim.scans.set('001', {
      startedAt: '2026-12-08T10:02:56+00:00',
      endedAt: '2026-12-08T10:02:57+00:00',
    });
    fim.inactive.add('002');
    fim.neverConnected.add('003');
    manager.agents = [makeAgent({ wazuhId: '001', name: 'web-01' })];
  });

  it('lists the tracked files to every role, paged', async () => {
    const res = await request(app)
      .get('/api/agents/001/fim?limit=50&offset=50')
      .set(as(t1))
      .expect(200);
    expect(res.body.data).toMatchObject({ total: 61, limit: 50, offset: 50 });
    expect(res.body.data.items).toHaveLength(11);
    expect(res.body.data.items[0]).toMatchObject({
      path: '/etc/conf-50',
      user: 'root',
      permissions: 'rw-r--r--',
    });
    expect((await request(app).get('/api/agents/001/fim')).status).toBe(401);
  });

  it('searches part of a path, or finds one exact file', async () => {
    const search = await request(app).get('/api/agents/001/fim?search=ssh').set(as(t1)).expect(200);
    expect(search.body.data.items.map((f: { path: string }) => f.path)).toEqual([
      '/etc/ssh/sshd_config',
    ]);
    const exact = await request(app)
      .get(`/api/agents/001/fim?file=${encodeURIComponent('/etc/conf-07')}`)
      .set(as(t1))
      .expect(200);
    expect(exact.body.data.total).toBe(1);
    expect(fim.lastQuery).toMatchObject({ file: '/etc/conf-07' });
  });

  it('refuses searches and paths Wazuh would misread', async () => {
    for (const query of [
      'search=-ssh',
      'search=a%3Bb',
      'file=etc%2Fhosts',
      'limit=101',
      'offset=-1',
    ]) {
      expect(
        (await request(app).get(`/api/agents/001/fim?${query}`).set(as(t1))).status,
        query,
      ).toBe(400);
    }
    expect(fim.lastQuery).toBeNull();
  });

  it('shows no files for an agent that never connected, and 404 for an unknown one', async () => {
    fim.files.set('003', []);
    const empty = await request(app).get('/api/agents/003/fim').set(as(t1)).expect(200);
    expect(empty.body.data).toMatchObject({ items: [], total: 0 });
    expect((await request(app).get('/api/agents/999/fim').set(as(t1))).status).toBe(404);
    expect((await request(app).get('/api/agents/abc/fim').set(as(t1))).status).toBe(400);
  });

  it('returns the last scan, or null when there has been none', async () => {
    const res = await request(app).get('/api/agents/001/fim/last-scan').set(as(t1)).expect(200);
    expect(res.body.data).toEqual({
      startedAt: '2026-12-08T10:02:56+00:00',
      endedAt: '2026-12-08T10:02:57+00:00',
    });
    const none = await request(app).get('/api/agents/003/fim/last-scan').set(as(t1)).expect(200);
    expect(none.body.data).toBeNull();
  });

  it('lets only admins start a scan, and audits it', async () => {
    expect((await request(app).post('/api/agents/001/fim/scan').set(as(t1))).status).toBe(403);
    expect(fim.started).toEqual([]);

    const res = await request(app).post('/api/agents/001/fim/scan').set(as(admin)).expect(202);
    expect(res.body.message).toBe('File scan started');
    expect(fim.started).toEqual(['001']);
    expect((await auditActions()).at(-1)).toBe('agent.fim_scan.requested');
    const [entry] = await AppDataSource.query<
      { target_id: string; target_label: string; actor_id: string }[]
    >(
      `SELECT target_id, target_label, actor_id FROM audit_logs
        WHERE action = 'agent.fim_scan.requested' ORDER BY occurred_at DESC LIMIT 1`,
    );
    expect(entry).toMatchObject({ target_id: '001', target_label: 'web-01', actor_id: admin.id });
  });

  it("says when the agent isn't connected, doesn't exist, or Wazuh is down", async () => {
    const notActive = await request(app).post('/api/agents/002/fim/scan').set(as(admin));
    expect(notActive.status).toBe(409);
    expect(notActive.body.message).toMatch(/isn't connected/);
    expect((await request(app).post('/api/agents/999/fim/scan').set(as(admin))).status).toBe(404);
    fim.down = true;
    expect((await request(app).post('/api/agents/001/fim/scan').set(as(admin))).status).toBe(503);
    expect((await request(app).get('/api/agents/001/fim').set(as(t1))).status).toBe(503);
  });

  it('limits Scan now to 6 a minute per user', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) {
      codes.push((await request(app).post('/api/agents/001/fim/scan').set(as(admin))).status);
    }
    // Earlier tests in this file already spent some of this minute's budget.
    expect(codes).toContain(429);
    expect(codes.filter((c) => c === 202).length).toBeLessThanOrEqual(6);
  });
});
