import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { closeDatabase, recreateDatabase, undoThrough } = await import('../helpers/database.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;

interface IHunt {
  id: string;
  name: string;
  shared: boolean;
  owner: { id: string; name: string };
  updatedAt: string;
}

const HUNT = {
  name: 'Failed logins',
  conditions: [
    { field: 'rule_id', op: 'in', value: ['5710', '5712'] },
    { field: 'rule_level', op: 'gte', value: 5 },
  ],
  q: 'root',
  range: '24h',
  shared: false,
};
const NOWHERE = '00000000-0000-4000-8000-000000000000';

let admin: ISignedInUser;
let owner: ISignedInUser;
let peer: ISignedInUser;
let t2: ISignedInUser;
let busy: ISignedInUser;

const call = (
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  user: ISignedInUser,
  body?: object,
) => {
  const req = request(app)
    [method](`/api/hunts/saved${path}`)
    .set({ Authorization: `Bearer ${user.token}` });
  return body ? req.send(body) : req;
};
const save = async (patch: object = {}, user = owner) => {
  const res = await call('post', '', user, { ...HUNT, ...patch }).expect(201);
  return res.body.data as IHunt;
};
const names = async (user: ISignedInUser) => {
  const res = await call('get', '', user).expect(200);
  return (res.body.data as IHunt[]).map((h) => h.name);
};
const stored = () =>
  AppDataSource.query<Record<string, unknown>[]>(
    'SELECT id, name, conditions, q, range, shared, owner_id FROM saved_hunts ORDER BY name',
  );
const audits = (id: string) =>
  AppDataSource.query<
    { action: string; actor_id: string; target_label: string; metadata: unknown }[]
  >(
    `SELECT action, actor_id, target_label, metadata FROM audit_logs
      WHERE target_type = 'saved_hunt' AND target_id = $1 AND category = 'rule'
      ORDER BY occurred_at`,
    [id],
  );
const auditCount = async () => {
  const [row] = await AppDataSource.query<{ n: number }[]>(
    `SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'hunt.%'`,
  );
  return row?.n;
};

describe('saved hunts', () => {
  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    owner = await addActiveUser(app, admin, 'owner@example.com', 't1_analyst');
    peer = await addActiveUser(app, admin, 'peer@example.com', 't1_analyst');
    t2 = await addActiveUser(app, admin, 't2@example.com', 't2_analyst');
    busy = await addActiveUser(app, admin, 'busy@example.com', 't1_analyst');
  });
  afterAll(closeDatabase);
  beforeEach(() => AppDataSource.query('DELETE FROM saved_hunts'));

  describe('saving', () => {
    it('keeps the question as it was, for its owner, and audits it in full', async () => {
      const hunt = await save();
      expect(hunt).toEqual({
        ...HUNT,
        id: hunt.id,
        owner: { id: owner.id, name: 'owner' },
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      const res = await call('get', '', owner).expect(200);
      expect(res.body.data).toEqual([hunt]);
      expect(await audits(hunt.id)).toEqual([
        {
          action: 'hunt.saved',
          actor_id: owner.id,
          target_label: 'Failed logins',
          metadata: { ownerId: owner.id, after: HUNT },
        },
      ]);
    });

    it('takes a hunt without text', async () => {
      const res = await call('post', '', owner, { ...HUNT, q: undefined }).expect(201);
      expect(res.body.data.q).toBeNull();
      expect((await save({ name: 'b', q: '  ' })) as unknown).toMatchObject({ q: null });
    });

    it('refuses a name they already use, but not one of someone else', async () => {
      await save();
      const res = await call('post', '', owner, HUNT).expect(409);
      expect(res.body).toMatchObject({
        code: 'SAVED_HUNT_NAME_TAKEN',
        message: 'You already have a hunt with this name',
      });
      await save({}, peer);
      expect(await stored()).toHaveLength(2);
    });

    it.each([
      ['no name', { name: ' ' }, 'name'],
      ['a null character in the name', { name: 'a\0' }, 'name'],
      ['short text', { q: 'ab' }, 'q'],
      ['a null character in the text', { q: 'abc\0' }, 'q'],
      ['a custom range', { range: 'custom' }, 'range'],
      ['no conditions', { conditions: [] }, 'conditions'],
      [
        'an audit field',
        { conditions: [{ field: 'action', op: 'equals', value: 'x' }] },
        'conditions.0.field',
      ],
      [
        'a bad value',
        { conditions: [HUNT.conditions[0], { field: 'rule_level', op: 'gte', value: 99 }] },
        'conditions.1.value',
      ],
      ['sharing left out', { shared: undefined }, 'shared'],
      ['an owner in the body', { ownerId: NOWHERE }, ''],
    ])('refuses %s', async (_, patch, field) => {
      const before = await auditCount();
      const res = await call('post', '', owner, { ...HUNT, ...patch }).expect(400);
      expect((res.body.data as { field: string }[]).map((p) => p.field)).toContain(field);
      expect(await stored()).toEqual([]);
      expect(await auditCount()).toBe(before);
    });

    it('answers half a surrogate pair, which jsonb refuses, with a 400', async () => {
      const conditions = [{ field: 'src_user', op: 'equals', value: 'a\ud800' }];
      await call('post', '', owner, { ...HUNT, conditions }).expect(400);
      expect(await stored()).toEqual([]);
    });

    it('allows 50 per person, also when requests come at once', async () => {
      await AppDataSource.query(
        `INSERT INTO saved_hunts (owner_id, name, conditions, range)
         SELECT $1, 'h' || n, '[{}]', '7d' FROM generate_series(1, 48) n`,
        [owner.id],
      );
      const answers = await Promise.all(
        ['a', 'b', 'c', 'd', 'e'].map((name) => call('post', '', owner, { ...HUNT, name })),
      );
      expect(answers.map((r) => r.status).sort()).toEqual([201, 201, 409, 409, 409]);
      expect(answers.find((r) => r.status === 409)?.body.code).toBe('SAVED_HUNT_LIMIT');
      expect(await stored()).toHaveLength(50);
      await save({}, peer);
    });
  });

  describe('a private hunt', () => {
    it("is never returned to anyone else, and answers as if it weren't there", async () => {
      const hunt = await save();
      const before = await auditCount();
      for (const user of [peer, t2, admin]) {
        expect(await names(user)).toEqual([]);
        for (const id of [hunt.id, NOWHERE]) {
          for (const res of [
            await call('put', `/${id}`, user, HUNT),
            await call('delete', `/${id}`, user),
            await call('post', `/${id}/unshare`, user),
          ]) {
            expect(res.status).toBe(404);
            expect(res.body).toMatchObject({
              code: 'SAVED_HUNT_NOT_FOUND',
              message: 'This saved hunt does not exist',
              data: null,
            });
          }
        }
      }
      expect(await names(owner)).toEqual(['Failed logins']);
      expect(await auditCount()).toBe(before);
    });
  });

  describe('a shared hunt', () => {
    it('is listed for everyone with its owner, in order of name', async () => {
      await save({ name: 'zebra', shared: true });
      await save({ name: 'Apple' }, peer);
      await save({ name: 'mine' });
      expect(await names(peer)).toEqual(['Apple', 'zebra']);
      expect(await names(owner)).toEqual(['mine', 'zebra']);
      const res = await call('get', '', admin).expect(200);
      expect((res.body.data as IHunt[])[0]?.owner).toEqual({ id: owner.id, name: 'owner' });
    });

    it('can be changed and deleted by its owner only', async () => {
      const hunt = await save({ shared: true });
      for (const user of [peer, t2, admin]) {
        for (const res of [
          await call('put', `/${hunt.id}`, user, { ...HUNT, name: 'Taken over' }),
          await call('delete', `/${hunt.id}`, user),
        ]) {
          expect(res.status).toBe(403);
          expect(res.body.message).toBe('Only the person who saved this hunt can change it');
        }
      }
      expect((await stored()).map((h) => h['name'])).toEqual(['Failed logins']);
    });

    it('can be taken off the list by Tier 2, which leaves it with its owner', async () => {
      const hunt = await save({ shared: true });
      await call('post', `/${hunt.id}/unshare`, peer).expect(403);
      expect(await names(peer)).toEqual(['Failed logins']);

      const res = await call('post', `/${hunt.id}/unshare`, t2).expect(200);
      expect(res.body.data).toBeNull();
      expect(await names(t2)).toEqual([]);
      expect(await names(owner)).toEqual(['Failed logins']);
      expect((await audits(hunt.id)).at(-1)).toEqual({
        action: 'hunt.unshared',
        actor_id: t2.id,
        target_label: 'Failed logins',
        metadata: { ownerId: owner.id, before: { shared: true }, after: { shared: false } },
      });
      await call('post', `/${hunt.id}/unshare`, t2).expect(404);
    });

    it('can be unshared by its owner, and doing so twice records it once', async () => {
      const hunt = await save({ shared: true });
      await call('post', `/${hunt.id}/unshare`, owner).expect(200);
      await call('post', `/${hunt.id}/unshare`, owner).expect(200);
      expect((await audits(hunt.id)).map((a) => a.action)).toEqual(['hunt.saved', 'hunt.unshared']);
    });
  });

  describe('changing and deleting', () => {
    it('replaces everything, and audits what it was and what it became', async () => {
      const hunt = await save();
      const next = {
        name: 'Level 10',
        conditions: [{ field: 'rule_level', op: 'gte', value: 10 }],
        q: null,
        range: '30d',
        shared: true,
      };
      const res = await call('put', `/${hunt.id}`, owner, next).expect(200);
      expect(res.body.data).toMatchObject({ ...next, id: hunt.id });
      expect(res.body.data.updatedAt > hunt.updatedAt).toBe(true);
      expect((await call('get', '', owner)).body.data).toEqual([res.body.data]);
      expect((await audits(hunt.id)).at(-1)).toMatchObject({
        action: 'hunt.updated',
        target_label: 'Level 10',
        metadata: { ownerId: owner.id, before: HUNT, after: next },
      });
    });

    it('records nothing when nothing changed', async () => {
      const hunt = await save();
      await call('put', `/${hunt.id}`, owner, HUNT).expect(200);
      expect(await audits(hunt.id)).toHaveLength(1);
    });

    it('refuses to take the name of another of their hunts', async () => {
      await save();
      const other = await save({ name: 'Other' });
      const res = await call('put', `/${other.id}`, owner, HUNT).expect(409);
      expect(res.body.code).toBe('SAVED_HUNT_NAME_TAKEN');
      expect(await names(owner)).toEqual(['Failed logins', 'Other']);
    });

    it('deletes for good, and the audit log keeps what it was', async () => {
      const hunt = await save();
      await call('delete', `/${hunt.id}`, owner).expect(200);
      expect(await stored()).toEqual([]);
      expect((await audits(hunt.id)).at(-1)).toMatchObject({
        action: 'hunt.deleted',
        actor_id: owner.id,
        metadata: { ownerId: owner.id, before: HUNT },
      });
      await call('delete', `/${hunt.id}`, owner).expect(404);
    });
  });

  it('changes nothing when the audit entry cannot be written', async () => {
    const hunt = await save({ shared: true });
    const before = await stored();
    await AppDataSource.query(
      `ALTER TABLE audit_logs ADD CONSTRAINT tmp_block_hunts
         CHECK (action NOT LIKE 'hunt.%') NOT VALID`,
    );
    try {
      for (const res of [
        await call('post', '', owner, { ...HUNT, name: 'New' }),
        await call('put', `/${hunt.id}`, owner, { ...HUNT, name: 'Changed' }),
        await call('post', `/${hunt.id}/unshare`, t2),
        await call('delete', `/${hunt.id}`, owner),
      ]) {
        expect(res.status).toBe(500);
      }
    } finally {
      await AppDataSource.query('ALTER TABLE audit_logs DROP CONSTRAINT tmp_block_hunts');
    }
    expect(await stored()).toEqual(before);
  });

  it('needs a sign-in and a real id', async () => {
    await request(app).get('/api/hunts/saved').expect(401);
    await request(app).post('/api/hunts/saved').send(HUNT).expect(401);
    await request(app).put(`/api/hunts/saved/${NOWHERE}`).send(HUNT).expect(401);
    await request(app).delete(`/api/hunts/saved/${NOWHERE}`).expect(401);
    await request(app).post(`/api/hunts/saved/${NOWHERE}/unshare`).expect(401);
    await call('put', '/nonsense', owner, HUNT).expect(400);
  });

  it('allows 60 changes a minute per person, without touching the search limit', async () => {
    for (let i = 0; i < 60; i += 1) await call('delete', `/${NOWHERE}`, busy).expect(404);
    await call('delete', `/${NOWHERE}`, busy).expect(429);
    await call('get', '', busy).expect(200);
    await request(app)
      .post('/api/hunts/search')
      .set({ Authorization: `Bearer ${busy.token}` })
      .send({ conditions: HUNT.conditions })
      .expect(200);
  });

  it('holds its own rules in the database, and comes and goes with its migration', async () => {
    const insert = (columns: object) => {
      const row = { owner_id: owner.id, name: 'x', conditions: '[{}]', range: '7d', ...columns };
      return AppDataSource.query(
        `INSERT INTO saved_hunts (owner_id, name, conditions, range, q)
         SELECT owner_id, name, conditions, range, q
           FROM jsonb_to_record($1) AS r(owner_id uuid, name text, conditions jsonb, range text, q text)`,
        [JSON.stringify({ ...row, conditions: JSON.parse(row.conditions) as unknown })],
      );
    };
    await expect(insert({ name: ' ' })).rejects.toThrow('CHK_saved_hunts_name');
    await expect(insert({ conditions: '[]' })).rejects.toThrow('CHK_saved_hunts_conditions');
    await expect(insert({ conditions: '{}' })).rejects.toThrow('CHK_saved_hunts_conditions');
    await expect(insert({ range: 'custom' })).rejects.toThrow('CHK_saved_hunts_range');
    await expect(insert({ q: '' })).rejects.toThrow('CHK_saved_hunts_q');
    await expect(insert({ owner_id: NOWHERE })).rejects.toThrow('FK_saved_hunts_owner');

    await undoThrough(1795995600000);
    await expect(AppDataSource.query('SELECT 1 FROM saved_hunts')).rejects.toThrow(
      'does not exist',
    );
    await AppDataSource.runMigrations({ transaction: 'each' });
    await insert({});
    expect(await stored()).toMatchObject([{ name: 'x', shared: false }]);
  });
});
