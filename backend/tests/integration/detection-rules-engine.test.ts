import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { container } from '../../src/infrastructure/di/container.ts';
import '../../src/infrastructure/di/index.ts';
import TYPES from '../../src/domain/constants/types.ts';
import { RuleGroupBy, RuleSource } from '../../src/domain/enums/DetectionRule.ts';
import type { ILogger } from '../../src/application/interfaces/services/logger.interface.ts';
import type { IProcessAlertEventsUseCase } from '../../src/application/interfaces/use-cases/alerts.interface.ts';
import type {
  IStoredRule,
  RuleRange,
} from '../../src/application/types/use-case/detection-rule.types.ts';
import type { IRuleEvaluationRepository } from '../../src/application/interfaces/repositories/rule-evaluation.repository.interface.ts';
import { evaluateRule } from '../../src/application/use-cases/detection-rules/evaluate-rule.ts';
import { ProcessDetectionRulesUseCase } from '../../src/application/use-cases/detection-rules/process-detection-rules.usecase.ts';
import { microsOf } from '../../src/domain/policies/micro-time.policy.ts';
import {
  AUDIT_RANGE_SQL,
  RULE_LAST_CLOSED_SQL,
  RULE_OPEN_ALERTS_SQL,
  ruleHitsQuery,
  ruleLookBackQuery,
} from '../../src/infrastructure/database/queries/rule-evaluation.query.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { insertRule } from '../helpers/detection-rules.ts';

const logs: { level: string; message: string; fields: unknown }[] = [];
const logger = {
  info: (message: string, fields: unknown) => logs.push({ level: 'info', message, fields }),
  warn: (message: string, fields: unknown) => logs.push({ level: 'warn', message, fields }),
  error: (message: string, fields: unknown) => logs.push({ level: 'error', message, fields }),
  child: () => logger,
} as unknown as ILogger;

const engine = () =>
  new ProcessDetectionRulesUseCase(
    container.get(TYPES.RuleEvaluationRepository),
    container.get(TYPES.AlertSettingsRepository),
    logger,
  );
const tick = () => engine().execute();

const BASE = Date.UTC(2026, 11, 12, 9, 0);
// Microsecond text for a minute, plus extra microseconds.
const at = (minute: number, micros = 0): string => {
  const ms = new Date(BASE + minute * 60_000).toISOString().slice(0, 19);
  return `${ms}.${String(micros).padStart(6, '0')}Z`;
};

interface IEventInput {
  micros?: number;
  ruleId?: string;
  agentId?: string;
  srcIp?: string | null;
  location?: string;
  level?: number;
}

const ATTACKER = '203.0.113.7';
let seq = 0;
const event = async (minute: number, e: IEventInput = {}): Promise<string> => {
  const agentId = e.agentId ?? '001';
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO security_events
       (event_time, alert_id, rule_id, rule_level, agent_id, agent_name, manager_name, decoder,
        location, src_ip, event)
     VALUES ($1, $2, $3, $4, $5, $6, 'wazuh-manager', 'sshd', $7, $8, '{}')
     RETURNING id::text AS id`,
    [
      at(minute, e.micros),
      `rule.${++seq}`,
      e.ruleId ?? '5760',
      e.level ?? 5,
      agentId,
      `host-${agentId}`,
      e.location ?? 'journald',
      e.srcIp === undefined ? ATTACKER : e.srcIp,
    ],
  );
  return row?.id ?? '';
};
const events = async (minutes: number[], e: IEventInput = {}) => {
  for (const minute of minutes) await event(minute, e);
};

const newestEvent = async () =>
  (
    await AppDataSource.query<{ id: string }[]>(
      'SELECT coalesce(max(id), 0)::text AS id FROM security_events',
    )
  )[0]?.id;

const sshRule = async (over: Record<string, unknown> = {}) =>
  insertRule({
    name: 'SSH test',
    type: 'threshold',
    conditions: JSON.stringify([{ field: 'rule_id', op: 'in', value: ['5710', '5760'] }]),
    group_by: 'src_ip',
    threshold_count: 5,
    window_minutes: 10,
    enabled: true,
    last_event_id: await newestEvent(),
    ...over,
  });

const matchRule = async (over: Record<string, unknown> = {}) =>
  insertRule({
    name: 'Match test',
    conditions: JSON.stringify([{ field: 'rule_id', op: 'equals', value: '5902' }]),
    enabled: true,
    last_event_id: await newestEvent(),
    ...over,
  });

const auditRule = (over: Record<string, unknown> = {}) =>
  insertRule({
    name: 'Audit test',
    type: 'threshold',
    source: 'audit',
    conditions: JSON.stringify([{ field: 'action', op: 'equals', value: 'auth.login.failure' }]),
    group_by: 'ip_address',
    threshold_count: 3,
    window_minutes: 5,
    enabled: true,
    last_event_id: null,
    last_audit_at: at(-60),
    last_audit_id: '00000000-0000-0000-0000-000000000000',
    ...over,
  });

const login = (time: string, ip: string) =>
  AppDataSource.query(
    `INSERT INTO audit_logs (occurred_at, action, category, outcome, ip_address)
     VALUES ($1, 'auth.login.failure', 'auth', 'failure', $2)`,
    [time, ip],
  );

interface IRow {
  id: string;
  key: string;
  count: number;
  agent_id: string | null;
  status: string;
  first: string;
  last: string;
  links: number;
}
const alerts = (key?: string) =>
  AppDataSource.query<IRow[]>(
    `SELECT id, group_key AS key, count, agent_id, status,
            to_char(first_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS first,
            to_char(last_seen AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS last,
            (SELECT count(*)::int FROM alert_events l
              WHERE l.alert_id = alerts.id AND l.source = 'rule') AS links
       FROM alerts
      WHERE source = 'rule' AND ($1::text IS NULL OR group_key = $1)
      ORDER BY first_seen, group_key`,
    [key ?? null],
  );
const close = (status = 'resolved') =>
  AppDataSource.query('UPDATE alerts SET status = $1', [status]);

const ruleRow = async (id: string) =>
  (
    await AppDataSource.query<Record<string, unknown>[]>(
      `SELECT version, last_error, last_event_id::text AS cursor, last_fired_at, updated_at
         FROM detection_rules WHERE id = $1`,
      [id],
    )
  )[0];

const explain = async (sql: string, params: unknown[]): Promise<string> => {
  const runner = AppDataSource.createQueryRunner();
  try {
    await runner.startTransaction();
    await runner.query('SET LOCAL enable_seqscan = off');
    const rows = (await runner.query(`EXPLAIN ${sql}`, params)) as { 'QUERY PLAN': string }[];
    return rows.map((r) => r['QUERY PLAN']).join('\n');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
};

describe('the detection rules engine', () => {
  beforeAll(async () => {
    await recreateDatabase();
    for (const day of ['2026-12-05', '2026-12-12']) {
      await AppDataSource.query('SELECT security_events_ensure_partition($1::date)', [day]);
    }
  });
  afterAll(closeDatabase);

  beforeEach(async () => {
    logs.length = 0;
    for (const table of ['alert_notifications', 'alert_events', 'alerts', 'security_events']) {
      await AppDataSource.query(`DELETE FROM ${table}`);
    }
    await AppDataSource.query('DELETE FROM detection_rules WHERE NOT builtin');
    await AppDataSource.query('UPDATE detection_rules SET enabled = false');
    await AppDataSource.query(
      `UPDATE alert_settings SET group_window_minutes = 15, notify_cooldown_minutes = 30,
              notify_min_severity = 'high', email_enabled = false, email_recipients = '{}'`,
    );
  });

  describe('threshold rules', () => {
    it('raise nothing below the count or wider than the window, and one alert at it', async () => {
      await sshRule();
      await events([0, 1, 2, 3]);
      await tick();
      expect(await alerts()).toEqual([]);

      await event(11);
      await tick();
      expect(await alerts()).toEqual([]);

      await events([4, 5]);
      expect(await tick()).toMatchObject({ alertsCreated: 1, alertsUpdated: 0 });
      expect(await alerts()).toMatchObject([{ key: ATTACKER, agent_id: '001', status: 'new' }]);
    });

    it.each([
      ['in one tick', false],
      ['one tick per event', true],
    ])('keep an uneven slow attack in one alert, read %s', async (_name, each) => {
      const id = await sshRule({ window_minutes: 60 });
      for (const minute of [0, 1, 2, 3, 25, 45]) {
        await event(minute);
        if (each) await tick();
      }
      if (!each) await tick();
      expect(await alerts()).toMatchObject([
        { count: 6, links: 6, first: at(0), last: at(45), key: ATTACKER },
      ]);
      expect((await ruleRow(id))?.['last_fired_at']).not.toBeNull();
    });

    it('count the same lines from journald and auth.log once', async () => {
      await sshRule();
      for (const location of ['journald', '/var/log/auth.log']) {
        await events([0, 1, 2, 3], { location });
      }
      await tick();
      expect(await alerts()).toEqual([]);
      for (const location of ['journald', '/var/log/auth.log']) await event(4, { location });
      await tick();
      expect(await alerts()).toMatchObject([{ count: 10, links: 10 }]);
    });

    it('add up several hosts, and then name no agent', async () => {
      await sshRule({ threshold_count: 6 });
      await events([0, 1, 2], { location: '/var/log/auth.log' });
      await events([0, 1], { agentId: '002', location: '/var/log/secure' });
      await tick();
      expect(await alerts()).toEqual([]);
      await event(2, { agentId: '002', location: '/var/log/secure' });
      await tick();
      expect(await alerts()).toMatchObject([{ count: 6, agent_id: null }]);
    });

    it('name the agent until another one joins the alert', async () => {
      await sshRule();
      await events([0, 1, 2, 3, 4]);
      await tick();
      expect(await alerts()).toMatchObject([{ agent_id: '001' }]);
      await event(5, { agentId: '002' });
      await tick();
      expect(await alerts()).toMatchObject([{ agent_id: null, count: 6 }]);
      await event(6);
      await tick();
      expect(await alerts()).toMatchObject([{ agent_id: null, count: 7 }]);
    });

    it.each(['resolved', 'false_positive'])(
      'after an alert is %s, need a full count of new events',
      async (status) => {
        await sshRule();
        await events([0, 1, 2, 3, 4]);
        await tick();
        await close(status);
        await event(5);
        await tick();
        expect(await alerts()).toHaveLength(1);
        await events([6, 7, 8]);
        await tick();
        expect(await alerts()).toHaveLength(1);
        await event(9);
        await tick();
        expect(await alerts()).toMatchObject([
          { status, count: 5 },
          { status: 'new', count: 5, first: at(5) },
        ]);
      },
    );

    it("never count a closed alert's own last event again, to the microsecond", async () => {
      await sshRule({ threshold_count: 2 });
      await event(0, { micros: 123_100 });
      await event(0, { micros: 123_456 });
      await tick();
      expect(await alerts()).toMatchObject([{ last: at(0, 123_456) }]);
      await close();
      await event(1);
      await tick();
      expect(await alerts()).toHaveLength(1);
      // One microsecond after the closed alert is new.
      await event(0, { micros: 123_457 });
      await tick();
      expect(await alerts()).toHaveLength(2);
    });

    it('keep a long attack in one alert, and change nothing when run again', async () => {
      const id = await sshRule();
      for (let minute = 0; minute < 60; minute += 6) {
        await events([minute, minute + 1, minute + 2, minute + 3, minute + 4]);
        await tick();
      }
      const before = [await alerts(), await ruleRow(id)];
      expect(before[0]).toMatchObject([{ count: 50, links: 50 }]);
      expect(await tick()).toMatchObject({ alertsCreated: 0, alertsUpdated: 0 });
      expect([await alerts(), await ruleRow(id)]).toEqual(before);
    });

    it('still fire on events stored late, with old times', async () => {
      await sshRule();
      await event(0);
      await tick();
      const week = -7 * 24 * 60;
      await events([0, 1, 2, 3, 4].map((m) => week + m));
      await event(1);
      await tick();
      expect(await alerts()).toMatchObject([{ count: 5, first: at(week) }]);
    });

    it('count events from before the rule was enabled, once a new one arrives', async () => {
      await events([0, 1, 2, 3, 4]);
      await sshRule();
      await tick();
      expect(await alerts()).toEqual([]);
      await event(5);
      await tick();
      expect(await alerts()).toMatchObject([{ count: 6 }]);
    });

    it('group each loopback address by agent, IPv4 and IPv6, and skip events with no IP', async () => {
      await sshRule({ threshold_count: 3 });
      for (const srcIp of ['127.0.0.1', '::1', '127.0.1.1']) {
        await events([0, 1], { srcIp });
        await events([0, 1], { srcIp, agentId: '002' });
      }
      await events([0, 1, 2, 3], { srcIp: null });
      await tick();
      expect(await alerts()).toEqual([]);
      await event(2, { srcIp: '::1' });
      await event(2, { srcIp: '127.0.0.1', agentId: '002' });
      await tick();
      expect((await alerts()).map((a) => a.key)).toEqual([
        '127.0.0.1 (agent 002)',
        '::1 (agent 001)',
      ]);
    });
  });

  describe('match rules', () => {
    it('raise an alert on the first event and group repeats', async () => {
      await matchRule();
      await event(0, { ruleId: '5902', srcIp: null });
      await tick();
      expect(await alerts()).toMatchObject([{ key: '001', count: 1, agent_id: '001' }]);
      await event(10, { ruleId: '5902' });
      await event(40, { ruleId: '5902' });
      await tick();
      expect((await alerts()).map((a) => a.count)).toEqual([2, 1]);
    });

    it("raise an alert for an event older than a closed alert's last one", async () => {
      await matchRule();
      await event(30, { ruleId: '5902' });
      await tick();
      await close();
      await event(29, { ruleId: '5902' });
      await tick();
      expect(await alerts()).toMatchObject([
        { status: 'new', count: 1, last: at(29) },
        { status: 'resolved', count: 1, last: at(30) },
      ]);
    });
  });

  describe('audit rules', () => {
    it('count rows in the same millisecond once each, within a tick and across ticks', async () => {
      const ip = '198.51.100.1';
      const id = await auditRule({ last_audit_at: at(0, 500_000) });
      await login(at(0, 500_100), ip);
      await login(at(0, 500_200), ip);
      await tick();
      expect(await alerts(ip)).toEqual([]);
      const [saved] = await AppDataSource.query<{ exact: boolean }[]>(
        'SELECT last_audit_at = $2::timestamptz AS exact FROM detection_rules WHERE id = $1',
        [id, at(0, 500_200)],
      );
      expect(saved?.exact).toBe(true);

      await login(at(0, 500_300), ip);
      await tick();
      expect(await alerts(ip)).toMatchObject([
        { count: 3, links: 0, agent_id: null, first: at(0, 500_100), last: at(0, 500_300) },
      ]);

      await login(at(0, 500_301), ip);
      await tick();
      await tick();
      expect(await alerts(ip)).toMatchObject([{ count: 4, last: at(0, 500_301) }]);
    });

    it('count each row once when many share a microsecond', async () => {
      const ip = '198.51.100.2';
      await auditRule({ last_audit_at: at(100) });
      for (let i = 0; i < 4; i++) await login(at(101, 7), ip);
      await tick();
      await tick();
      expect(await alerts(ip)).toMatchObject([{ count: 4 }]);
    });

    it('raise nothing for one more row after closing, and wait out rows still settling', async () => {
      const ip = '198.51.100.3';
      await auditRule({ last_audit_at: at(200) });
      for (const minute of [201, 202, 203]) await login(at(minute), ip);
      await tick();
      await close();
      await login(at(204), ip);
      await tick();
      expect(await alerts(ip)).toHaveLength(1);

      const fresh = '198.51.100.4';
      const [now] = await AppDataSource.query<{ t: Date }[]>('SELECT now() AS t');
      const recent = `${now?.t.toISOString().slice(0, 23)}000Z`;
      for (let i = 0; i < 3; i++) await login(recent, fresh);
      await tick();
      expect(await alerts(fresh)).toEqual([]);
    });
  });

  it('lets an event be in a Wazuh alert and in a rule alert, each with its own count', async () => {
    await sshRule();
    await AppDataSource.query('UPDATE alert_settings SET min_level = 5');
    await AppDataSource.query('UPDATE alert_checkpoints SET last_event_id = 0');
    await events([0, 1, 2, 3, 4]);
    await tick();
    await container.get<IProcessAlertEventsUseCase>(TYPES.ProcessAlertEventsUseCase).execute();
    const rows = await AppDataSource.query<{ source: string; count: number; links: number }[]>(
      `SELECT source, count, (SELECT count(*)::int FROM alert_events WHERE alert_id = a.id) AS links
         FROM alerts a ORDER BY source`,
    );
    expect(rows).toEqual([
      { source: 'rule', count: 5, links: 5 },
      { source: 'wazuh', count: 5, links: 5 },
    ]);
  });

  it('announces a new alert once per cooldown and key, and holds a burst for the digest', async () => {
    await AppDataSource.query(
      `UPDATE alert_settings SET email_enabled = true, email_recipients = '{soc@example.com}',
              notify_digest = true, digest_threshold = 2`,
    );
    await matchRule();
    const alert = (minute: number, agentId: string) => event(minute, { ruleId: '5902', agentId });
    await alert(0, '001');
    expect(await tick()).toMatchObject({ alertsCreated: 1, notificationsQueued: 1 });
    // Past the join window, so a new alert, but the rule and agent were announced just now.
    await alert(60, '001');
    expect(await tick()).toMatchObject({ alertsCreated: 1, notificationsQueued: 0 });
    for (const agent of ['002', '003', '004']) await alert(0, agent);
    expect(await tick()).toMatchObject({ alertsCreated: 3, notificationsQueued: 3 });
    const [held] = await AppDataSource.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM alert_notifications WHERE context->>'digest' = 'true'`,
    );
    expect(held?.n).toBeGreaterThan(0);
  });

  it('keeps a failing rule apart: logged once, retried from its place, logged when it works', async () => {
    const broken = await matchRule({
      name: 'Broken',
      conditions: JSON.stringify([{ field: 'nope', op: 'equals', value: 'x' }]),
    });
    const working = await matchRule({ name: 'Working' });
    const start = await ruleRow(broken);
    await event(0, { ruleId: '5902' });

    expect(await tick()).toMatchObject({ failed: 1, alertsCreated: 1 });
    await tick();
    await tick();
    const failed = await ruleRow(broken);
    expect(failed?.['last_error']).toMatch(/This field is not available/);
    expect(failed).toMatchObject({ version: 0, cursor: start?.['cursor'] });
    expect((await ruleRow(working))?.['last_error']).toBeNull();
    expect(logs).toEqual([
      {
        level: 'error',
        message: 'Detection rule failed',
        fields: { ruleId: broken, ruleName: 'Broken', reason: failed?.['last_error'] },
      },
    ]);

    await AppDataSource.query(
      `UPDATE detection_rules
          SET conditions = '[{"field": "rule_id", "op": "equals", "value": "5902"}]' WHERE id = $1`,
      [broken],
    );
    expect(await tick()).toMatchObject({ failed: 0, alertsCreated: 1 });
    await tick();
    expect(await ruleRow(broken)).toMatchObject({
      last_error: null,
      version: 0,
      updated_at: start?.['updated_at'],
    });
    expect(logs.slice(1)).toEqual([
      {
        level: 'info',
        message: 'Detection rule works again',
        fields: { ruleId: broken, ruleName: 'Broken' },
      },
    ]);
  });

  it('raises one alert when two engines run at once', async () => {
    await sshRule();
    await events([0, 1, 2, 3, 4]);
    await Promise.all([tick(), tick(), tick()]);
    expect(await alerts()).toMatchObject([{ count: 5, links: 5 }]);
  });

  it('reads a backlog longer than one batch', async () => {
    await sshRule();
    await AppDataSource.query(
      `INSERT INTO security_events (event_time, alert_id, rule_id, rule_level, agent_id, agent_name,
                                    manager_name, decoder, location, src_ip, event)
       SELECT $1::timestamptz + g * interval '50 ms', 'bulk.' || g, '5760', 5, '001', 'h', 'm', 'd',
              'journald', $2, '{}'
         FROM generate_series(1, 12000) g`,
      [at(0), ATTACKER],
    );
    await tick();
    expect(await alerts()).toMatchObject([{ count: 12000, links: 12000 }]);
  });

  it('judges only rows up to the end of the batch, even when it looks back', async () => {
    const rules = container.get<IRuleEvaluationRepository>(TYPES.RuleEvaluationRepository);
    const evaluate = (id: string, range: RuleRange) =>
      rules.runBatch(async (batch) => {
        const rule = await batch.lockRule(id);
        if (!rule) throw new Error('No rule');
        return evaluateRule(batch, rule, range, 15);
      });

    const events = await sshRule({ threshold_count: 3 });
    const [first, second, third] = [await event(0), await event(1), await event(2)];
    const source = RuleSource.EVENTS;
    const after = String(Number(first) - 1);
    expect(await evaluate(events, { source, after, upTo: second })).toEqual([]);
    expect(await evaluate(events, { source, after, upTo: third })).toHaveLength(1);

    const audit = await auditRule();
    for (const minute of [401, 402, 403]) await login(at(minute), '198.51.100.5');
    const from = { at: at(400), id: '00000000-0000-0000-0000-000000000000' };
    const until = (minute: number) => ({
      at: at(minute),
      id: 'ffffffff-ffff-ffff-ffff-ffffffffffff',
    });
    const rows = { source: RuleSource.AUDIT, after: from } as const;
    expect(await evaluate(audit, { ...rows, upTo: until(402) })).toEqual([]);
    expect(await evaluate(audit, { ...rows, upTo: until(403) })).toHaveLength(1);
  });

  it('ignores disabled rules', async () => {
    await matchRule({ enabled: false });
    await event(0, { ruleId: '5902' });
    expect(await tick()).toMatchObject({ rules: 0, alertsCreated: 0 });
  });

  it.each([
    ['SSH password guessing', '5760', 5],
    ['User account created or enabled', '60109', 1],
    ['Windows password guessing', '60122', 5],
  ])('runs the built-in rule "%s"', async (name, ruleId, count) => {
    await AppDataSource.query(
      'UPDATE detection_rules SET enabled = true, last_event_id = $2 WHERE name = $1',
      [name, await newestEvent()],
    );
    await events([0, 1, 2, 3, 4].slice(0, count), { ruleId });
    expect(await tick()).toMatchObject({ failed: 0, alertsCreated: 1 });
  });

  it('runs the built-in rule "SIEMple login guessing"', async () => {
    const ip = '198.51.100.9';
    await AppDataSource.query(
      `UPDATE detection_rules SET enabled = true, last_audit_at = $1
        WHERE name = 'SIEMple login guessing'`,
      [at(300)],
    );
    for (const minute of [301, 302, 303, 304, 305]) await login(at(minute), ip);
    expect(await tick()).toMatchObject({ failed: 0 });
    expect(await alerts(ip)).toMatchObject([{ count: 5 }]);
  });

  it('reads through indexes', async () => {
    const rule = {
      id: '00000000-0000-4000-8000-000000000001',
      source: RuleSource.EVENTS,
      conditions: [{ field: 'rule_id', op: 'in', value: ['5710', '5760'] }],
      groupBy: RuleGroupBy.SRC_IP,
    } as unknown as IStoredRule;
    const range = { source: RuleSource.EVENTS, after: '1', upTo: '100' } as const;
    const span = { first: microsOf(at(0)), last: microsOf(at(20)) };

    const hits = ruleHitsQuery(rule, range);
    const hitsPlan = await explain(hits.sql, hits.params);
    expect(hitsPlan).toMatch(/Index/);
    expect(hitsPlan).not.toMatch(/Seq Scan/);

    const back = ruleLookBackQuery(rule, range, [ATTACKER], span);
    const backPlan = await explain(back.sql, back.params);
    expect(backPlan).toMatch(/Index/);
    expect(backPlan).not.toMatch(/Seq Scan/);
    // Only the day the span is in.
    expect(backPlan).not.toMatch(/p20261205/);

    expect(await explain(RULE_OPEN_ALERTS_SQL, [rule.id, [ATTACKER], at(0), at(20)])).toMatch(
      /IDX_alerts_/,
    );
    expect(await explain(RULE_LAST_CLOSED_SQL, [rule.id, [ATTACKER]])).toMatch(
      /IDX_alerts_rule_group/,
    );
    expect(await explain(AUDIT_RANGE_SQL, [at(0), rule.id, 5000, 10])).toMatch(
      /IDX_audit_logs_occurred_at/,
    );
  });
});
