import { readFileSync } from 'node:fs';
import pg from 'pg';
import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { container } from '../../src/infrastructure/di/container.ts';
import TYPES from '../../src/domain/constants/types.ts';
import type { IFimWatchedPath } from '../../src/domain/types/agent-fim.types.ts';
import { FakeAgentFim } from '../helpers/fake-agent-fim.ts';
import {
  FakeAgentInventory,
  makeAgentData,
  makeOs,
  makePackage,
} from '../helpers/fake-agent-inventory.ts';
import type { ISignedInUser } from '../helpers/users.ts';

// Bound before the app is imported, so DI keeps these instead of the real Wazuh adapters. The
// stored changes are real: two lab alerts in Postgres.
const fim = new FakeAgentFim();
const inventory = new FakeAgentInventory();
container.bind(TYPES.AgentFim).toConstantValue(fim);
container.bind(TYPES.AgentInventory).toConstantValue(inventory);

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { PostgresEventSink } = await import('../../src/ingest/event-sink.ts');
const { parseAlertLine } = await import('../../src/ingest/alert-parser.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

// /etc/crontab changed on both lab agents; the Rocky one had no diff program at the time, so its
// change came without the changed lines (the agent logged 6714).
const ALERTS = readFileSync(
  new URL('../fixtures/wazuh-alerts/fim-diff-missing.jsonl', import.meta.url),
  'utf8',
)
  .split('\n')
  .map((l) => l.replace(/\r$/, ''))
  .filter(Boolean);

// The lab agents' live settings: without auditd, the whodata paths run in real time.
const FALLBACK: IFimWatchedPath[] = (
  JSON.parse(
    readFileSync(
      new URL('../fixtures/wazuh-syscheck/linux-rpm-config-whodata-fallback.json', import.meta.url),
      'utf8',
    ),
  ) as { data: { syscheck: { directories: { dir: string; opts: string[] }[] } } }
).data.syscheck.directories.map((d) => ({ path: d.dir, options: d.opts }));
const WHODATA = FALLBACK.map((entry) => ({
  ...entry,
  options: entry.options.map((o) => (o === 'realtime' ? 'check_whodata' : o)),
}));

const capabilities = (user: ISignedInUser, id: string) =>
  request(app).get(`/api/agents/${id}/fim/capabilities`).set(as(user));

describe('agent FIM capabilities API', () => {
  let admin: ISignedInUser;
  let t1: ISignedInUser;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');
    const rows = ALERTS.map((line, i) => {
      const parsed = parseAlertLine(line);
      if (!parsed.ok) throw new Error(parsed.reason);
      return { ...parsed.row, eventTime: new Date(Date.now() - (i + 1) * 60_000) };
    });
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    await new PostgresEventSink(pool).write(rows, {
      file: '2026/Dec/ossec-alerts-11.json',
      offset: 1,
    });
    await pool.end();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  beforeEach(() => {
    fim.reset();
    inventory.reset();
    const withDiffutils = makeAgentData({ packages: [makePackage('diffutils')] });
    // 001 Ubuntu: auditd runs and diffs arrived.
    fim.files.set('001', []);
    fim.watched.set('001', WHODATA);
    inventory.agents.set('001', withDiffutils);
    // 002 Rocky: no auditd, and its last config change came without the changed lines, although
    // diffutils is installed (the change beats the package list).
    fim.files.set('002', []);
    fim.watched.set('002', FALLBACK);
    inventory.agents.set('002', makeAgentData({ ...withDiffutils, os: makeOs({ name: 'Rocky' }) }));
    // 003 registered, never connected.
    fim.neverConnected.add('003');
    inventory.neverConnected.add('003');
    // 004 connected, no config change yet, and no diffutils.
    fim.files.set('004', []);
    fim.watched.set('004', WHODATA);
    inventory.agents.set('004', makeAgentData({ packages: [makePackage('diffstat')] }));
    // 005 Windows: no diffutils, which it doesn't need.
    fim.files.set('005', []);
    inventory.agents.set('005', makeAgentData({ os: makeOs({ family: 'windows' }) }));
  });

  it('reports whodata and diffs that work, to every role', async () => {
    const res = await capabilities(t1, '001').expect(200);
    expect(res.body.data).toEqual({ whodata: 'active', diff: 'ok', diffFailure: null });
    expect((await request(app).get('/api/agents/001/fim/capabilities')).status).toBe(401);
  });

  it('reports whodata switched to real time, and the change whose diff failed', async () => {
    const res = await capabilities(t1, '002').expect(200);
    expect(res.body.data).toMatchObject({
      whodata: 'fallback',
      diff: 'failing',
      diffFailure: { path: '/etc/crontab', eventTime: expect.any(String) },
    });
  });

  it('falls back to the package list when no config file has changed yet', async () => {
    const res = await capabilities(admin, '004').expect(200);
    expect(res.body.data).toEqual({ whodata: 'active', diff: 'not-installed', diffFailure: null });
    // The search is free text; only the exact name counts (diffstat isn't diffutils).
    expect(inventory.calls.find((c) => c.method === 'listPackages')?.query).toMatchObject({
      search: 'diffutils',
    });
  });

  it("knows nothing about an agent that hasn't connected, and never warns on Windows", async () => {
    expect((await capabilities(t1, '003').expect(200)).body.data).toEqual({
      whodata: 'unknown',
      diff: 'unknown',
      diffFailure: null,
    });
    expect((await capabilities(t1, '005').expect(200)).body.data).toMatchObject({ diff: 'ok' });
    expect(inventory.calls.some((c) => c.method === 'listPackages' && c.wazuhId === '005')).toBe(
      false,
    );
  });

  it('answers 404 for an unknown agent and 503 when Wazuh is down', async () => {
    expect((await capabilities(t1, '999')).status).toBe(404);
    fim.down = true;
    expect((await capabilities(t1, '001')).status).toBe(503);
  });
});
