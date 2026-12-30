import request from 'supertest';
import type { Express } from 'express';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { insertRule } = await import('../helpers/detection-rules.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
const { buildAlertPageQuery } =
  await import('../../src/infrastructure/database/queries/alert.query.ts');
const { AlertStatus } = await import('../../src/domain/enums/AlertStatus.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });
const BASE = Date.now() - 60 * 60_000;
const at = (minute: number) => new Date(BASE + minute * 60_000);

let agents = 100;
// Each test works on its own agent, so alerts from other tests never show up in its lists.
const nextAgent = () => String((agents += 1)).padStart(3, '0');

interface IAlertInput {
  agentId: string;
  minute?: number;
  ruleId?: string;
  severity?: string;
  level?: number;
  status?: string;
  escalated?: boolean;
  assigneeId?: string | null;
  version?: number;
  mitre?: string[];
}

const insertAlert = async (a: IAlertInput): Promise<string> => {
  const seen = at(a.minute ?? 0);
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO alerts (rule_id, rule_level, rule_description, severity, agent_id, agent_name,
       mitre_ids, first_seen, last_seen, last_event_id, last_event_time, status, escalated,
       assignee_id, version)
     VALUES ($1, $2, 'sshd: brute force', $3, $4, $5, $11, $6, $6, 1, $6, $7, $8, $9, $10)
     RETURNING id`,
    [
      a.ruleId ?? '5712',
      a.level ?? 10,
      a.severity ?? 'medium',
      a.agentId,
      `host-${a.agentId}`,
      seen,
      a.status ?? 'new',
      a.escalated ?? false,
      a.assigneeId ?? null,
      a.version ?? 0,
      a.mitre ?? ['T1110'],
    ],
  );
  if (!row) throw new Error('alert not inserted');
  return row.id;
};

const insertRuleAlert = async (
  ruleRef: string,
  a: Pick<IAlertInput, 'agentId' | 'minute' | 'severity' | 'status' | 'mitre'>,
): Promise<string> => {
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, group_key, severity, status, agent_id,
                         mitre_ids, first_seen, last_seen)
     VALUES ('rule', $1::text, $1::uuid, 'Test rule', $2::text, $3, $4, $2, $5, $6, $6)
     RETURNING id`,
    [
      ruleRef,
      a.agentId,
      a.severity ?? 'high',
      a.status ?? 'new',
      a.mitre ?? ['T1110'],
      at(a.minute ?? 0),
    ],
  );
  if (!row) throw new Error('alert not inserted');
  return row.id;
};

let seq = 0;
const linkEvent = async (alertId: string, minute: number, stored = true): Promise<string> => {
  const time = at(minute);
  if (!stored) {
    seq += 1;
    const id = String(9_000_000 + seq);
    await AppDataSource.query(
      'INSERT INTO alert_events (alert_id, event_id, event_time) VALUES ($1, $2, $3)',
      [alertId, id, time],
    );
    return id;
  }
  await AppDataSource.query(`SELECT security_events_ensure_partition($1::date)`, [
    time.toISOString().slice(0, 10),
  ]);
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO security_events
       (event_time, alert_id, rule_id, rule_level, rule_description, mitre_ids, agent_id,
        agent_name, manager_name, decoder, location, event)
     VALUES ($1, $2, '5712', 10, 'sshd: brute force', '{T1110}', '001', 'web-01',
             'wazuh-manager', 'sshd', 'journald', '{}')
     RETURNING id::text AS id`,
    [time, `api.${(seq += 1)}`],
  );
  if (!row) throw new Error('event not inserted');
  await AppDataSource.query(
    'INSERT INTO alert_events (alert_id, event_id, event_time) VALUES ($1, $2, $3)',
    [alertId, row.id, time],
  );
  return row.id;
};

const auditFor = (alertId: string, action: string) =>
  AppDataSource.query<
    { actor_id: string; target_label: string; metadata: Record<string, unknown> }[]
  >(
    `SELECT actor_id, target_label, metadata FROM audit_logs
      WHERE target_type = 'alert' AND target_id = $1 AND action = $2 ORDER BY occurred_at`,
    [alertId, action],
  );

const ids = (res: request.Response): string[] =>
  (res.body.data.items as { id: string }[]).map((i) => i.id);

describe('alert queue API', () => {
  let admin: ISignedInUser;
  let t1: ISignedInUser;
  let t2: ISignedInUser;

  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 'tier1@example.com', 't1_analyst');
    t2 = await addActiveUser(app, admin, 'tier2@example.com', 't2_analyst');
  });

  afterAll(closeDatabase);

  describe('reading', () => {
    afterEach(() => vi.useRealTimers());

    it('lists open alerts newest first by default, for every role', async () => {
      const agentId = nextAgent();
      const older = await insertAlert({ agentId, minute: 1 });
      const newer = await insertAlert({ agentId, minute: 5, status: 'investigating' });
      await insertAlert({ agentId, minute: 9, status: 'resolved' });

      for (const user of [t1, t2, admin]) {
        const res = await request(app)
          .get(`/api/alerts?agentId=${agentId}`)
          .set(as(user))
          .expect(200);
        expect(ids(res)).toEqual([newer, older]);
      }
    });

    it('filters by status, severity, assignee, unassigned and escalated', async () => {
      const agentId = nextAgent();
      const mine = await insertAlert({ agentId, minute: 1, severity: 'high', assigneeId: t1.id });
      const loose = await insertAlert({ agentId, minute: 2, severity: 'critical' });
      const escalated = await insertAlert({ agentId, minute: 3, escalated: true });
      const resolved = await insertAlert({ agentId, minute: 4, status: 'resolved' });
      const fp = await insertAlert({ agentId, minute: 5, status: 'false_positive' });
      const get = async (query: string, user = t1) =>
        ids(
          await request(app)
            .get(`/api/alerts?agentId=${agentId}&${query}`)
            .set(as(user))
            .expect(200),
        );

      expect(await get('mine=true')).toEqual([mine]);
      expect(await get('mine=true', t2)).toEqual([]);
      expect(await get(`assigneeId=${t1.id}`, t2)).toEqual([mine]);
      expect(await get('unassigned=true')).toEqual([escalated, loose]);
      expect(await get('escalated=true')).toEqual([escalated]);
      expect(await get('severity=high,critical')).toEqual([loose, mine]);
      expect(await get('status=resolved&status=false_positive')).toEqual([fp, resolved]);
      expect(await get('status=resolved')).toEqual([resolved]);
    });

    it('filters by MITRE technique, with its sub-techniques and the ids it replaced', async () => {
      const agentId = nextAgent();
      const add = (minute: number, ...mitre: string[]) => insertAlert({ agentId, minute, mitre });
      const brute = await add(1, 'T1110');
      const guessing = await add(2, 'T1078', 'T1110.001');
      const cleared = await add(3, 'T1070.004');
      const moved = await add(4, 'T1070.001'); // T1685.005 now, though T1070 is still in use
      const disabled = await add(5, 'T1562.001');
      const unlisted = await add(6, 'T1562.099');
      await add(7);
      const get = async (query: string) =>
        ids(
          await request(app).get(`/api/alerts?agentId=${agentId}&${query}`).set(as(t1)).expect(200),
        );

      expect(await get('mitre=T1110')).toEqual([guessing, brute]);
      expect(await get('mitre=T1110.001')).toEqual([guessing]);
      expect(await get('mitre=T1070')).toEqual([cleared]);
      expect(await get('mitre=T1685')).toEqual([unlisted, disabled, moved]);
      expect(await get('mitre=T1562.001')).toEqual([unlisted, disabled, moved]);
      expect(await get('mitre=T1685.005')).toEqual([moved]);
      expect(await get('mitre=T1110&severity=high')).toEqual([]);
      expect(await get('mitre=T9999')).toEqual([]);
      const first = await request(app)
        .get(`/api/alerts?agentId=${agentId}&mitre=T1110&limit=1`)
        .set(as(t1))
        .expect(200);
      expect(await get(`mitre=T1110&limit=1&cursor=${first.body.data.nextCursor}`)).toEqual([
        brute,
      ]);
      await request(app).get('/api/alerts?mitre=brute').set(as(t1)).expect(400);
    });

    it('counts alerts by technique, matching what the technique filter lists', async () => {
      const agentId = nextAgent();
      const stored = [
        ['T1110'],
        ['T1110', 'T1110.001'],
        ['T1078', 'T1110.003'],
        ['T1070.001'],
        ['T1070.004'],
        ['T1562.001', 'T1685'],
        ['T1562.099'],
        ['T1004'],
        ['T1043'],
        ['T9999.001'],
        [],
      ];
      const made: string[] = [];
      for (const [minute, mitre] of stored.entries()) {
        const severity = minute === 0 ? 'high' : 'medium';
        made.push(await insertAlert({ agentId, minute, mitre, severity }));
      }
      const resolved = await insertAlert({ agentId, mitre: ['T1110'], status: 'resolved' });
      const ruleRef = await insertRule({ name: 'Technique counts' });
      await AppDataSource.query(
        `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, group_key, severity, agent_id,
                             mitre_ids, first_seen, last_seen)
         VALUES ('rule', $1::text, $1::uuid, 'SSH', '203.0.113.7', 'high', $2, '{T1110}', $3, $3)`,
        [ruleRef, agentId, at(20)],
      );
      interface ICounts {
        total: number;
        untagged: number;
        techniques: {
          id: string;
          count: number;
          severities: Record<string, number>;
          subTechniques: { id: string; count: number }[];
        }[];
      }
      const get = async (path: string, query = '', user = t1) =>
        (await request(app).get(`${path}?agentId=${agentId}${query}`).set(as(user)).expect(200))
          .body.data;
      const counts = async (query = '', user = t1): Promise<ICounts> =>
        get('/api/alerts/mitre', query, user);

      const open = await counts();
      expect(await counts('', t2)).toEqual(open);
      expect(await counts('', admin)).toEqual(open);
      expect(open.total).toBe(made.length + 1);
      expect(open.untagged).toBe(1);
      expect(Object.fromEntries(open.techniques.map((t) => [t.id, t.count]))).toEqual({
        T1043: 1,
        T1070: 1,
        T1078: 1,
        T1110: 4,
        T1547: 1,
        T1685: 3,
        T9999: 1,
      });
      expect(open.techniques.find((t) => t.id === 'T1110')).toMatchObject({
        severities: { low: 0, medium: 2, high: 2, critical: 0 },
        subTechniques: [
          { id: 'T1110.001', count: 1 },
          { id: 'T1110.003', count: 1 },
        ],
      });

      for (const query of [
        '',
        '&severity=high',
        '&status=new,resolved',
        `&to=${at(5).toISOString()}`,
      ]) {
        for (const technique of (await counts(query)).techniques) {
          for (const { id, count } of [technique, ...technique.subTechniques]) {
            const page = await get('/api/alerts', `${query}&mitre=${id}`);
            expect([query, id, page.items.length]).toEqual([query, id, count]);
          }
        }
      }
      const closed = await counts('&status=resolved');
      expect(closed.techniques.map((t) => [t.id, t.count])).toEqual([['T1110', 1]]);

      const kept = await AppDataSource.query<{ mitre_ids: string[] }[]>(
        'SELECT mitre_ids FROM alerts WHERE agent_id = $1 AND source = $2 AND id <> $3 ORDER BY last_seen',
        [agentId, 'wazuh', resolved],
      );
      expect(kept.map((row) => row.mitre_ids)).toEqual(stored);

      for (const bad of ['severity=urgent', 'mine=true&unassigned=true', 'from=yesterday']) {
        await request(app).get(`/api/alerts/mitre?${bad}`).set(as(t1)).expect(400);
      }
    });

    it("lists one detection rule's alerts, and never Wazuh's", async () => {
      const [agentId, otherAgent] = [nextAgent(), nextAgent()];
      const rule = await insertRule({ name: 'Rule filter' });
      const other = await insertRule({ name: 'Rule filter, another' });
      const a = await insertRuleAlert(rule, { agentId, minute: 1 });
      const b = await insertRuleAlert(rule, { agentId: otherAgent, minute: 2, severity: 'low' });
      const closed = await insertRuleAlert(rule, { agentId, minute: 3, status: 'resolved' });
      await insertRuleAlert(other, { agentId, minute: 4 });
      await insertAlert({ agentId, minute: 5 });
      // rule_id is Wazuh's: the filter must not look at it.
      await insertAlert({ agentId, minute: 6, ruleId: rule });
      const get = (query: string, user = t1) =>
        request(app).get(`/api/alerts?rule=${query}`).set(as(user)).expect(200);

      expect(ids(await get(rule))).toEqual([b, a]);
      expect(ids(await get(rule.toUpperCase(), t2))).toEqual([b, a]);
      expect(ids(await get(`${rule}&status=new,resolved`, admin))).toEqual([closed, b, a]);
      expect(ids(await get(`${rule}&status=resolved`))).toEqual([closed]);
      expect(ids(await get(`${rule}&severity=low`))).toEqual([b]);
      expect(ids(await get(`${rule}&agentId=${agentId}`))).toEqual([a]);

      await AppDataSource.query(
        'UPDATE detection_rules SET enabled = false, archived_at = now() WHERE id = $1',
        [rule],
      );
      expect(ids(await get(rule))).toEqual([b, a]);
      expect(ids(await get('5e1f0000-0000-4000-8000-0000000000ff'))).toEqual([]);
    });

    it("pages through one detection rule's alerts", async () => {
      const agentId = nextAgent();
      const rule = await insertRule({ name: 'Rule paging' });
      const made: string[] = [];
      for (let minute = 0; minute < 5; minute += 1) {
        made.unshift(await insertRuleAlert(rule, { agentId, minute }));
        await insertAlert({ agentId, minute });
      }
      const seen: string[] = [];
      let cursor = '';
      do {
        const page = await request(app)
          .get(`/api/alerts?rule=${rule}&limit=2${cursor && `&cursor=${cursor}`}`)
          .set(as(t1))
          .expect(200);
        seen.push(...ids(page));
        cursor = page.body.data.nextCursor ?? '';
      } while (cursor);
      expect(seen).toEqual(made);
    });

    it("counts one detection rule's techniques, matching the list", async () => {
      const agentId = nextAgent();
      const rule = await insertRule({ name: 'Rule techniques' });
      await insertRuleAlert(rule, { agentId, mitre: ['T1110', 'T1078'] });
      await insertRuleAlert(rule, { agentId, mitre: ['T1110.001'], severity: 'low' });
      await insertRuleAlert(rule, { agentId, mitre: [] });
      await insertRuleAlert(rule, { agentId, mitre: ['T1110'], status: 'resolved' });
      await insertAlert({ agentId, mitre: ['T1110'] });
      const get = async (path: string) =>
        (await request(app).get(path).set(as(t1)).expect(200)).body.data;

      for (const [query, total, brute] of [
        ['', 3, 2],
        ['&severity=low', 1, 1],
        ['&status=new,resolved', 4, 3],
      ] as const) {
        const counts = await get(`/api/alerts/mitre?rule=${rule}${query}`);
        const list = await get(`/api/alerts?rule=${rule}${query}`);
        expect([query, counts.total, list.items.length]).toEqual([query, total, total]);
        const techniques = counts.techniques as { id: string; count: number }[];
        expect(techniques.find((t) => t.id === 'T1110')?.count).toBe(brute);
        for (const { id, count } of techniques) {
          const tagged = await get(`/api/alerts?rule=${rule}${query}&mitre=${id}`);
          expect([query, id, tagged.items.length]).toEqual([query, id, count]);
        }
      }
      const none = await get('/api/alerts/mitre?rule=5e1f0000-0000-4000-8000-0000000000ff');
      expect(none).toEqual({ total: 0, untagged: 0, techniques: [] });
    });

    it('pages with a cursor and refuses a bad one', async () => {
      const agentId = nextAgent();
      const made = [];
      for (let m = 0; m < 5; m += 1) made.push(await insertAlert({ agentId, minute: m }));
      const first = await request(app)
        .get(`/api/alerts?agentId=${agentId}&limit=2`)
        .set(as(t1))
        .expect(200);
      expect(ids(first)).toEqual([made[4], made[3]]);
      const second = await request(app)
        .get(`/api/alerts?agentId=${agentId}&limit=2&cursor=${first.body.data.nextCursor}`)
        .set(as(t1))
        .expect(200);
      expect(ids(second)).toEqual([made[2], made[1]]);
      const bad = await request(app).get('/api/alerts?cursor=nope').set(as(t1)).expect(400);
      expect(bad.body.message).toMatch(/cursor is not valid/);
    });

    it("still lists the newest when the Wazuh manager's clock is ahead of the API's", async () => {
      const agentId = nextAgent();
      const newest = await insertAlert({ agentId, minute: 59 });
      vi.useFakeTimers({ toFake: ['Date'], now: at(50) });
      const res = await request(app).get(`/api/alerts?agentId=${agentId}`).set(as(t1)).expect(200);
      expect(ids(res)).toEqual([newest]);
    });

    it('accepts the last 90 days from a computer whose clock is behind', async () => {
      const from = new Date(Date.now() - 90 * 86_400_000 - 5 * 60_000).toISOString();
      await request(app).get(`/api/alerts?from=${from}`).set(as(t1)).expect(200);
      const to = new Date().toISOString();
      await request(app).get(`/api/alerts?from=${from}&to=${to}`).set(as(t1)).expect(400);
    });

    it('validates the query', async () => {
      await request(app).get('/api/alerts?status=open').set(as(t1)).expect(400);
      await request(app).get('/api/alerts?severity=urgent').set(as(t1)).expect(400);
      await request(app).get('/api/alerts?mine=yes').set(as(t1)).expect(400);
      await request(app).get('/api/alerts?mine=true&unassigned=true').set(as(t1)).expect(400);
      await request(app).get('/api/alerts?limit=101').set(as(t1)).expect(400);
      await request(app).get('/api/alerts?rule=5712').set(as(t1)).expect(400);
      await request(app).get('/api/alerts/mitre?rule=5712').set(as(t1)).expect(400);
      await request(app)
        .get('/api/alerts?from=2026-01-01T00:00:00Z&to=2026-06-01T00:00:00Z')
        .set(as(t1))
        .expect(400);
    });

    it('needs a signed-in user', async () => {
      await request(app).get('/api/alerts').expect(401);
      await request(app).get('/api/alerts/mitre').expect(401);
    });

    it('summarises open alerts by severity', async () => {
      const before = (await request(app).get('/api/alerts/summary').set(as(t2)).expect(200)).body
        .data;
      const agentId = nextAgent();
      await insertAlert({ agentId, severity: 'critical', assigneeId: t2.id });
      await insertAlert({ agentId, severity: 'critical', escalated: true });
      await insertAlert({ agentId, severity: 'low', status: 'resolved' });
      const after = (await request(app).get('/api/alerts/summary').set(as(t2)).expect(200)).body
        .data;
      expect(after.open.critical - before.open.critical).toBe(2);
      expect(after.open.low - before.open.low).toBe(0);
      expect(after.openTotal - before.openTotal).toBe(2);
      expect(after.unassigned - before.unassigned).toBe(1);
      expect(after.escalated - before.escalated).toBe(1);
      expect(after.assignedToMe - before.assignedToMe).toBe(1);
    });

    it('returns one alert with its notes and linked events, newest first', async () => {
      const id = await insertAlert({ agentId: nextAgent(), assigneeId: t1.id });
      const e1 = await linkEvent(id, 1);
      const e2 = await linkEvent(id, 2);
      await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t1))
        .send({ body: 'Looking' })
        .expect(201);

      const res = await request(app).get(`/api/alerts/${id}`).set(as(t1)).expect(200);
      const data = res.body.data;
      expect(data.alert).toMatchObject({
        id,
        status: 'new',
        severity: 'medium',
        rule: { id: '5712', level: 10, mitre: ['T1110'] },
        assignee: { id: t1.id, name: 'tier1' },
        version: 0,
      });
      expect(data.notes).toEqual([
        expect.objectContaining({ body: 'Looking', author: { id: t1.id, name: 'tier1' } }),
      ]);
      expect(data.events.items.map((e: { id: string }) => e.id)).toEqual([e2, e1]);
      expect(data.events.items[0]).toMatchObject({
        expired: false,
        event: { rule: { id: '5712' } },
      });
    });

    it('marks a linked event that aged out of retention as expired', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      await linkEvent(id, 1);
      const gone = await linkEvent(id, 2, false);
      const res = await request(app).get(`/api/alerts/${id}/events`).set(as(t1)).expect(200);
      expect(res.body.data.items[0]).toEqual({
        id: gone,
        time: expect.any(String),
        expired: true,
        event: null,
      });
      expect(res.body.data.items[1].expired).toBe(false);
    });

    it('pages linked events', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      const events = [];
      for (let m = 0; m < 3; m += 1) events.push(await linkEvent(id, m));
      const first = await request(app)
        .get(`/api/alerts/${id}/events?limit=2`)
        .set(as(t1))
        .expect(200);
      expect(ids(first)).toEqual([events[2], events[1]]);
      const second = await request(app)
        .get(`/api/alerts/${id}/events?limit=2&cursor=${first.body.data.nextCursor}`)
        .set(as(t1))
        .expect(200);
      expect(ids(second)).toEqual([events[0]]);
      expect(second.body.data.nextCursor).toBeNull();
    });

    it('answers 404 for a missing alert and 400 for a bad id', async () => {
      const missing = '00000000-0000-4000-8000-000000000000';
      const res = await request(app).get(`/api/alerts/${missing}`).set(as(t1)).expect(404);
      expect(res.body.code).toBe('ALERT_NOT_FOUND');
      await request(app).get(`/api/alerts/${missing}/events`).set(as(t1)).expect(404);
      await request(app).get(`/api/alerts/${missing}/history`).set(as(t1)).expect(404);
      await request(app).get('/api/alerts/not-a-uuid').set(as(t1)).expect(400);
    });

    it("shows only this alert's history, newest first", async () => {
      const agentId = nextAgent();
      const id = await insertAlert({ agentId });
      const other = await insertAlert({ agentId });
      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'acknowledged', version: 0 })
        .expect(200);
      await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t1))
        .send({ body: 'Checked' })
        .expect(201);
      await request(app)
        .patch(`/api/alerts/${other}/status`)
        .set(as(t1))
        .send({ status: 'acknowledged', version: 0 })
        .expect(200);

      const res = await request(app).get(`/api/alerts/${id}/history`).set(as(t1)).expect(200);
      expect(res.body.data.map((h: { action: string }) => h.action)).toEqual([
        'alert.note.added',
        'alert.status.changed',
      ]);
      expect(res.body.data[1]).toMatchObject({
        actorUsername: 'tier1',
        actorRole: 't1_analyst',
        metadata: { before: { status: 'new' }, after: { status: 'acknowledged' } },
      });
    });

    it('lists the users an alert can be assigned to', async () => {
      const res = await request(app).get('/api/alerts/assignees').set(as(t1)).expect(200);
      const byId = new Map(
        (res.body.data as { id: string; canWorkEscalated: boolean }[]).map((u) => [u.id, u]),
      );
      expect(byId.get(t1.id)?.canWorkEscalated).toBe(false);
      expect(byId.get(t2.id)?.canWorkEscalated).toBe(true);
      expect(byId.get(admin.id)?.canWorkEscalated).toBe(true);
    });
  });

  describe('status', () => {
    it('moves forward, bumps the version and audits before and after', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      const res = await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'investigating', version: 0 })
        .expect(200);
      expect(res.body.data).toMatchObject({ status: 'investigating', version: 1 });

      const [audit] = await auditFor(id, 'alert.status.changed');
      expect(audit).toMatchObject({
        actor_id: t1.id,
        target_label: 'Rule 5712 on host-' + res.body.data.agent.id,
        metadata: { before: { status: 'new' }, after: { status: 'investigating' }, version: 1 },
      });
    });

    it('refuses a backward move and allows a reopen only to investigating', async () => {
      const id = await insertAlert({ agentId: nextAgent(), status: 'investigating' });
      const back = await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'acknowledged', version: 0 })
        .expect(409);
      expect(back.body.code).toBe('ALERT_TRANSITION_NOT_ALLOWED');

      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'resolved', version: 0 })
        .expect(200);
      const toNew = await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'new', version: 1 })
        .expect(409);
      expect(toNew.body.code).toBe('ALERT_TRANSITION_NOT_ALLOWED');
      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'investigating', version: 1 })
        .expect(200);
      expect(await auditFor(id, 'alert.status.changed')).toHaveLength(2);
    });

    it('answers 409 ALERT_CHANGED_ELSEWHERE on a stale version, and changes nothing', async () => {
      const id = await insertAlert({ agentId: nextAgent(), version: 3 });
      const res = await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'acknowledged', version: 2 })
        .expect(409);
      expect(res.body.code).toBe('ALERT_CHANGED_ELSEWHERE');
      const now = await request(app).get(`/api/alerts/${id}`).set(as(t1)).expect(200);
      expect(now.body.data.alert).toMatchObject({ status: 'new', version: 3 });
      expect(await auditFor(id, 'alert.status.changed')).toHaveLength(0);
    });

    it('lets only one of two saves of the same version through', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      const send = (status: string) =>
        request(app).patch(`/api/alerts/${id}/status`).set(as(t1)).send({ status, version: 0 });
      const results = await Promise.all([send('acknowledged'), send('investigating')]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(await auditFor(id, 'alert.status.changed')).toHaveLength(1);
    });

    it('lets every triage role mark a false positive', async () => {
      for (const user of [t1, t2, admin]) {
        const id = await insertAlert({ agentId: nextAgent() });
        await request(app)
          .patch(`/api/alerts/${id}/status`)
          .set(as(user))
          .send({ status: 'false_positive', version: 0 })
          .expect(200);
      }
    });

    it('validates the body', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'closed', version: 0 })
        .expect(400);
      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'resolved' })
        .expect(400);
      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'resolved', version: 0, escalated: false })
        .expect(400);
    });
  });

  describe('escalation', () => {
    it('lets Tier 1 escalate, then locks Tier 1 out of the alert', async () => {
      const id = await insertAlert({ agentId: nextAgent(), assigneeId: t1.id });
      const res = await request(app)
        .post(`/api/alerts/${id}/escalate`)
        .set(as(t1))
        .send({ version: 0 })
        .expect(200);
      expect(res.body.data).toMatchObject({ escalated: true, version: 1 });
      expect((await auditFor(id, 'alert.escalated'))[0]?.metadata).toMatchObject({
        before: { escalated: false },
        after: { escalated: true },
      });

      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t1))
        .send({ status: 'resolved', version: 1 })
        .expect(403);
      await request(app)
        .patch(`/api/alerts/${id}/assignee`)
        .set(as(t1))
        .send({ assigneeId: null, version: 1 })
        .expect(403);
      await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t1))
        .send({ body: 'Mine' })
        .expect(403);

      await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t2))
        .send({ body: 'Taking over' })
        .expect(201);
      await request(app)
        .patch(`/api/alerts/${id}/status`)
        .set(as(t2))
        .send({ status: 'resolved', version: 1 })
        .expect(200);
    });

    it('refuses to escalate twice or to escalate a closed alert', async () => {
      const id = await insertAlert({ agentId: nextAgent(), escalated: true });
      const twice = await request(app)
        .post(`/api/alerts/${id}/escalate`)
        .set(as(t2))
        .send({ version: 0 })
        .expect(409);
      expect(twice.body.code).toBe('ALERT_ALREADY_ESCALATED');

      const closed = await insertAlert({ agentId: nextAgent(), status: 'resolved' });
      const res = await request(app)
        .post(`/api/alerts/${closed}/escalate`)
        .set(as(t1))
        .send({ version: 0 })
        .expect(409);
      expect(res.body.code).toBe('ALERT_NOT_OPEN');
    });
  });

  describe('assignment', () => {
    it('assigns, reassigns and unassigns, with an audit entry for each', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      const set = (assigneeId: string | null, version: number) =>
        request(app).patch(`/api/alerts/${id}/assignee`).set(as(t1)).send({ assigneeId, version });

      expect((await set(t1.id, 0).expect(200)).body.data.assignee).toEqual({
        id: t1.id,
        name: 'tier1',
      });
      expect((await set(t2.id, 1).expect(200)).body.data.assignee).toEqual({
        id: t2.id,
        name: 'tier2',
      });
      const cleared = (await set(null, 2).expect(200)).body.data;
      expect(cleared).toMatchObject({ assignee: null, version: 3 });

      const audits = await auditFor(id, 'alert.assigned');
      expect(audits.map((a) => a.metadata)).toEqual([
        expect.objectContaining({
          before: { assigneeId: null, assigneeName: null },
          after: { assigneeId: t1.id, assigneeName: 'tier1' },
        }),
        expect.objectContaining({ after: { assigneeId: t2.id, assigneeName: 'tier2' } }),
        expect.objectContaining({ after: { assigneeId: null, assigneeName: null } }),
      ]);
    });

    it('does nothing when the assignee is unchanged', async () => {
      const id = await insertAlert({ agentId: nextAgent(), assigneeId: t1.id });
      const res = await request(app)
        .patch(`/api/alerts/${id}/assignee`)
        .set(as(t1))
        .send({ assigneeId: t1.id, version: 0 })
        .expect(200);
      expect(res.body.data.version).toBe(0);
      expect(await auditFor(id, 'alert.assigned')).toHaveLength(0);
    });

    it('refuses an assignee who cannot work the alert', async () => {
      const escalated = await insertAlert({ agentId: nextAgent(), escalated: true });
      const res = await request(app)
        .patch(`/api/alerts/${escalated}/assignee`)
        .set(as(t2))
        .send({ assigneeId: t1.id, version: 0 })
        .expect(400);
      expect(res.body.code).toBe('ALERT_ASSIGNEE_INVALID');

      const id = await insertAlert({ agentId: nextAgent() });
      await request(app)
        .patch(`/api/alerts/${id}/assignee`)
        .set(as(t1))
        .send({ assigneeId: '00000000-0000-4000-8000-000000000000', version: 0 })
        .expect(400);

      const gone = await addActiveUser(app, admin, 'gone@example.com', 't1_analyst');
      await AppDataSource.query(`UPDATE users SET status = 'disabled' WHERE id = $1`, [gone.id]);
      await request(app)
        .patch(`/api/alerts/${id}/assignee`)
        .set(as(t1))
        .send({ assigneeId: gone.id, version: 0 })
        .expect(400);
    });

    it('answers 409 on a stale version', async () => {
      const id = await insertAlert({ agentId: nextAgent(), version: 1 });
      const res = await request(app)
        .patch(`/api/alerts/${id}/assignee`)
        .set(as(t1))
        .send({ assigneeId: t1.id, version: 0 })
        .expect(409);
      expect(res.body.code).toBe('ALERT_CHANGED_ELSEWHERE');
    });
  });

  describe('notes', () => {
    it('adds a note and audits its length, never its text', async () => {
      const id = await insertAlert({ agentId: nextAgent(), status: 'resolved' });
      const res = await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t1))
        .send({ body: '  Blocked 203.0.113.9 at the firewall  ' })
        .expect(201);
      expect(res.body.data).toMatchObject({
        body: 'Blocked 203.0.113.9 at the firewall',
        author: { id: t1.id, name: 'tier1' },
      });
      const [audit] = await auditFor(id, 'alert.note.added');
      expect(audit?.metadata).toEqual({ noteId: res.body.data.id, length: 35 });
      expect(JSON.stringify(audit)).not.toContain('203.0.113.9');

      const detail = await request(app).get(`/api/alerts/${id}`).set(as(t1)).expect(200);
      expect(detail.body.data.alert.version).toBe(0);
    });

    it('validates the note', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t1))
        .send({ body: '   ' })
        .expect(400);
      await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t1))
        .send({ body: 'x'.repeat(4001) })
        .expect(400);
      await request(app).post(`/api/alerts/${id}/notes`).set(as(t1)).send({}).expect(400);
      const missing = await request(app)
        .post('/api/alerts/00000000-0000-4000-8000-000000000000/notes')
        .set(as(t1))
        .send({ body: 'Hello' })
        .expect(404);
      expect(missing.body.code).toBe('ALERT_NOT_FOUND');
    });

    it('stops at 500 notes an alert', async () => {
      const id = await insertAlert({ agentId: nextAgent() });
      await AppDataSource.query(
        `INSERT INTO alert_notes (alert_id, author_id, author_name, body)
         SELECT $1, $2, 'tier1', 'n' || g FROM generate_series(1, 500) g`,
        [id, t1.id],
      );
      const res = await request(app)
        .post(`/api/alerts/${id}/notes`)
        .set(as(t2))
        .send({ body: 'One more' })
        .expect(409);
      expect(res.body.code).toBe('ALERT_NOTE_LIMIT');
    });
  });

  it("lists, opens and works a SIEMple rule's alert that has no agent, level or event", async () => {
    const ruleRef = await insertRule();
    const [row] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, group_key, severity, first_seen,
                           last_seen)
       VALUES ('rule', $1::text, $1::uuid, 'SIEMple login guessing', '203.0.113.7', 'high', $2, $2)
       RETURNING id`,
      [ruleRef, at(50)],
    );
    const id = row?.id ?? '';
    const expected = {
      id,
      source: 'rule',
      rule: { ref: ruleRef, name: 'SIEMple login guessing', level: null },
      agent: { id: null, name: null },
      groupKey: '203.0.113.7',
      lastEvent: null,
    };

    const list = await request(app).get('/api/alerts?severity=high').set(as(t1)).expect(200);
    const items = list.body.data.items as { id: string }[];
    expect(items.find((i) => i.id === id)).toMatchObject(expected);

    const detail = await request(app).get(`/api/alerts/${id}`).set(as(t1)).expect(200);
    expect(detail.body.data).toMatchObject({ alert: expected, events: { items: [] } });

    await request(app).post(`/api/alerts/${id}/notes`).set(as(t1)).send({ body: 'Seen' });
    const [entry] = await auditFor(id, 'alert.note.added');
    expect(entry?.target_label).toBe('SIEMple login guessing for 203.0.113.7');
  });

  const planOf = async (filter: Partial<Parameters<typeof buildAlertPageQuery>[0]>) => {
    const runner = AppDataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      await runner.query('SET LOCAL enable_seqscan = off');
      const query = buildAlertPageQuery(
        {
          statuses: [AlertStatus.NEW, AlertStatus.ACKNOWLEDGED, AlertStatus.INVESTIGATING],
          severities: [],
          from: at(-60 * 24),
          to: at(60),
          ...filter,
        },
        null,
        51,
      );
      const rows = (await runner.query(`EXPLAIN ${query.sql}`, query.params)) as {
        'QUERY PLAN': string;
      }[];
      return rows.map((r) => r['QUERY PLAN']).join('\n');
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  };

  it('serves the default queue from IDX_alerts_open_last_seen', async () => {
    expect(await planOf({})).toMatch(/IDX_alerts_open_last_seen/);
  });

  it("finds one rule's alerts of every status through IDX_alerts_rule_group", async () => {
    const plan = await planOf({
      ruleRef: '5e1f0000-0000-4000-8000-000000000002',
      statuses: Object.values(AlertStatus),
    });
    expect(plan).toMatch(/IDX_alerts_rule_group/);
  });
});
