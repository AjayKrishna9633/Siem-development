import request from 'supertest';
import type { Express } from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IWazuhRuleset } from '../../src/application/interfaces/services/wazuh-ruleset.interface.ts';
import type { IRuleEvaluationRepository } from '../../src/application/interfaces/repositories/rule-evaluation.repository.interface.ts';

const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');
const wazuhRules = vi.fn<IWazuhRuleset['listTechniqueRules']>();
container.bind(TYPES.WazuhRuleset).toConstantValue({ listTechniqueRules: wazuhRules });

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { RuleSource } = await import('../../src/domain/enums/DetectionRule.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;

const as = (user: ISignedInUser) => ({ Authorization: `Bearer ${user.token}` });

const RULE = {
  name: 'Sudo to root',
  description: 'Someone became root.',
  type: 'threshold',
  source: 'events',
  conditions: [{ field: 'rule_id', op: 'in', value: ['5402', '5403'] }],
  groupBy: 'src_user',
  thresholdCount: 3,
  windowMinutes: 10,
  severity: 'medium',
  mitreIds: ['T1548.003'],
};
const AUDIT_RULE = {
  ...RULE,
  name: 'Denied requests',
  source: 'audit',
  conditions: [{ field: 'action', op: 'equals', value: 'access.denied' }],
  groupBy: 'ip_address',
};

let admin: ISignedInUser;
let t1: ISignedInUser;
let t2: ISignedInUser;

const create = async (body: object = RULE, user = admin) => {
  const res = await request(app).post('/api/rules').set(as(user)).send(body).expect(201);
  return res.body.data as { id: string; version: number } & Record<string, unknown>;
};
const put = (id: string, body: object, user = admin) =>
  request(app).put(`/api/rules/${id}`).set(as(user)).send(body);
const post = (id: string, action: string, version: number, user = admin) =>
  request(app).post(`/api/rules/${id}/${action}`).set(as(user)).send({ version });

// What only the engine may write, exactly as stored.
const engineState = async (id: string) =>
  (
    await AppDataSource.query<Record<string, string | null>[]>(
      `SELECT last_event_id::text, last_audit_at::text, last_audit_id::text, last_fired_at::text,
              last_error
         FROM detection_rules WHERE id = $1`,
      [id],
    )
  )[0];
const setEngineState = (id: string) =>
  AppDataSource.query(
    `UPDATE detection_rules SET last_event_id = 41, last_error = 'relation "x" is missing',
            last_fired_at = '2026-12-12T10:00:00.123456Z' WHERE id = $1`,
    [id],
  );

const audits = (id: string) =>
  AppDataSource.query<{ action: string; actor_id: string; metadata: Record<string, unknown> }[]>(
    `SELECT action, actor_id, metadata FROM audit_logs
      WHERE target_type = 'detection_rule' AND target_id = $1 AND category = 'rule'
      ORDER BY occurred_at`,
    [id],
  );

const builtin = async (name: string) => {
  const res = await request(app).get('/api/rules').set(as(admin)).expect(200);
  const rule = (res.body.data as Record<string, unknown>[]).find((r) => r['name'] === name);
  if (!rule) throw new Error(`No rule ${name}`);
  const { id, version, enabled } = rule as { id: string; version: number; enabled: boolean };
  const definition = Object.fromEntries(Object.keys(RULE).map((key) => [key, rule[key]]));
  return { id, version, enabled, definition };
};

const newestEvent = 5000;

describe('detection rules API', () => {
  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    t1 = await addActiveUser(app, admin, 't1@example.com', 't1_analyst');
    t2 = await addActiveUser(app, admin, 't2@example.com', 't2_analyst');
    await AppDataSource.query(`SELECT security_events_ensure_partition('2026-12-12')`);
    await AppDataSource.query(
      `INSERT INTO security_events (id, event_time, alert_id, rule_id, rule_level, agent_id,
                                    agent_name, manager_name, decoder, location, event)
       OVERRIDING SYSTEM VALUE
       VALUES ($1, '2026-12-12T10:00:00Z', 'a.1', '1', 3, '001', 'h', 'm', 'd', 'l', '{}')`,
      [newestEvent],
    );
  });
  afterAll(closeDatabase);

  beforeEach(async () => {
    await AppDataSource.query('DELETE FROM alerts');
    await AppDataSource.query('DELETE FROM detection_rules WHERE NOT builtin');
  });

  describe('reading', () => {
    it('lists the built-in rules for anyone who sees alerts, without the engine cursor', async () => {
      const res = await request(app).get('/api/rules').set(as(t1)).expect(200);
      const rules = res.body.data as Record<string, unknown>[];
      expect(rules.map((r) => r['name'])).toEqual([
        'SIEMple login guessing',
        'SSH password guessing',
        'User account created or enabled',
        'Windows password guessing',
      ]);
      expect(rules[1]).toMatchObject({
        builtin: true,
        enabled: true,
        failing: false,
        thresholdCount: 5,
        recentAlerts: 0,
        createdBy: null,
      });
      expect(JSON.stringify(rules)).not.toMatch(/cursor|last_?event|last_?audit/i);
    });

    it('tells anyone who sees alerts which techniques the rules look for', async () => {
      await request(app).get('/api/rules/mitre').expect(401);
      const { id } = await create();
      wazuhRules.mockResolvedValueOnce([
        { level: 10, mitreIds: ['T1110.001'] },
        { level: 5, mitreIds: ['T1562.001'] },
      ]);
      const res = await request(app).get('/api/rules/mitre').set(as(t1)).expect(200);
      expect(res.body.data).toMatchObject({ alertLevel: 10, wazuhAvailable: true });
      const techniques = res.body.data.techniques as { id: string; rules: { name: string }[] }[];
      expect(techniques.map((t) => t.id)).toEqual(['T1098', 'T1110', 'T1136', 'T1548', 'T1685']);
      expect(techniques[1]?.rules).toHaveLength(3);
      expect(techniques[1]).toMatchObject({ wazuh: { alerting: 1, eventsOnly: 0 } });
      expect(techniques[3]).toEqual({
        id: 'T1548',
        rules: [{ id, name: 'Sudo to root', enabled: false }],
        wazuh: { alerting: 0, eventsOnly: 0 },
      });
    });

    it('needs a sign-in, and answers 404 and 400 for wrong ids', async () => {
      await request(app).get('/api/rules').expect(401);
      const missing = '00000000-0000-4000-8000-000000000099';
      const res = await request(app).get(`/api/rules/${missing}`).set(as(t1)).expect(404);
      expect(res.body.code).toBe('RULE_NOT_FOUND');
      await request(app).get('/api/rules/nope').set(as(t1)).expect(400);
    });

    it('shows why a rule fails only to people who may edit rules', async () => {
      const { id } = await create({ ...RULE, enabled: true });
      await setEngineState(id);
      for (const path of ['/api/rules', `/api/rules/${id}`]) {
        for (const [user, sees] of [
          [t1, false],
          [t2, true],
          [admin, true],
        ] as const) {
          const res = await request(app).get(path).set(as(user)).expect(200);
          const data = res.body.data as Record<string, unknown> | Record<string, unknown>[];
          const rule = Array.isArray(data) ? data.find((r) => r['id'] === id) : data;
          expect(rule?.['failing']).toBe(true);
          expect(rule && 'lastError' in rule).toBe(sees);
          expect(res.text.includes('is missing')).toBe(sees);
        }
      }
    });

    it('counts the alerts a rule raised in the last 24 hours', async () => {
      const { id } = await create();
      await AppDataSource.query(
        `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, group_key, severity, first_seen,
                             last_seen, created_at)
         SELECT 'rule', $1::text, $1::uuid, 'x', 'k' || h, 'high', now(), now(),
                now() - h * interval '1 hour' FROM unnest(ARRAY[1, 23, 25]) h`,
        [id],
      );
      const res = await request(app).get(`/api/rules/${id}`).set(as(t1)).expect(200);
      expect(res.body.data.recentAlerts).toBe(2);
    });
  });

  describe('who may write', () => {
    it('refuses Tier 1 on every write', async () => {
      const { id, version } = await create();
      await request(app).post('/api/rules').set(as(t1)).send(RULE).expect(403);
      await put(id, { ...RULE, version }, t1).expect(403);
      for (const action of ['enable', 'disable', 'archive']) {
        await post(id, action, version, t1).expect(403);
      }
      expect(await audits(id)).toHaveLength(1);
    });

    it('needs audit.view to write a custom rule over the audit log', async () => {
      await request(app).post('/api/rules').set(as(t2)).send(AUDIT_RULE).expect(403);
      const { id, version } = await create(AUDIT_RULE);
      await put(id, { ...AUDIT_RULE, thresholdCount: 9, version }, t2).expect(403);
      await put(id, { ...AUDIT_RULE, thresholdCount: 9, version }).expect(200);
    });

    it('needs audit.view to archive a custom audit rule, but not to turn it on or off', async () => {
      // Its own admin: this file is close to the limit on one person's changes a minute.
      const author = await addActiveUser(app, admin, 'admin2@example.com', 'admin');
      const { id } = await create(AUDIT_RULE, author);
      await post(id, 'archive', 0, t2).expect(403);
      expect(await audits(id)).toHaveLength(1);
      await post(id, 'enable', 0, t2).expect(200);
      await post(id, 'disable', 1, t2).expect(200);
      await post(id, 'archive', 2, author).expect(200);
      const events = await create(RULE, t2);
      await post(events.id, 'archive', 0, t2).expect(200);
    });

    it('lets Tier 2 write event rules and tune the built-in login rule', async () => {
      await create(RULE, t2);
      const login = await builtin('SIEMple login guessing');
      const body = { ...login.definition, thresholdCount: 6, version: login.version };
      const res = await put(login.id, body, t2).expect(200);
      expect(res.body.data).toMatchObject({ thresholdCount: 6, updatedBy: { id: t2.id } });
    });
  });

  describe('creating', () => {
    it('starts at the newest row, off unless asked, with its audit entry', async () => {
      const rule = await create();
      expect(rule).toMatchObject({ ...RULE, enabled: false, builtin: false, version: 0 });
      expect(rule['createdBy']).toMatchObject({ id: admin.id });
      expect(await engineState(rule.id)).toMatchObject({ last_event_id: String(newestEvent) });
      expect(await audits(rule.id)).toEqual([
        {
          action: 'rule.created',
          actor_id: admin.id,
          metadata: { after: { ...RULE, enabled: false }, version: 0 },
        },
      ]);
      const audit = await create({ ...AUDIT_RULE, enabled: true });
      expect(audit['enabled']).toBe(true);
      expect(await engineState(audit.id)).toMatchObject({ last_event_id: null });
    });

    it.each([
      ['conditions.0.field', { conditions: [{ field: 'full_log', op: 'equals', value: 'x' }] }],
      [
        'conditions.0.value',
        { conditions: [{ field: 'rule_id', op: 'equals', value: `1' OR 1` }] },
      ],
      ['conditions.0.op', { conditions: [{ field: 'rule_id', op: 'like', value: '5' }] }],
      ['thresholdCount', { thresholdCount: 1 }],
      ['groupBy', { groupBy: 'ip_address' }],
      ['mitreIds', { mitreIds: [] }],
      ['', { lastEventId: '1' }],
      ['', { builtin: true }],
    ])('answers 400 on %s: %j', async (field, over) => {
      const res = await request(app)
        .post('/api/rules')
        .set(as(admin))
        .send({ ...RULE, ...over })
        .expect(400);
      expect((res.body.data as { field: string }[]).map((e) => e.field)).toContain(field);
    });

    it('answers 409 for a taken name and past the limit', async () => {
      await create();
      const taken = await request(app).post('/api/rules').set(as(admin)).send(RULE).expect(409);
      expect(taken.body.code).toBe('RULE_NAME_TAKEN');
      await AppDataSource.query(
        `INSERT INTO detection_rules (name, type, source, conditions, group_by, severity, mitre_ids,
                                      last_event_id)
         SELECT 'Fill ' || g, 'match', 'events', '[{}]', 'agent_id', 'low', '{T1}', 0
           FROM generate_series(1, 95) g`,
      );
      const body = { ...RULE, name: 'One too many' };
      const full = await request(app).post('/api/rules').set(as(admin)).send(body).expect(409);
      expect(full.body.code).toBe('RULE_LIMIT');
    });
  });

  describe('editing', () => {
    it('saves, moves the version and records before and after', async () => {
      const { id, version } = await create();
      const edited = { ...RULE, name: 'Root often', severity: 'high' };
      const res = await put(id, { ...edited, version }).expect(200);
      expect(res.body.data).toMatchObject({ ...edited, version: 1 });
      expect((await audits(id))[1]).toMatchObject({
        action: 'rule.updated',
        metadata: { before: RULE, after: edited, version: 1 },
      });
      const stale = await put(id, { ...RULE, version }).expect(409);
      expect(stale.body.code).toBe('RULE_CHANGED_ELSEWHERE');
    });

    it('does nothing when nothing changed', async () => {
      const { id, version } = await create();
      const res = await put(id, { ...RULE, version }).expect(200);
      expect(res.body.data.version).toBe(0);
      expect(await audits(id)).toHaveLength(1);
    });

    it('keeps the type, source and grouping of a custom rule', async () => {
      const { id, version } = await create();
      for (const over of [
        { type: 'match', thresholdCount: null, windowMinutes: null },
        { groupBy: 'src_ip' },
        { source: 'audit', groupBy: 'ip_address', conditions: AUDIT_RULE.conditions },
      ]) {
        const res = await put(id, { ...RULE, ...over, version }).expect(409);
        expect(res.body.code).toBe('RULE_FIELDS_FIXED');
      }
    });

    it('lets only the count, window and severity of a built-in rule change', async () => {
      const { id, version, definition } = await builtin('SSH password guessing');
      for (const over of [
        { name: 'Mine now' },
        { description: null },
        { mitreIds: ['T1078'] },
        { conditions: [{ field: 'rule_id', op: 'equals', value: '5710' }] },
        { groupBy: 'agent_id' },
      ]) {
        const res = await put(id, { ...definition, ...over, version }).expect(409);
        expect(res.body.code).toBe('RULE_BUILTIN_LOCKED');
      }
      const tuned = { ...definition, thresholdCount: 8, windowMinutes: 20, severity: 'critical' };
      const res = await put(id, { ...tuned, version }).expect(200);
      expect(res.body.data).toMatchObject(tuned);
      expect((await post(id, 'archive', version + 1).expect(409)).body.code).toBe(
        'RULE_BUILTIN_LOCKED',
      );
    });
  });

  describe("the engine's own columns", () => {
    it('stay as they are when a rule is edited, disabled or archived', async () => {
      const { id } = await create({ ...RULE, enabled: true });
      await setEngineState(id);
      const before = await engineState(id);
      await put(id, { ...RULE, severity: 'low', version: 0 }).expect(200);
      expect(await engineState(id)).toEqual(before);
      await post(id, 'disable', 1).expect(200);
      expect(await engineState(id)).toEqual(before);
      await post(id, 'archive', 2).expect(200);
      expect(await engineState(id)).toEqual(before);
    });

    it('keep what an engine run saves while an edit is waiting', async () => {
      const { id } = await create({ ...RULE, enabled: true });
      const rules = container.get<IRuleEvaluationRepository>(TYPES.RuleEvaluationRepository);
      let edit: Promise<request.Response> | undefined;
      await rules.runBatch(async (batch) => {
        await batch.lockRule(id);
        edit = put(id, { ...RULE, severity: 'critical', version: 0 }).then((res) => res);
        // Until the edit is really waiting for the engine's lock.
        for (let i = 0; ; i++) {
          const [waiting] = await AppDataSource.query<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'
                AND query LIKE '%detection_rules%'`,
          );
          if (waiting?.n) break;
          if (i > 100) throw new Error('The edit never waited');
          await new Promise((r) => setTimeout(r, 20));
        }
        await batch.finish(id, { source: RuleSource.EVENTS, after: '5000', upTo: '7777' }, true);
      });
      const res = await edit;
      expect(res?.status).toBe(200);
      expect(res?.body.data).toMatchObject({ severity: 'critical', version: 1 });
      const after = await engineState(id);
      expect(after).toMatchObject({ last_event_id: '7777' });
      expect(after?.['last_fired_at']).not.toBeNull();
    });
  });

  describe('turning on and off', () => {
    it('changes nothing when the rule is already on, or already off', async () => {
      const { id } = await create({ ...RULE, enabled: true });
      await setEngineState(id);
      const before = await engineState(id);
      const on = await post(id, 'enable', 0).expect(200);
      expect(on.body.data).toMatchObject({ enabled: true, version: 0 });
      expect(await engineState(id)).toEqual(before);
      expect(await audits(id)).toHaveLength(1);

      await post(id, 'disable', 0).expect(200);
      const off = await post(id, 'disable', 1).expect(200);
      expect(off.body.data).toMatchObject({ enabled: false, version: 1 });
      expect((await audits(id)).map((a) => a.action)).toEqual(['rule.created', 'rule.disabled']);
    });

    it('starts an event rule at the newest event and clears its error', async () => {
      const { id } = await create();
      await setEngineState(id);
      const res = await post(id, 'enable', 0, t2).expect(200);
      expect(res.body.data).toMatchObject({ enabled: true, failing: false, lastError: null });
      expect(await engineState(id)).toMatchObject({
        last_event_id: String(newestEvent),
        last_error: null,
      });
      expect((await audits(id))[1]).toMatchObject({
        action: 'rule.enabled',
        actor_id: t2.id,
        metadata: { before: { enabled: false }, after: { enabled: true }, version: 1 },
      });
    });

    it('starts an audit rule at this moment', async () => {
      const { id } = await create(AUDIT_RULE);
      await AppDataSource.query(
        `UPDATE detection_rules SET last_audit_at = '2026-01-01T00:00:00Z' WHERE id = $1`,
        [id],
      );
      const [clock] = await AppDataSource.query<{ t: string }[]>('SELECT now()::text AS t');
      await post(id, 'enable', 0).expect(200);
      const [row] = await AppDataSource.query<{ fresh: boolean }[]>(
        `SELECT last_audit_at BETWEEN $2::timestamptz AND clock_timestamp() AS fresh
           FROM detection_rules WHERE id = $1`,
        [id, clock?.t],
      );
      expect(row?.fresh).toBe(true);
    });

    it('answers 409 to a stale version', async () => {
      const { id } = await create();
      await post(id, 'enable', 0).expect(200);
      for (const action of ['enable', 'disable', 'archive']) {
        const res = await post(id, action, 0).expect(409);
        expect(res.body.code).toBe('RULE_CHANGED_ELSEWHERE');
      }
    });
  });

  it('archives a rule for good: off, out of the list, still readable, its name free', async () => {
    const { id } = await create({ ...RULE, enabled: true });
    const res = await post(id, 'archive', 0).expect(200);
    expect(res.body.data).toMatchObject({ enabled: false, version: 1 });
    expect(res.body.data.archivedAt).not.toBeNull();
    expect((await audits(id))[1]).toMatchObject({ action: 'rule.archived' });

    const names = async (query: string) =>
      (
        (await request(app).get(`/api/rules${query}`).set(as(t1)).expect(200)).body.data as {
          name: string;
        }[]
      ).map((r) => r.name);
    expect(await names('')).not.toContain(RULE.name);
    expect(await names('?archived=true')).toEqual([RULE.name]);
    await request(app).get(`/api/rules/${id}`).set(as(t1)).expect(200);

    for (const action of ['enable', 'disable', 'archive']) {
      expect((await post(id, action, 1).expect(409)).body.code).toBe('RULE_ARCHIVED');
    }
    expect((await put(id, { ...RULE, version: 1 }).expect(409)).body.code).toBe('RULE_ARCHIVED');
    await create();
  });
});
