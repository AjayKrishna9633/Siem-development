import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { container } from '../../src/infrastructure/di/container.ts';
import TYPES from '../../src/domain/constants/types.ts';
import { FakeAgentManager, makeAgent } from '../helpers/fake-agent-manager.ts';
import {
  FakeAgentInventory,
  makeAgentData,
  makeOs,
  makePackage,
  makeProcess,
} from '../helpers/fake-agent-inventory.ts';
import type { ISignedInUser } from '../helpers/users.ts';

// Bound before the app is imported, so DI keeps these instead of the real Wazuh adapters (and the
// inventory cache, which has its own unit tests).
const manager = new FakeAgentManager();
const inventory = new FakeAgentInventory();
container.bind(TYPES.AgentManager).toConstantValue(manager);
container.bind(TYPES.AgentInventory).toConstantValue(inventory);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

// Validation errors list each problem under data, with the field it was found in.
const messages = (res: { body: { data: { message: string }[] } }): string =>
  res.body.data.map((issue) => issue.message).join(' | ');

const PACKAGES = Array.from({ length: 120 }, (_, i) =>
  makePackage(`pkg-${String(i).padStart(3, '0')}`),
);

describe('agent detail API', () => {
  let admin: ISignedInUser;
  let t1: ISignedInUser;
  let t2: ISignedInUser;
  let heavy: ISignedInUser;

  const get = (user: ISignedInUser, path: string) =>
    request(app).get(`/api/agents${path}`).set(as(user));

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 't1@example.com', 't1_analyst');
    t2 = await addActiveUser(app, admin, 't2@example.com', 't2_analyst');
    heavy = await addActiveUser(app, admin, 'heavy@example.com', 't1_analyst');
  });
  afterAll(closeDatabase);

  beforeEach(() => {
    manager.reset();
    inventory.reset();
    manager.agents = [makeAgent({ wazuhId: '001', name: 'lab-ubuntu-01' })];
    inventory.agents.set('001', makeAgentData({ packages: PACKAGES }));
  });

  describe('access', () => {
    it('requires sign-in', async () => {
      await request(app).get('/api/agents/001').expect(401);
      await request(app).get('/api/agents/001/inventory/hardware').expect(401);
      expect(manager.calls).toEqual([]);
      expect(inventory.calls).toEqual([]);
    });

    it.each(['t1', 't2', 'admin'])(
      'lets %s see an agent and its inventory (agents.view)',
      async (who) => {
        const user = who === 't1' ? t1 : who === 't2' ? t2 : admin;
        await get(user, '/001').expect(200);
        await get(user, '/001/inventory/processes').expect(200);
      },
    );

    it('records nothing in the audit log: viewing changes nothing', async () => {
      await get(admin, '/001').expect(200);
      await get(admin, '/001/inventory/packages').expect(200);
      const rows = (await AppDataSource.query(
        `SELECT action FROM audit_logs WHERE category = 'agents'`,
      )) as { action: string }[];
      expect(rows).toEqual([]);
    });
  });

  describe('GET /api/agents/:id', () => {
    it('returns the agent', async () => {
      const res = await get(admin, '/001').expect(200);
      expect(res.body.data).toMatchObject({
        wazuhId: '001',
        name: 'lab-ubuntu-01',
        status: 'active',
        groups: ['default'],
      });
      expect(manager.calls).toEqual([{ method: 'getAgentsById', wazuhIds: ['001'] }]);
    });

    it('answers 404 AGENT_NOT_FOUND for an agent Wazuh does not have', async () => {
      const res = await get(admin, '/042').expect(404);
      expect(res.body.code).toBe('AGENT_NOT_FOUND');
    });

    it.each(['abc', '01', '1;2', '123456789'])(
      'answers 400 for the id %s without asking Wazuh',
      async (id) => {
        const res = await get(admin, `/${encodeURIComponent(id)}`).expect(400);
        expect(messages(res)).toContain('Not a valid agent id');
        expect(manager.calls).toEqual([]);
      },
    );

    it('still serves the fixed paths next to it', async () => {
      const res = await get(admin, '/groups').expect(200);
      expect(res.body.data).toEqual(['default', 'windows-servers']);
      await get(admin, '/enrollment-links').expect(200);
    });
  });

  describe('GET /api/agents/:id/inventory/:section', () => {
    it('returns hardware with dates as ISO strings', async () => {
      const res = await get(t1, '/001/inventory/hardware').expect(200);
      expect(res.body.data).toMatchObject({
        cpuName: 'Intel(R) Core(TM) i5-1235U',
        cpuCores: 12,
        ramTotalBytes: 16_000_000_000,
        scannedAt: '2026-11-30T07:03:10.000Z',
      });
    });

    it('returns the OS and the network', async () => {
      const os = await get(t1, '/001/inventory/os').expect(200);
      expect(os.body.data).toMatchObject({ family: 'linux', name: 'Ubuntu' });
      const network = await get(t1, '/001/inventory/network').expect(200);
      expect(network.body.data).toEqual({ interfaces: [], truncated: false });
    });

    it('pages a list and says which page it is', async () => {
      const first = await get(t1, '/001/inventory/packages').expect(200);
      expect(first.body.data).toMatchObject({ total: 120, limit: 50, offset: 0 });
      expect(first.body.data.items).toHaveLength(50);

      const last = await get(t1, '/001/inventory/packages?limit=50&offset=100').expect(200);
      expect(last.body.data).toMatchObject({ total: 120, limit: 50, offset: 100 });
      expect(last.body.data.items.map((p: { name: string }) => p.name)).toEqual(
        PACKAGES.slice(100).map((p) => p.name),
      );
      expect(inventory.calls.at(-1)?.query).toEqual({ limit: 50, offset: 100 });
    });

    it('passes the search on, trimmed', async () => {
      const res = await get(t1, '/001/inventory/packages?search=%20%20pkg-11%20').expect(200);
      expect(res.body.data.total).toBe(10);
      expect(inventory.calls.at(-1)?.query).toEqual({ limit: 50, offset: 0, search: 'pkg-11' });
    });

    it('ignores an empty search', async () => {
      await get(t1, '/001/inventory/packages?search=%20').expect(200);
      expect(inventory.calls.at(-1)?.query).toEqual({ limit: 50, offset: 0 });
    });

    it.each([
      ['C:\\Program Files\\Wazuh', 'C%3A%5CProgram%20Files%5CWazuh'],
      ['/usr/lib/python3', '%2Fusr%2Flib%2Fpython3'],
      ['libssl3 (3.0)', 'libssl3%20(3.0)'],
      ['café', 'caf%C3%A9'],
      ['lib-dev', 'lib-dev'],
    ])('accepts the search %s', async (text, encoded) => {
      await get(t1, `/001/inventory/packages?search=${encoded}`).expect(200);
      expect(inventory.calls.at(-1)?.query?.search).toBe(text);
    });

    it.each([
      ['a;b', 'Search may use'],
      ['a&b', 'Search may use'],
      ['*', 'Search may use'],
      ['a|b', 'Search may use'],
      ['^x', 'Search may use'],
      ['100%', 'Search may use'],
      ['a\nb', 'Search may use'],
      ['x'.repeat(101), 'Search may use'],
      ['-lib', "can't start with a hyphen"],
    ])('rejects the search %j with 400 before asking Wazuh', async (text, message) => {
      const res = await get(
        t1,
        `/001/inventory/packages?search=${encodeURIComponent(text)}`,
      ).expect(400);
      expect(messages(res)).toContain(message);
      expect(inventory.calls).toEqual([]);
    });

    it.each(['limit=0', 'limit=101', 'limit=abc', 'limit=1.5', 'offset=-1', 'offset=2000000'])(
      'rejects %s with 400',
      async (query) => {
        await get(t1, `/001/inventory/packages?${query}`).expect(400);
        expect(inventory.calls).toEqual([]);
      },
    );

    it("gives the process parser the agent's OS family, for its memory units", async () => {
      inventory.agents.set(
        '002',
        makeAgentData({
          os: makeOs({ family: 'windows', name: 'Microsoft Windows 11 Pro' }),
          processes: [makeProcess(4, 'System')],
        }),
      );
      const res = await get(t1, '/002/inventory/processes').expect(200);
      expect(res.body.data.items[0]).toMatchObject({
        pid: 4,
        name: 'System',
        startedAt: '2026-11-30T06:00:00.000Z',
      });
      expect(inventory.calls.map((c) => [c.method, c.family])).toEqual([
        ['getOs', undefined],
        ['listProcesses', 'windows'],
      ]);
    });

    it('returns empty results for an agent that has never connected', async () => {
      inventory.neverConnected.add('003');
      expect((await get(t1, '/003/inventory/hardware').expect(200)).body.data).toBeNull();
      expect((await get(t1, '/003/inventory/os').expect(200)).body.data).toBeNull();
      expect((await get(t1, '/003/inventory/packages').expect(200)).body.data).toEqual({
        items: [],
        total: 0,
        limit: 50,
        offset: 0,
      });
      const processes = await get(t1, '/003/inventory/processes').expect(200);
      expect(processes.body.data.total).toBe(0);
      expect(inventory.calls.at(-1)?.family).toBe('unknown');
    });

    it('answers 404 for an unknown agent', async () => {
      const res = await get(t1, '/042/inventory/ports').expect(404);
      expect(res.body.code).toBe('AGENT_NOT_FOUND');
    });

    it('answers 400 for a section that does not exist', async () => {
      const res = await get(t1, '/001/inventory/users').expect(400);
      expect(messages(res)).toContain('Choose hardware, os, network');
      expect(inventory.calls).toEqual([]);
    });
  });

  describe('when Wazuh is unreachable', () => {
    it('answers 503 AGENT_MANAGER_UNAVAILABLE, with no stack trace', async () => {
      manager.down = true;
      inventory.down = true;
      for (const path of ['/001', '/001/inventory/os', '/001/inventory/packages']) {
        const res = await get(t1, path);
        expect(res.status).toBe(503);
        expect(res.body.code).toBe('AGENT_MANAGER_UNAVAILABLE');
        expect(JSON.stringify(res.body)).not.toMatch(/at \w+ \(|\.ts:\d+/);
      }
    });
  });

  it('allows 120 detail requests a minute per user', async () => {
    for (let i = 0; i < 120; i++) await get(heavy, '/001/inventory/hardware').expect(200);
    const res = await get(heavy, '/001').expect(429);
    expect(res.body.message).toBe('Too many inventory requests. Wait a minute and try again');
    // Someone else's budget is untouched.
    await get(t1, '/001').expect(200);
  });
});
