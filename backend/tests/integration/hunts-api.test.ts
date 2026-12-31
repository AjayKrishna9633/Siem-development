import request from 'supertest';
import type { Express } from 'express';
import { EntityManager } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { buildHuntWhere } = await import('../../src/infrastructure/database/queries/hunt.query.ts');
const { PostgresHuntRepository } =
  await import('../../src/infrastructure/database/repositories/hunt.repository.ts');
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;

const DAY = 86_400_000;
const ATTACKER = '203.0.113.7';
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

interface ITestEvent {
  time?: string;
  ruleId?: string;
  level?: number;
  description?: string;
  groups?: string[];
  mitre?: string[];
  agentId?: string;
  srcIp?: string | null;
  srcUser?: string | null;
  dstUser?: string | null;
  location?: string;
  log?: string;
}

let seq = 0;
// Named by its description, which the tests read back.
const event = (description: string, e: ITestEvent = {}) =>
  AppDataSource.query(
    `INSERT INTO security_events
       (event_time, alert_id, rule_id, rule_level, rule_description, rule_groups, mitre_ids,
        agent_id, agent_name, manager_name, decoder, location, src_ip, src_user, dst_user, event)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'host', 'wazuh-manager', 'sshd', $9, $10, $11, $12, $13)`,
    [
      e.time ?? ago(60_000),
      `hunt.${++seq}`,
      e.ruleId ?? '5710',
      e.level ?? 5,
      description,
      e.groups ?? [],
      e.mitre ?? [],
      e.agentId ?? '001',
      e.location ?? 'journald',
      e.srcIp ?? null,
      e.srcUser ?? null,
      e.dstUser ?? null,
      JSON.stringify({ full_log: e.log ?? '' }),
    ],
  );

const EVERYTHING = { field: 'rule_level', op: 'gte', value: 0 };
const search = (user: ISignedInUser, body: object) =>
  request(app)
    .post('/api/hunts/search')
    .set({ Authorization: `Bearer ${user.token}` })
    .send(body);
interface IFound {
  names: string[];
  nextCursor: string | null;
}
const find = async (body: object): Promise<IFound> => {
  const res = await search(hunter, body).expect(200);
  const { items, nextCursor } = res.body.data as {
    items: { rule: { description: string } }[];
    nextCursor: string | null;
  };
  return { names: items.map((i) => i.rule.description), nextCursor };
};
const matching = async (...conditions: object[]) => (await find({ conditions })).names.sort();
const problems = async (body: object) => {
  const res = await search(hunter, body).expect(400);
  return (res.body.data as { field: string; message: string }[]).map((p) => p.field);
};

let admin: ISignedInUser;
// The tests take turns, because the 30 a minute are counted per person.
const hunters: ISignedInUser[] = [];
let hunter: ISignedInUser;
let turn = 0;

describe('POST /api/hunts/search', () => {
  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    await AppDataSource.query(
      `SELECT security_events_ensure_partition((now() AT TIME ZONE 'UTC')::date - n)
         FROM generate_series(-1, 91) n`,
    );
    for (let i = 0; i < 8; i++) {
      hunters.push(await addActiveUser(app, admin, `hunter${i}@example.com`, 't1_analyst'));
    }
  });
  afterAll(closeDatabase);
  beforeEach(async () => {
    await AppDataSource.query('DELETE FROM security_events');
    hunter = hunters[++turn % hunters.length]!;
  });
  afterEach(() => vi.restoreAllMocks());

  describe('conditions', () => {
    beforeEach(async () => {
      await event('ssh', {
        ruleId: '5710',
        level: 5,
        groups: ['sshd', 'authentication_failed'],
        mitre: ['T1110.001'],
        agentId: '001',
        srcIp: ATTACKER,
        srcUser: 'root',
        location: '/var/log/auth.log',
      });
      await event('sudo', {
        ruleId: '5402',
        level: 3,
        groups: ['sudo'],
        mitre: ['T1548.003'],
        agentId: '002',
        srcIp: '198.51.100.4',
        dstUser: 'root',
        location: '/var/ossec/x',
      });
      await event('windows', { ruleId: '60122', level: 12, agentId: '003' });
    });

    it.each([
      ['equals, text', { field: 'src_ip', op: 'equals', value: ATTACKER }, ['ssh']],
      ['equals, level', { field: 'rule_level', op: 'equals', value: 3 }, ['sudo']],
      ['in', { field: 'rule_id', op: 'in', value: ['5710', '60122'] }, ['ssh', 'windows']],
      ['gte', { field: 'rule_level', op: 'gte', value: 5 }, ['ssh', 'windows']],
      ['lte', { field: 'rule_level', op: 'lte', value: 5 }, ['ssh', 'sudo']],
      ['contains, group', { field: 'rule_groups', op: 'contains', value: 'sshd' }, ['ssh']],
      ['contains, technique', { field: 'mitre_ids', op: 'contains', value: 'T1548.003' }, ['sudo']],
      ['starts_with', { field: 'location', op: 'starts_with', value: '/var/log/' }, ['ssh']],
      ['agent', { field: 'agent_id', op: 'equals', value: '003' }, ['windows']],
      ['source user', { field: 'src_user', op: 'equals', value: 'root' }, ['ssh']],
      ['target user', { field: 'dst_user', op: 'equals', value: 'root' }, ['sudo']],
    ])('finds events by %s', async (_, condition, expected) => {
      expect(await matching(condition)).toEqual(expected);
    });

    it('counts an event without the field as not in the list', async () => {
      const others = { field: 'src_ip', op: 'not_in', value: [ATTACKER] };
      expect(await matching(others)).toEqual(['sudo', 'windows']);
    });

    it('returns events without a source IP or user', async () => {
      expect(await matching(EVERYTHING)).toEqual(['ssh', 'sudo', 'windows']);
    });

    it('needs all conditions to match', async () => {
      const root = { field: 'src_user', op: 'equals', value: 'root' };
      expect(await matching(EVERYTHING, root)).toEqual(['ssh']);
      expect(await matching(root, { field: 'agent_id', op: 'equals', value: '002' })).toEqual([]);
    });

    it('takes values as they are, never as SQL', async () => {
      const value = "' OR 1=1; DROP TABLE security_events; --";
      expect(await matching({ field: 'src_user', op: 'equals', value })).toEqual([]);
      expect(await matching(EVERYTHING)).toHaveLength(3);
    });
  });

  describe('text', () => {
    it('adds to the conditions, in any case, with % and _ as themselves', async () => {
      await event('a', { level: 9, log: 'Disk 100% full' });
      await event('b', { level: 3, log: 'disk 100% full' });
      await event('c', { level: 9, log: 'disk 1000 full' });
      const conditions = [{ field: 'rule_level', op: 'gte', value: 5 }];
      expect((await find({ conditions, q: 'DISK 100%' })).names).toEqual(['a']);
      expect((await find({ conditions, q: 'disk_100' })).names).toEqual([]);
    });

    it('uses the search index', async () => {
      // Enough events for the index to be worth it.
      await AppDataSource.query(
        `INSERT INTO security_events (event_time, alert_id, rule_id, rule_level, agent_id, agent_name,
                                      manager_name, decoder, location, event)
         SELECT now(), 'many.' || n, '5710', 5, '001', 'host', 'm', 'sshd', 'journald',
                jsonb_build_object('full_log', md5(n::text))
           FROM generate_series(1, 2000) n`,
      );
      await AppDataSource.query('VACUUM ANALYZE security_events');
      const { sql, params } = buildHuntWhere(
        { from: new Date(ago(DAY)), q: 'nobody', conditions: [EVERYTHING as never] },
        null,
      );
      const plan = await AppDataSource.transaction(async (tx) => {
        await tx.query('SET LOCAL enable_seqscan = off');
        return tx.query<Record<string, string>[]>(
          `EXPLAIN SELECT e.id FROM security_events e ${sql}`,
          params,
        );
      });
      expect(JSON.stringify(plan)).toMatch(/Bitmap Index Scan on security_events_p\d+_expr_idx/);
    });
  });

  describe('time range', () => {
    it('is the last 7 days unless asked otherwise', async () => {
      await event('new', { time: ago(6.9 * DAY) });
      await event('old', { time: ago(7.1 * DAY) });
      expect(await matching(EVERYTHING)).toEqual(['new']);
      const both = await find({ conditions: [EVERYTHING], from: ago(8 * DAY) });
      expect(both.names).toEqual(['new', 'old']);
      const only = { conditions: [EVERYTHING], from: ago(8 * DAY), to: ago(7 * DAY) };
      expect((await find(only)).names).toEqual(['old']);
    });

    it('is 90 days at most, and starts before it ends', async () => {
      await event('oldest', { time: ago(89.9 * DAY) });
      const range = (from: number, to?: number) => ({
        conditions: [EVERYTHING],
        from: ago(from * DAY),
        ...(to !== undefined && { to: ago(to * DAY) }),
      });
      expect((await find(range(90))).names).toEqual(['oldest']);
      await search(hunter, range(91)).expect(400);
      await search(hunter, range(1, 2)).expect(400);
    });
  });

  describe('paging', () => {
    it('has no gaps or repeats, also in one microsecond and while events arrive', async () => {
      const at = ago(3_600_000).replace(/\d{3}Z$/, '123456Z');
      const later = at.replace('123456Z', '123457Z');
      // Ids of 9, 10 and 99, 100 sort differently as text.
      for (let i = 0; i < 12; i++) await event(`same ${i}`, { time: at });
      for (let i = 0; i < 3; i++) await event(`later ${i}`, { time: later });
      const expected = [2, 1, 0].map((i) => `later ${i}`);
      for (let i = 11; i >= 0; i--) expected.push(`same ${i}`);

      const names: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: IFound = await find({
          conditions: [EVERYTHING],
          limit: 4,
          ...(cursor && { cursor }),
        });
        names.push(...page.names);
        cursor = page.nextCursor;
        await event(`arrived ${++pages}`, { time: ago(0) });
      } while (cursor && pages < 10);
      expect(names).toEqual(expected);
      expect(pages).toBe(4);
    });

    it('has no next page when the last one is exactly full', async () => {
      for (const name of ['a', 'b']) await event(name);
      expect((await find({ conditions: [EVERYTHING], limit: 2 })).nextCursor).toBeNull();
      expect((await find({ conditions: [EVERYTHING], limit: 1 })).nextCursor).not.toBeNull();
    });
  });

  describe('what it refuses', () => {
    it.each([
      ['an unknown field', { field: 'event', op: 'equals', value: 'x' }, 'conditions.0.field'],
      ['an audit field', { field: 'action', op: 'equals', value: 'x' }, 'conditions.0.field'],
      ['another test', { field: 'src_ip', op: 'contains', value: 'x' }, 'conditions.0.op'],
      ['an unknown test', { field: 'src_ip', op: 'like', value: 'x' }, 'conditions.0.op'],
      ['a bad value', { field: 'agent_id', op: 'equals', value: 'x' }, 'conditions.0.value'],
      ['an empty list', { field: 'src_ip', op: 'in', value: [] }, 'conditions.0.value'],
      ['a null', { field: 'src_user', op: 'equals', value: 'a\0b' }, 'conditions.0.value'],
      ['an extra key', { ...EVERYTHING, not: true }, 'conditions.0'],
    ])('%s', async (_, condition, field) => {
      expect(await problems({ conditions: [condition] })).toEqual([field]);
    });

    it('names the condition that is wrong', async () => {
      const bad = { field: 'rule_level', op: 'gte', value: 17 };
      expect(await problems({ conditions: [EVERYTHING, bad] })).toEqual(['conditions.1.value']);
    });

    it('no conditions, too many, and anything else in the body', async () => {
      const conditions = [EVERYTHING];
      expect(await problems({})).toEqual(['conditions']);
      expect(await problems({ conditions: [] })).toEqual(['conditions']);
      expect(await problems({ conditions: Array(6).fill(EVERYTHING) })).toEqual(['conditions']);
      expect(await problems({ conditions, q: 'ab' })).toEqual(['q']);
      expect(await problems({ conditions, q: 'a'.repeat(101) })).toEqual(['q']);
      expect(await problems({ conditions, q: 'abc\0' })).toEqual(['q']);
      expect(await problems({ conditions, from: 'yesterday' })).toEqual(['from']);
      expect(await problems({ conditions, limit: 201 })).toEqual(['limit']);
      expect(await problems({ conditions, source: 'audit' })).toEqual(['']);
      await search(hunter, { conditions, cursor: 'nonsense' }).expect(400);
    });
  });

  describe('the endpoint', () => {
    it('needs a sign-in, and is open to every role', async () => {
      const body = { conditions: [EVERYTHING] };
      await request(app).post('/api/hunts/search').send(body).expect(401);
      const t2 = await addActiveUser(app, admin, 'hunt-t2@example.com', 't2_analyst');
      for (const user of [admin, t2, hunter]) await search(user, body).expect(200);
    });

    it('answers with the same events as the Events page', async () => {
      await event('a', { srcIp: ATTACKER, mitre: ['T1110'], groups: ['sshd'] });
      const listed = await request(app)
        .get('/api/events')
        .set({ Authorization: `Bearer ${hunter.token}` })
        .expect(200);
      const res = await search(hunter, { conditions: [EVERYTHING] }).expect(200);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data).toEqual(listed.body.data);
    });

    it('reads in a read-only transaction with a time limit', async () => {
      const real = EntityManager.prototype.query;
      const seen: unknown[] = [];
      vi.spyOn(EntityManager.prototype, 'query').mockImplementation(async function (
        this: EntityManager,
        sql: string,
        params?: unknown[],
      ) {
        if (/FROM security_events e/.test(sql)) {
          seen.push(
            ...((await real.call(
              this,
              `SELECT current_setting('transaction_read_only') AS ro,
                      current_setting('statement_timeout') AS timeout`,
            )) as unknown[]),
          );
        }
        return real.call(this, sql, params);
      } as typeof real);
      await find({ conditions: [EVERYTHING] });
      expect(seen).toEqual([{ ro: 'on', timeout: '5s' }]);
    });

    it('answers 422 with its own code when the database takes too long', async () => {
      const real = PostgresHuntRepository.prototype.findPage;
      vi.spyOn(PostgresHuntRepository.prototype, 'findPage').mockImplementation(function (
        this: InstanceType<typeof PostgresHuntRepository>,
        filter,
        cursor,
        limit,
      ) {
        return real.call(this, filter, cursor, limit, 100);
      });
      const blocker = AppDataSource.createQueryRunner();
      await blocker.startTransaction();
      try {
        await blocker.query('LOCK TABLE security_events IN ACCESS EXCLUSIVE MODE');
        const res = await search(hunter, { conditions: [EVERYTHING] }).expect(422);
        expect(res.body).toMatchObject({
          code: 'HUNT_TIMEOUT',
          message: 'This search took too long. Narrow the conditions or time range',
        });
      } finally {
        await blocker.rollbackTransaction();
        await blocker.release();
      }
      // The limit was for that transaction only.
      await search(hunter, { conditions: [EVERYTHING] }).expect(200);
    });

    it('allows 30 a minute per person', async () => {
      const body = { conditions: [EVERYTHING] };
      const busy = await addActiveUser(app, admin, 'busy@example.com', 't1_analyst');
      for (let i = 0; i < 30; i++) await search(busy, body).expect(200);
      const res = await search(busy, body).expect(429);
      expect(res.body.message).toBe('Too many searches. Wait a minute and try again');
      await search(admin, body).expect(200);
    });
  });
});
