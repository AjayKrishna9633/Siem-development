import request from 'supertest';
import type { Express } from 'express';
import { EntityManager } from 'typeorm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  IPreviewDetectionRuleUseCase,
  IProcessDetectionRulesUseCase,
} from '../../src/application/interfaces/use-cases/detection-rules.interface.ts';
import type { IRulePreviewLimits } from '../../src/application/types/use-case/detection-rule.types.ts';
import type { IRuleDefinition } from '../../src/domain/types/detection-rule.types.ts';

const { default: app } = (await import('../../src/app.ts')) as { default: Express };
const { container } = await import('../../src/infrastructure/di/container.ts');
const { default: TYPES } = await import('../../src/domain/constants/types.ts');
const { UserRole } = await import('../../src/domain/enums/UserRole.ts');
const { AppDataSource } = await import('../../src/infrastructure/database/data-source.ts');
const { PostgresRulePreviewRepository } =
  await import('../../src/infrastructure/database/repositories/rule-preview.repository.ts');
const { closeDatabase, recreateDatabase } = await import('../helpers/database.ts');
const { insertRule } = await import('../helpers/detection-rules.ts');
const { addActiveUser, setupFirstAdmin } = await import('../helpers/users.ts');
type ISignedInUser = Awaited<ReturnType<typeof setupFirstAdmin>>;

const HOUR = 60;
const DAY = 24 * HOUR;
const ATTACKER = '203.0.113.7';

// Taken once, so events a minute apart stay exactly that.
let base = Date.now();
const ago = (minutes: number) => new Date(base - minutes * 60_000).toISOString();

const MATCH = {
  name: 'Blocked address',
  description: null,
  type: 'match',
  source: 'events',
  conditions: [{ field: 'rule_id', op: 'equals', value: '5712' }],
  groupBy: 'src_ip',
  thresholdCount: null,
  windowMinutes: null,
  severity: 'high',
  mitreIds: ['T1110'],
} as unknown as IRuleDefinition;
const THRESHOLD = {
  ...MATCH,
  name: 'Failed logins',
  type: 'threshold',
  thresholdCount: 3,
  windowMinutes: 10,
} as IRuleDefinition;
// The audit log can't be cleared between tests, so each test has its own address in it.
let auditIp = '';
const auditMatch = (): IRuleDefinition =>
  ({
    ...MATCH,
    name: 'Login guessing',
    source: 'audit',
    conditions: [
      { field: 'action', op: 'equals', value: 'auth.login.failure' },
      { field: 'ip_address', op: 'equals', value: auditIp },
    ],
    groupBy: 'ip_address',
  }) as unknown as IRuleDefinition;
const auditThreshold = () =>
  ({
    ...auditMatch(),
    type: 'threshold',
    thresholdCount: 3,
    windowMinutes: 10,
  }) as IRuleDefinition;

let seq = 0;
const event = (minutesAgo: number, srcIp: string | null = ATTACKER, ruleId = '5712') =>
  AppDataSource.query(
    `INSERT INTO security_events (event_time, alert_id, rule_id, rule_level, agent_id, agent_name,
                                  manager_name, decoder, location, src_ip, event)
     VALUES ($1, $2, $3, 10, '001', 'host', 'wazuh-manager', 'sshd', 'journald', $4, '{}')`,
    [ago(minutesAgo), `preview.${++seq}`, ruleId, srcIp],
  );
const events = async (minutesAgo: number[], srcIp?: string | null) => {
  for (const minutes of minutesAgo) await event(minutes, srcIp);
};
const failedLogins = async (minutesAgo: number[]) => {
  for (const minutes of minutesAgo) {
    await AppDataSource.query(
      `INSERT INTO audit_logs (occurred_at, action, category, outcome, ip_address)
       VALUES ($1, 'auth.login.failure', 'auth', 'failure', $2)`,
      [ago(minutes), auditIp],
    );
  }
};

const run = (definition: IRuleDefinition, role = UserRole.ADMIN) =>
  container
    .get<IPreviewDetectionRuleUseCase>(TYPES.PreviewDetectionRuleUseCase)
    .execute({ actor: { userId: admin.id, role }, definition });
const send = (user: ISignedInUser, body: object = MATCH) =>
  request(app)
    .post('/api/rules/preview')
    .set({ Authorization: `Bearer ${user.token}` })
    .send(body);

// The real query with a smaller cap or timeout.
const withLimits = (over: Partial<IRulePreviewLimits>) => {
  const real = PostgresRulePreviewRepository.prototype.recentMatches;
  vi.spyOn(PostgresRulePreviewRepository.prototype, 'recentMatches').mockImplementation(function (
    this: InstanceType<typeof PostgresRulePreviewRepository>,
    rule,
    limits,
  ) {
    return real.call(this, rule, { ...limits, ...over });
  });
};

let admin: ISignedInUser;

describe('testing a detection rule on the last 7 days', () => {
  beforeAll(async () => {
    await recreateDatabase();
    admin = await setupFirstAdmin(app);
    await AppDataSource.query(
      `SELECT security_events_ensure_partition((now() AT TIME ZONE 'UTC')::date - n)
         FROM generate_series(-1, 12) n`,
    );
  });
  afterAll(closeDatabase);

  beforeEach(async () => {
    base = Date.now();
    for (const table of ['alert_notifications', 'alert_events', 'alerts', 'security_events']) {
      await AppDataSource.query(`DELETE FROM ${table}`);
    }
    await AppDataSource.query('DELETE FROM detection_rules WHERE NOT builtin');
    await AppDataSource.query('UPDATE detection_rules SET enabled = false');
    auditIp = `198.51.100.${++seq}`;
    await AppDataSource.query('UPDATE alert_settings SET group_window_minutes = 15');
  });
  afterEach(() => vi.restoreAllMocks());

  describe('what it counts', () => {
    it('groups the events of a match rule into alerts, newest samples first', async () => {
      await events([3 * DAY, 3 * DAY - 5, 2 * HOUR]);
      await event(HOUR, '203.0.113.8');
      await event(HOUR, null);
      await event(HOUR, ATTACKER, '1002');
      const preview = await run(MATCH);
      expect(preview).toMatchObject({ alertCount: 3, eventCount: 4, partial: false });
      expect(preview.samples).toEqual([
        { groupKey: '203.0.113.8', ...span(HOUR, HOUR), eventCount: 1 },
        { groupKey: ATTACKER, ...span(2 * HOUR, 2 * HOUR), eventCount: 1 },
        { groupKey: ATTACKER, ...span(3 * DAY, 3 * DAY - 5), eventCount: 2 },
      ]);
    });

    it('counts only the windows of a threshold rule that reach the count', async () => {
      await events([5 * DAY, 5 * DAY - 1, 5 * DAY - 2, 5 * DAY - 4]);
      await events([2 * DAY, 2 * DAY - 1]);
      await events([HOUR, HOUR - 1, HOUR - 2], '203.0.113.8');
      const preview = await run(THRESHOLD);
      expect(preview).toMatchObject({ alertCount: 2, eventCount: 9 });
      expect(preview.samples.map((s) => [s.groupKey, s.eventCount])).toEqual([
        ['203.0.113.8', 3],
        [ATTACKER, 4],
      ]);
    });

    it('reads the audit log for match and threshold rules', async () => {
      await failedLogins([DAY, DAY - 1, DAY - 2, HOUR]);
      expect(await run(auditMatch())).toMatchObject({ alertCount: 2, eventCount: 4 });
      expect(await run(auditThreshold())).toMatchObject({
        alertCount: 1,
        eventCount: 4,
        samples: [{ groupKey: auditIp, eventCount: 3 }],
      });
    });

    it.each([
      ['match', () => MATCH],
      ['threshold', () => THRESHOLD],
      ['audit match', auditMatch],
      ['audit threshold', auditThreshold],
    ])('agrees with the live engine on a rule: %s', async (_, make) => {
      const definition = make();
      const minutes = [6 * DAY, 6 * DAY - 9, 6 * DAY - 20, 6 * DAY - 21, 90, 70, 68, 65, 40];
      if (definition.source === 'audit') await failedLogins(minutes);
      else await events(minutes);
      const preview = await run(definition);

      await insertRule({
        name: definition.name,
        type: definition.type,
        source: definition.source,
        conditions: JSON.stringify(definition.conditions),
        group_by: definition.groupBy,
        threshold_count: definition.thresholdCount,
        window_minutes: definition.windowMinutes,
        enabled: true,
        ...(definition.source === 'audit'
          ? { last_event_id: null, last_audit_at: ago(7 * DAY), last_audit_id: ZERO }
          : {}),
      });
      await container
        .get<IProcessDetectionRulesUseCase>(TYPES.ProcessDetectionRulesUseCase)
        .execute();
      const raised = await AppDataSource.query<{ count: number }[]>(
        `SELECT count FROM alerts WHERE source = 'rule' ORDER BY last_seen DESC`,
      );
      expect(raised.length).toBeGreaterThan(0);
      expect(preview.alertCount).toBe(raised.length);
      expect(preview.samples.map((s) => s.eventCount)).toEqual(raised.map((a) => a.count));
    });

    it('uses the grouping window from the settings', async () => {
      await events([100, 80, 60]);
      expect((await run(MATCH)).alertCount).toBe(3);
      await AppDataSource.query('UPDATE alert_settings SET group_window_minutes = 30');
      expect((await run(MATCH)).alertCount).toBe(1);
    });

    it('shows at most 5 alerts and counts all', async () => {
      for (let i = 1; i <= 7; i++) await event(i, `203.0.113.${i}`);
      const preview = await run(MATCH);
      expect(preview.alertCount).toBe(7);
      expect(preview.samples.map((s) => s.groupKey)).toEqual(
        [1, 2, 3, 4, 5].map((i) => `203.0.113.${i}`),
      );
    });
  });

  describe('what it leaves alone', () => {
    // An open alert and a closed one, over the very events the preview reads.
    const withAlerts = async (definition: IRuleDefinition) => {
      const id = await insertRule({
        name: definition.name,
        type: definition.type,
        group_by: definition.groupBy,
        threshold_count: definition.thresholdCount,
        window_minutes: definition.windowMinutes,
        enabled: true,
      });
      await events([2 * DAY, 2 * DAY - 1, 2 * DAY - 2]);
      await events([HOUR, HOUR - 1, HOUR - 2]);
      const engine = container.get<IProcessDetectionRulesUseCase>(
        TYPES.ProcessDetectionRulesUseCase,
      );
      expect(await engine.execute()).toMatchObject({ failed: 0, alertsCreated: 2 });
      await AppDataSource.query(
        `UPDATE alerts SET status = 'resolved'
          WHERE id = (SELECT id FROM alerts ORDER BY last_seen DESC LIMIT 1)`,
      );
      return id;
    };
    const state = async () => {
      const out: Record<string, unknown> = {};
      for (const table of ['alerts', 'alert_events', 'alert_notifications', 'detection_rules']) {
        out[table] = await AppDataSource.query(
          `SELECT to_jsonb(t)::text AS row FROM ${table} t ORDER BY 1`,
        );
      }
      return out;
    };

    it.each([
      ['match', MATCH],
      ['threshold', THRESHOLD],
    ])('gives the full count for a %s rule that has open and closed alerts', async (_, rule) => {
      await withAlerts(rule);
      expect(await run(rule)).toMatchObject({ alertCount: 2, eventCount: 6 });
    });

    it('changes no alert, link, notification or rule', async () => {
      await withAlerts(MATCH);
      const before = await state();
      expect(before['alerts']).toHaveLength(2);
      expect(before['alert_events']).toHaveLength(6);
      await send(admin).expect(200);
      expect(await state()).toEqual(before);
    });

    it('runs in a read-only transaction with a time limit, and never reads alerts', async () => {
      const real = EntityManager.prototype.query;
      const seen: { sql: string; readOnly: unknown; timeout: unknown }[] = [];
      vi.spyOn(EntityManager.prototype, 'query').mockImplementation(async function (
        this: EntityManager,
        sql: string,
        params?: unknown[],
      ) {
        if (/security_events/.test(sql)) {
          const [row] = (await real.call(
            this,
            `SELECT current_setting('transaction_read_only') AS ro,
                    current_setting('statement_timeout') AS timeout`,
          )) as { ro: string; timeout: string }[];
          seen.push({ sql, readOnly: row?.ro, timeout: row?.timeout });
        }
        return real.call(this, sql, params);
      } as typeof real);
      await event(HOUR);
      await run(MATCH);
      expect(seen).toHaveLength(2);
      for (const { sql, readOnly, timeout } of seen) {
        expect([readOnly, timeout]).toEqual(['on', '5s']);
        expect(sql).not.toMatch(/FOR UPDATE|\balerts\b/);
      }
    });
  });

  describe('the period', () => {
    it('ignores what is older than 7 days, also when it was stored late', async () => {
      await events([7 * DAY + 30, 7 * DAY + 5]);
      await events([7 * DAY - 5, HOUR]);
      // The newest id, but an old event.
      await event(9 * DAY);
      await failedLogins([8 * DAY, 7 * DAY + 5, HOUR]);
      const preview = await run(MATCH);
      expect(preview).toMatchObject({ alertCount: 2, eventCount: 2 });
      expect(preview.to - preview.from).toBe(7 * DAY * 60_000_000);
      expect(await run(auditMatch())).toMatchObject({ alertCount: 1, eventCount: 1 });
    });

    it('starts at the oldest stored event when there are fewer than 7 days of them', async () => {
      await events([2 * DAY, HOUR], '203.0.113.8');
      expect((await run(MATCH)).from).toBe(micros(2 * DAY));
    });

    it('is the full 7 days, with nothing in it, when no event is stored', async () => {
      const preview = await run(THRESHOLD);
      expect(preview).toMatchObject({ alertCount: 0, eventCount: 0, partial: false, samples: [] });
      expect(preview.to - preview.from).toBe(7 * DAY * 60_000_000);
    });

    it('is partial over the cap, keeping the newest', async () => {
      await events([5 * DAY, 4 * DAY, 3 * DAY, HOUR]);
      withLimits({ MAX_MATCHES: 3 });
      const preview = await run(MATCH);
      expect(preview).toMatchObject({ alertCount: 3, eventCount: 3, partial: true });
      expect(preview.from).toBe(micros(4 * DAY));
    });

    it('is not partial with exactly as many matches as the cap', async () => {
      await events([5 * DAY, 4 * DAY, HOUR]);
      withLimits({ MAX_MATCHES: 3 });
      expect(await run(MATCH)).toMatchObject({ eventCount: 3, partial: false });
    });

    it('skips the daily partitions before it', async () => {
      await event(HOUR);
      const plans: string[] = [];
      const real = EntityManager.prototype.query;
      vi.spyOn(EntityManager.prototype, 'query').mockImplementation(async function (
        this: EntityManager,
        sql: string,
        params?: unknown[],
      ) {
        if (/FROM security_events e/.test(sql)) {
          const rows = (await real.call(this, `EXPLAIN ${sql}`, params)) as Record<
            string,
            string
          >[];
          plans.push(rows.map((r) => r['QUERY PLAN']).join('\n'));
        }
        return real.call(this, sql, params);
      } as typeof real);
      await run(MATCH);
      const partition = (days: number) =>
        `security_events_p${ago(days * DAY)
          .slice(0, 10)
          .replaceAll('-', '')}`;
      expect(plans).toHaveLength(1);
      expect(plans[0]).toContain(partition(0));
      expect(plans[0]).toContain(partition(7));
      for (const days of [8, 9, 10, 11]) expect(plans[0]).not.toContain(partition(days));
    });
  });

  describe('the endpoint', () => {
    it('answers with ISO times and saves no rule', async () => {
      await events([HOUR, HOUR - 1]);
      const res = await send(admin).expect(200);
      expect(res.body.data).toEqual({
        alertCount: 1,
        eventCount: 2,
        partial: false,
        period: { from: ago(HOUR), to: expect.stringMatching(/^\d{4}-.*\.\d{3}Z$/) },
        samples: [
          { groupKey: ATTACKER, firstSeen: ago(HOUR), lastSeen: ago(HOUR - 1), eventCount: 2 },
        ],
      });
      const [row] = await AppDataSource.query<{ n: number }[]>(
        'SELECT count(*)::int AS n FROM detection_rules WHERE NOT builtin',
      );
      expect(row?.n).toBe(0);
    });

    it('needs a sign-in and rules.edit, and audit.view for any audit rule', async () => {
      const t1 = await addActiveUser(app, admin, 't1@example.com', 't1_analyst');
      const t2 = await addActiveUser(app, admin, 't2@example.com', 't2_analyst');
      await request(app).post('/api/rules/preview').send(MATCH).expect(401);
      await send(t1).expect(403);
      await send(t2).expect(200);
      await send(t2, auditMatch()).expect(403);
      // Also one Tier 2 may tune.
      const res = await request(app)
        .get('/api/rules')
        .set({ Authorization: `Bearer ${t2.token}` });
      const login = (res.body.data as Record<string, unknown>[]).find(
        (r) => r['name'] === 'SIEMple login guessing',
      );
      const body = Object.fromEntries(Object.keys(MATCH).map((key) => [key, login?.[key]]));
      await send(t2, body).expect(403);
      await send(admin, body).expect(200);
      await expect(run(MATCH, UserRole.T1_ANALYST)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('validates like creating a rule', async () => {
      const res = await send(admin, { ...MATCH, name: '', groupBy: 'ip_address' }).expect(400);
      const fields = (res.body.data as { field: string }[]).map((d) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['name', 'groupBy']));
      await send(admin, { ...MATCH, enabled: true }).expect(400);
    });

    it('answers 422 with its own code when the database takes too long', async () => {
      withLimits({ STATEMENT_TIMEOUT_MS: 100 });
      const blocker = AppDataSource.createQueryRunner();
      await blocker.startTransaction();
      try {
        await blocker.query('LOCK TABLE security_events IN ACCESS EXCLUSIVE MODE');
        const res = await send(admin).expect(422);
        expect(res.body).toMatchObject({
          code: 'RULE_PREVIEW_TIMEOUT',
          message: 'Testing this rule took too long. Narrow the conditions and try again',
        });
      } finally {
        await blocker.rollbackTransaction();
        await blocker.release();
      }
      // The limit was for that transaction only.
      await send(admin).expect(200);
    });

    it('allows 10 a minute per person', async () => {
      const busy = await addActiveUser(app, admin, 'busy@example.com', 't2_analyst');
      for (let i = 0; i < 10; i++) await send(busy).expect(200);
      const res = await send(busy).expect(429);
      expect(res.body.message).toBe('Too many rule tests. Wait a minute and try again');
      // Other rule requests have their own limits.
      await request(app)
        .get('/api/rules')
        .set({ Authorization: `Bearer ${busy.token}` })
        .expect(200);
    });
  });
});

const ZERO = '00000000-0000-0000-0000-000000000000';
const micros = (minutesAgo: number) => (base - minutesAgo * 60_000) * 1000;
const span = (first: number, last: number) => ({
  firstSeen: micros(first),
  lastSeen: micros(last),
});
