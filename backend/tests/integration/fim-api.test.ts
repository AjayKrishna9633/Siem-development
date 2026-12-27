import { readFileSync } from 'node:fs';
import pg from 'pg';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import app from '../../src/app.ts';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { PostgresEventSink } from '../../src/ingest/event-sink.ts';
import { parseAlertLine } from '../../src/ingest/alert-parser.ts';
import {
  FIM_CHANGE,
  FIM_PATH,
  FIM_PREDICATE,
} from '../../src/infrastructure/database/queries/fim-change.query.ts';
import { FIM_CHANGE_EXPRESSION } from '../../src/infrastructure/database/migrations/1794873600000-AddFimChangeTypeIndex.ts';
import {
  FIM_PATH_EXPRESSION,
  FIM_PREDICATE as MIGRATION_PREDICATE,
} from '../../src/infrastructure/database/migrations/1794787200000-AddFimChangeIndexes.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { addActiveUser, setupFirstAdmin, type ISignedInUser } from '../helpers/users.ts';
import type { IEventRow } from '../../src/ingest/ingest.types.ts';

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const MINUTE = 60_000;
const NOW = Date.now();

interface IChangeDto {
  id: string;
  time: string;
  agent: { id: string; name: string };
  path: string;
  change: string;
  changedAttributes: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  diff: { kind: string; text?: string } | null;
  rule: { id: string; level: number };
}

const lines = (file: string) =>
  readFileSync(new URL(`../fixtures/wazuh-alerts/${file}`, import.meta.url), 'utf8')
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean);

const row = (
  line: string,
  minutesAgo: number,
  overrides: Record<string, unknown> = {},
): IEventRow => {
  const json = { ...(JSON.parse(line) as Record<string, unknown>), ...overrides };
  const parsed = parseAlertLine(JSON.stringify(json));
  if (!parsed.ok) throw new Error(parsed.reason);
  return { ...parsed.row, eventTime: new Date(NOW - minutesAgo * MINUTE) };
};

const withPath = (line: string, path: string, id: string) => {
  const json = JSON.parse(line) as { syscheck: Record<string, unknown> };
  return { id, syscheck: { ...json.syscheck, path } };
};

const list = (user: ISignedInUser, query = '') =>
  request(app)
    .get(`/api/fim/changes${query ? `?${query}` : ''}`)
    .set(as(user));

const changes = async (user: ISignedInUser, query = ''): Promise<IChangeDto[]> => {
  const res = await list(user, query);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { data: { items: IChangeDto[] } }).data.items;
};

describe('FIM changes API', () => {
  let admin: ISignedInUser;
  let t1: ISignedInUser;
  let nonFimId: string;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');

    const fim = lines('fim-linux.jsonl');
    const [modified] = fim;
    if (!modified) throw new Error('no fixtures');
    const rows = [
      // The 8 real FIM alerts, a minute apart, newest last in the file.
      ...fim.map((line, i) => row(line, fim.length - i)),
      // A sibling folder that must not match "under /etc/siemple-fim-diff", and a path with
      // LIKE wildcards in it.
      row(modified, 20, withPath(modified, '/etc/siemple-fim-diffx/other.conf', 'sib.1')),
      row(modified, 21, withPath(modified, '/opt/app_1%/x.conf', 'wild.1')),
      // Some events that aren't FIM changes.
      ...lines('linux.jsonl')
        .filter((l) => !l.includes('"syscheck"'))
        .slice(0, 5)
        .map((line, i) => row(line, 30 + i)),
    ];
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 1 });
    await new PostgresEventSink(pool).write(rows, {
      file: '2026/Dec/ossec-alerts-08.json',
      offset: 1,
    });
    await pool.end();
    const [other] = await AppDataSource.query<{ id: string }[]>(
      `SELECT id::text AS id FROM security_events WHERE NOT ${FIM_PREDICATE} LIMIT 1`,
    );
    nonFimId = other?.id ?? '';
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('lists only file changes, newest first, to every role', async () => {
    const items = await changes(t1, 'limit=200');
    expect(items).toHaveLength(10);
    const times = items.map((c) => c.time);
    expect([...times].sort().reverse()).toEqual(times);
    expect(items[0]?.path).toBe('/etc/siemple-fim-wd/watched.txt');
    expect((await request(app).get('/api/fim/changes')).status).toBe(401);
  });

  describe("when the Wazuh manager's clock is ahead of the API's", () => {
    afterEach(() => vi.useRealTimers());

    it('still lists the newest rows', async () => {
      const newest = (await changes(admin, 'limit=1'))[0];
      vi.useFakeTimers({ toFake: ['Date'], now: NOW - 10 * MINUTE });
      expect((await changes(admin, 'limit=1'))[0]).toEqual(newest);
    });
  });

  it('returns what changed, before and after', async () => {
    const [owner] = (await changes(admin, 'path=/etc/siemple-fim-diff/app.conf')).filter((c) =>
      c.changedAttributes.includes('uid'),
    );
    expect(owner).toMatchObject({
      agent: { id: '001', name: 'inv-ubuntu' },
      change: 'modified',
      before: { uid: '0', user: 'root', gid: '0', group: 'root' },
      after: { uid: '65534', user: 'nobody', group: 'nogroup', permissions: 'rw-------' },
      diff: { kind: 'metadata-only' },
      rule: { id: '550', level: 7 },
    });
  });

  it('filters by change type, exact path and folder', async () => {
    expect((await changes(admin, 'change=added')).map((c) => c.path)).toEqual([
      '/etc/siemple-fim-diff/added.conf',
    ]);
    expect((await changes(admin, 'change=deleted')).map((c) => c.change)).toEqual(['deleted']);
    expect(await changes(admin, 'path=/etc/ssh/sshd_config')).toHaveLength(1);

    // "Under a folder", given without its trailing slash: not the sibling /etc/siemple-fim-diffx.
    const under = await changes(admin, 'folder=/etc/siemple-fim-diff&limit=200');
    expect(under).toHaveLength(6);
    expect(under.every((c) => c.path.startsWith('/etc/siemple-fim-diff/'))).toBe(true);
    // LIKE wildcards in a folder are taken literally.
    expect(
      (await changes(admin, `folder=${encodeURIComponent('/opt/app_1%')}`)).map((c) => c.path),
    ).toEqual(['/opt/app_1%/x.conf']);
    expect(await changes(admin, `folder=${encodeURIComponent('/opt/app')}`)).toEqual([]);
    expect(await changes(admin, 'agentId=002')).toEqual([]);
  });

  it('pages through a folder the same whichever way it is read', async () => {
    // With a page of 2, the newest changes hold a page of this folder, so it is walked newest
    // first; the sibling folder has one change, so it is read through the path index.
    const all = await changes(admin, 'limit=200');
    const expected = all.filter((c) => c.path.startsWith('/etc/siemple-fim-diff/'));
    expect(expected.length).toBeGreaterThan(2);
    const seen: IChangeDto[] = [];
    let cursor: string | null = null;
    do {
      const res = await list(
        admin,
        `folder=/etc/siemple-fim-diff&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      );
      const page = res.body.data as { items: IChangeDto[]; nextCursor: string | null };
      seen.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen.map((c) => c.id)).toEqual(expected.map((c) => c.id));
    expect(
      (await changes(admin, 'folder=/etc/siemple-fim-diffx&limit=2')).map((c) => c.path),
    ).toEqual(['/etc/siemple-fim-diffx/other.conf']);
    // A change type together with a folder or a path.
    expect(
      (await changes(admin, 'folder=/etc/siemple-fim-diff&change=deleted&limit=2')).every(
        (c) => c.change === 'deleted' && c.path.startsWith('/etc/siemple-fim-diff/'),
      ),
    ).toBe(true);
  });

  it('pages through every change once', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const res = await list(admin, `limit=3${cursor ? `&cursor=${cursor}` : ''}`);
      const body = res.body as { data: { items: IChangeDto[]; nextCursor: string | null } };
      seen.push(...body.data.items.map((c) => c.id));
      cursor = body.data.nextCursor;
    } while (cursor);
    expect(seen).toHaveLength(10);
    expect(new Set(seen).size).toBe(10);
  });

  it('rejects bad filters with 400', async () => {
    for (const query of [
      'change=renamed',
      'path=etc/passwd',
      `path=${encodeURIComponent('/etc/x\u0001y')}`,
      'path=/etc/hosts&folder=/etc',
      'agentId=abc',
      'limit=500',
    ]) {
      expect((await list(admin, query)).status, query).toBe(400);
    }
  });

  it('returns one change with the raw alert, and 404 for an event that is not a file change', async () => {
    const [diffed] = await changes(admin, 'path=/etc/ssh/sshd_config');
    const res = await request(app).get(`/api/fim/changes/${diffed?.id}`).set(as(t1)).expect(200);
    expect(res.body.data.diff).toEqual({
      kind: 'diff',
      text: expect.stringContaining('# siemple fim test'),
    });
    expect(res.body.data.raw.syscheck.path).toBe('/etc/ssh/sshd_config');
    expect((await request(app).get(`/api/fim/changes/${nonFimId}`).set(as(admin))).status).toBe(
      404,
    );
    expect((await request(app).get('/api/fim/changes/abc').set(as(admin))).status).toBe(400);
  });

  it('queries with the expressions the partial indexes were built on, and uses them', async () => {
    expect(FIM_PREDICATE).toBe(MIGRATION_PREDICATE);
    expect(FIM_PATH).toBe(FIM_PATH_EXPRESSION);
    expect(FIM_CHANGE).toBe(FIM_CHANGE_EXPRESSION);
    const runner = AppDataSource.createQueryRunner();
    try {
      await runner.startTransaction();
      await runner.query('SET LOCAL enable_seqscan = off');
      const plan = async (sql: string) =>
        ((await runner.query(`EXPLAIN ${sql}`)) as { 'QUERY PLAN': string }[])
          .map((p) => p['QUERY PLAN'])
          .join('\n');
      const range = `event_time >= now() - interval '1 day' AND event_time <= now()`;
      // A path lookup uses the path index ...
      expect(
        await plan(
          `SELECT count(*) FROM security_events WHERE ${FIM_PREDICATE} AND ${range}
            AND ${FIM_PATH} = '/etc/ssh/sshd_config'`,
        ),
      ).toMatch(/security_events_p\d{8}_expr_event_time_idx/);
      // ... and the newest-first list the FIM-only time index (idx1: the second index on those
      // columns, after the all-events one).
      expect(
        await plan(
          `SELECT id FROM security_events WHERE ${FIM_PREDICATE} AND ${range}
            ORDER BY event_time DESC, id DESC LIMIT 51`,
        ),
      ).toMatch(/security_events_p\d{8}_event_time_id_idx1/);
      // ... and a change type, the change-type index, already in time order (no sort).
      const byType = await plan(
        `SELECT id FROM security_events WHERE ${FIM_PREDICATE} AND ${range}
          AND ${FIM_CHANGE} = 'deleted' ORDER BY event_time DESC, id DESC LIMIT 51`,
      );
      expect(byType).toMatch(/security_events_p\d{8}_expr_event_time_id_idx/);
      expect(byType).not.toMatch(/Sort/);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
