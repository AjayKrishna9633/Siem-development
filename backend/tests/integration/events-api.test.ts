import { readFileSync } from 'node:fs';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import app from '../../src/app.ts';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { PostgresEventSink } from '../../src/ingest/event-sink.ts';
import { parseAlertLine } from '../../src/ingest/alert-parser.ts';
import { EVENT_SEARCH_TEXT } from '../../src/infrastructure/database/queries/security-event.query.ts';
import { EVENT_SEARCH_TEXT_V1 } from '../../src/infrastructure/database/migrations/1794700800000-AddSecurityEventSearch.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { addActiveUser, setupFirstAdmin, type ISignedInUser } from '../helpers/users.ts';
import type { IEventRow } from '../../src/ingest/ingest.types.ts';

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const MINUTE = 60_000;
const NOW = Date.now();

interface IEventDto {
  id: string;
  time: string;
  rule: {
    id: string;
    level: number;
    description: string | null;
    groups: string[];
    mitre: { ids: string[]; tactics: string[] };
  };
  agent: { id: string; name: string; ip: string | null };
  srcIp: string | null;
  srcUser: string | null;
}

// The 36 fixture alerts, a minute apart over the last 36 minutes, plus one from 3 days ago.
const rows = (): IEventRow[] => {
  const lines = readFileSync(
    new URL('../fixtures/wazuh-alerts/linux.jsonl', import.meta.url),
    'utf8',
  )
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean);
  const parsed = lines.map((line, n) => {
    const r = parseAlertLine(line);
    if (!r.ok) throw new Error(r.reason);
    return { ...r.row, eventTime: new Date(NOW - (n + 1) * MINUTE) };
  });
  const [first] = parsed;
  if (!first) throw new Error('no fixtures');
  return [...parsed, { ...first, alertId: 'old.1', eventTime: new Date(NOW - 3 * 1440 * MINUTE) }];
};

const list = (user: ISignedInUser, query = '') =>
  request(app)
    .get(`/api/events${query ? `?${query}` : ''}`)
    .set(as(user));

const items = async (user: ISignedInUser, query = ''): Promise<IEventDto[]> => {
  const res = await list(user, query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { items: IEventDto[] } }).data.items;
};

describe('events API', () => {
  let admin: ISignedInUser;
  let t1: ISignedInUser;
  let t2: ISignedInUser;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');
    t2 = await addActiveUser(app, admin, 'tier2@example.com', 't2_analyst');
    // Stored the way the ingest service stores them.
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    await new PostgresEventSink(pool).write(rows(), {
      file: '2026/Dec/ossec-alerts-05.json',
      offset: 1,
    });
    await pool.end();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('lets every role read events, and nobody signed out', async () => {
    for (const user of [admin, t1, t2]) expect((await items(user)).length).toBe(36);
    expect((await request(app).get('/api/events')).status).toBe(401);
  });

  it('lists the last 24 hours, newest first, unless asked for more', async () => {
    const recent = await items(admin, 'limit=200');
    expect(recent).toHaveLength(36);
    const times = recent.map((e) => e.time);
    expect([...times].sort().reverse()).toEqual(times);
    const from = new Date(NOW - 4 * 1440 * MINUTE).toISOString();
    expect(await items(admin, `limit=200&from=${from}`)).toHaveLength(37);
  });

  it('pages through everything once, in order', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await list(admin, `limit=7${cursor ? `&cursor=${cursor}` : ''}`);
      const body = res.body as { data: { items: IEventDto[]; nextCursor: string | null } };
      seen.push(...body.data.items.map((e) => e.id));
      cursor = body.data.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(36);
    expect(new Set(seen).size).toBe(36);
  });

  it('orders events at the same moment by id as numbers, and pages through them once', async () => {
    // Twelve events in one millisecond on their own agent, so ids cross from one digit count to
    // the next: sorted as text, "9" would come before "12".
    const [template] = rows();
    if (!template) throw new Error('no fixtures');
    const sameMoment = new Date(NOW - 2 * MINUTE + 30_000);
    await AppDataSource.query(`SELECT setval('security_events_id_seq', 94)`); // ids 95 to 106
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    await new PostgresEventSink(pool).write(
      Array.from({ length: 12 }, (_, i) => ({
        ...template,
        alertId: `tie.${i}`,
        agentId: '099',
        eventTime: sameMoment,
      })),
      { file: '2026/Dec/ossec-alerts-05.json', offset: 2 },
    );
    await pool.end();

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await list(admin, `agentId=099&limit=5${cursor ? `&cursor=${cursor}` : ''}`);
      const body = res.body as { data: { items: IEventDto[]; nextCursor: string | null } };
      seen.push(...body.data.items.map((e) => e.id));
      cursor = body.data.nextCursor;
    } while (cursor);
    const numeric = seen.map(Number);
    expect(numeric).toHaveLength(12);
    expect(numeric).toEqual([...numeric].sort((a, b) => b - a));
    expect(new Set(numeric).size).toBe(12);
  });

  it('returns the columns lists need', async () => {
    const [brute] = await items(admin, 'ruleId=5712');
    expect(brute).toMatchObject({
      rule: {
        id: '5712',
        level: 10,
        groups: ['syslog', 'sshd', 'authentication_failures'],
        mitre: { ids: ['T1110'], tactics: ['Credential Access'] },
      },
      agent: { id: '001', name: 'inv-ubuntu', ip: '172.22.0.7' },
      srcIp: '127.0.0.1',
      srcUser: 'nobody8',
    });
    expect(brute).not.toHaveProperty('raw');
  });

  it('filters by agent, level, rule, group and MITRE technique', async () => {
    const rocky = await items(admin, 'agentId=002&limit=200');
    expect(rocky.length).toBeGreaterThan(0);
    expect(rocky.every((e) => e.agent.name === 'inv-rocky')).toBe(true);
    expect((await items(admin, 'minLevel=10')).map((e) => e.rule.id)).toEqual(['5712']);
    expect((await items(admin, 'group=sshd')).every((e) => e.rule.groups.includes('sshd'))).toBe(
      true,
    );
    expect((await items(admin, 'mitre=T1110')).map((e) => e.rule.id)).toContain('5712');
    expect(await items(admin, 'ruleId=99999')).toEqual([]);
  });

  it('searches the description, agent, users, source IP and log line, ignoring case', async () => {
    expect((await items(admin, 'q=brute force')).map((e) => e.rule.id)).toEqual(['5712']);
    expect((await items(admin, 'q=NOBODY8')).map((e) => e.rule.id)).toContain('5712');
    expect(
      (await items(admin, 'q=INV-ROCKY&limit=200')).every((e) => e.agent.name === 'inv-rocky'),
    ).toBe(true);
    // From the raw log line only (full_log).
    expect((await items(admin, 'q=Invalid user nobody')).length).toBeGreaterThan(0);
    // LIKE wildcards are searched for literally.
    expect(await items(admin, 'q=%25%25%25')).toEqual([]);
  });

  describe("when the Wazuh manager's clock is ahead of the API's", () => {
    afterEach(() => vi.useRealTimers());

    it('still lists the newest rows', async () => {
      const newest = (await items(admin, 'limit=1'))[0];
      vi.useFakeTimers({ toFake: ['Date'], now: NOW - 10 * MINUTE });
      expect((await items(admin, 'limit=1'))[0]).toEqual(newest);
    });

    it('leaves them out when the range has an earlier end', async () => {
      const to = new Date(NOW - 10 * MINUTE).toISOString();
      const [first] = await items(admin, `limit=1&to=${to}`);
      expect(Date.parse(first?.time ?? '')).toBe(NOW - 10 * MINUTE);
    });
  });

  it('rejects bad filters with 400', async () => {
    const now = new Date(NOW).toISOString();
    for (const query of [
      'q=ab',
      'minLevel=17',
      'agentId=abc',
      'ruleId=12a',
      'group=no spaces',
      'mitre=1110',
      'limit=500',
      'cursor=not-a-cursor',
      `from=${now}&to=${now}`,
      `from=${new Date(NOW - 91 * 1440 * MINUTE).toISOString()}`,
    ]) {
      expect((await list(admin, query)).status, query).toBe(400);
    }
  });

  it('returns one event with the whole Wazuh alert', async () => {
    const [brute] = await items(admin, 'ruleId=5712');
    const res = await request(app).get(`/api/events/${brute?.id}`).set(as(t1)).expect(200);
    expect(res.body.data).toMatchObject({ id: brute?.id, manager: 'wazuh-manager' });
    expect(res.body.data.raw.previous_output).toContain('Invalid user nobody7');
    expect(typeof res.body.data.receivedAt).toBe('string');
  });

  it('answers 404 for an unknown event and 400 for a bad id', async () => {
    expect((await request(app).get('/api/events/999999999').set(as(admin))).status).toBe(404);
    for (const id of ['abc', '0', '-1', '99999999999999999999']) {
      expect((await request(app).get(`/api/events/${id}`).set(as(admin))).status, id).toBe(400);
    }
  });

  it('searches with the expression the trigram index was built on, and uses the index', async () => {
    expect(EVENT_SEARCH_TEXT).toBe(EVENT_SEARCH_TEXT_V1);
    const runner = AppDataSource.createQueryRunner();
    try {
      await runner.startTransaction();
      await runner.query('SET LOCAL enable_seqscan = off');
      const plan = (await runner.query(
        `EXPLAIN SELECT id FROM security_events WHERE ${EVENT_SEARCH_TEXT} ILIKE '%nobody%'`,
      )) as { 'QUERY PLAN': string }[];
      const text = plan.map((p) => p['QUERY PLAN']).join('\n');
      expect(text).toMatch(/Bitmap Index Scan on security_events_p\d{8}_expr_idx/);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
