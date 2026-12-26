import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { container } from '../../src/infrastructure/di/container.ts';
import '../../src/infrastructure/di/index.ts';
import TYPES from '../../src/domain/constants/types.ts';
import type { IProcessAlertEventsUseCase } from '../../src/application/interfaces/use-cases/alerts.interface.ts';
import {
  ALERT_CANDIDATES_SQL,
  LINKED_KEYS_SQL,
  RULE_LAST_NOTIFIED_SQL,
  WAZUH_LAST_NOTIFIED_SQL,
  OPEN_ALERT_SQL,
} from '../../src/infrastructure/database/queries/alert-creation.query.ts';
import type { IEventPartitionRepository } from '../../src/application/interfaces/repositories/event-partition.repository.interface.ts';
import { PostgresNewAlertNotificationQueue } from '../../src/infrastructure/database/repositories/alert-notification-queue.ts';
import { AlertSource } from '../../src/domain/enums/AlertSource.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { insertRule } from '../helpers/detection-rules.ts';

const processor = () => container.get<IProcessAlertEventsUseCase>(TYPES.ProcessAlertEventsUseCase);

const BASE = Date.UTC(2026, 11, 12, 9, 0);
const at = (minute: number) => new Date(BASE + minute * 60_000);

interface IEventInput {
  minute: number;
  ruleId?: string;
  level?: number;
  agentId?: string;
  agentName?: string;
  mitre?: string[];
  alertId?: string;
  description?: string;
}

let seq = 0;
const insertEvent = async (e: IEventInput): Promise<string> => {
  const time = at(e.minute);
  await AppDataSource.query(`SELECT security_events_ensure_partition($1::date)`, [
    time.toISOString().slice(0, 10),
  ]);
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO security_events
       (event_time, alert_id, rule_id, rule_level, rule_description, mitre_ids, agent_id,
        agent_name, manager_name, decoder, location, event)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'wazuh-manager', 'sshd', 'journald', '{}')
     ON CONFLICT DO NOTHING
     RETURNING id::text AS id`,
    [
      time,
      e.alertId ?? `test.${++seq}`,
      e.ruleId ?? '5712',
      e.level ?? 10,
      e.description ?? 'sshd: brute force trying to get access to the system.',
      e.mitre ?? ['T1110'],
      e.agentId ?? '001',
      e.agentName ?? 'web-01',
    ],
  );
  return row?.id ?? '';
};

interface IAlertRow {
  id: string;
  rule_id: string;
  rule_level: number;
  severity: string;
  agent_id: string;
  count: number;
  first_seen: Date;
  last_seen: Date;
  last_event_id: string;
  status: string;
  mitre_ids: string[];
  version: number;
  notified_at: Date | null;
}

const alerts = () =>
  AppDataSource.query<IAlertRow[]>(
    `SELECT id, rule_id, rule_level, severity, agent_id, count, first_seen, last_seen,
            last_event_id::text AS last_event_id, status, mitre_ids, version, notified_at
       FROM alerts ORDER BY first_seen, rule_id, agent_id`,
  );

const links = async (alertId: string) =>
  (
    await AppDataSource.query<{ n: number }[]>(
      'SELECT count(*)::int AS n FROM alert_events WHERE alert_id = $1',
      [alertId],
    )
  )[0]?.n;

const cursor = async () =>
  (
    await AppDataSource.query<{ id: string }[]>(
      `SELECT last_event_id::text AS id FROM alert_checkpoints WHERE source = 'wazuh-events'`,
    )
  )[0]?.id;

const notifications = () =>
  AppDataSource.query<{ alert_id: string; channel: string; status: string }[]>(
    'SELECT alert_id, channel, status FROM alert_notifications ORDER BY channel',
  );

const RULE_REF = '00000000-0000-4000-8000-000000000042';

const insertRuleAlert = async (): Promise<string> => {
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, group_key, severity, first_seen,
                         last_seen)
     VALUES ('rule', $1::text, $1::uuid, 'SSH password guessing', '203.0.113.7', 'high', $2, $2)
     RETURNING id`,
    [RULE_REF, at(0)],
  );
  return row?.id ?? '';
};

const linkToRule = (alertId: string, eventId: string, time: Date) =>
  AppDataSource.query(
    `INSERT INTO alert_events (alert_id, event_id, event_time, source) VALUES ($1, $2, $3, 'rule')`,
    [alertId, eventId, time],
  );

// The plan with sequential scans off, as these tables hold only a few rows here.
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

const settings = (sql: string) => AppDataSource.query(`UPDATE alert_settings SET ${sql}`);

describe('creating alerts from new events', () => {
  beforeAll(async () => {
    await recreateDatabase();
    await insertRule({ id: RULE_REF });
  });
  afterAll(closeDatabase);

  beforeEach(async () => {
    await AppDataSource.query('DELETE FROM alert_notifications');
    await AppDataSource.query('DELETE FROM alert_events');
    await AppDataSource.query('DELETE FROM alerts');
    await AppDataSource.query('DELETE FROM security_events');
    await AppDataSource.query(`UPDATE alert_checkpoints SET last_event_id = 0`);
    await settings(
      `min_level = 10, group_window_minutes = 15, notify_cooldown_minutes = 30,
       notify_min_severity = 'high', email_enabled = false, email_recipients = '{}', telegram_enabled = false,
       telegram_chat_id = NULL, telegram_token_ciphertext = NULL`,
    );
  });

  it('turns an event at or above the threshold into an alert, and ignores one below', async () => {
    await insertEvent({ minute: 0, level: 9, ruleId: '5710' });
    const id = await insertEvent({ minute: 1, level: 10 });

    const result = await processor().execute();
    expect(result).toMatchObject({ eventsRead: 1, alertsCreated: 1, eventsLinked: 1 });
    const [alert, ...rest] = await alerts();
    expect(rest).toEqual([]);
    expect(alert).toMatchObject({
      rule_id: '5712',
      rule_level: 10,
      severity: 'medium',
      agent_id: '001',
      count: 1,
      status: 'new',
      last_event_id: id,
      mitre_ids: ['T1110'],
      version: 0,
    });
    expect(alert?.first_seen).toEqual(at(1));
    expect(await cursor()).toBe(id);
  });

  it('groups repeats of a rule on an agent within the window, across runs', async () => {
    await insertEvent({ minute: 0 });
    await insertEvent({ minute: 10 });
    await processor().execute();
    const last = await insertEvent({ minute: 24 });
    const result = await processor().execute();

    expect(result).toMatchObject({ alertsCreated: 0, alertsUpdated: 1, eventsLinked: 1 });
    const [alert, ...rest] = await alerts();
    expect(rest).toEqual([]);
    expect(alert).toMatchObject({ count: 3, last_event_id: last, version: 0 });
    expect(alert?.first_seen).toEqual(at(0));
    expect(alert?.last_seen).toEqual(at(24));
    expect(await links(alert?.id ?? '')).toBe(3);
  });

  it('opens a new alert after a quiet gap longer than the window', async () => {
    await insertEvent({ minute: 0 });
    await insertEvent({ minute: 16 });
    await processor().execute();
    expect((await alerts()).map((a) => a.count)).toEqual([1, 1]);
  });

  it('keeps rules and agents apart', async () => {
    await insertEvent({ minute: 0 });
    await insertEvent({ minute: 1, agentId: '002', agentName: 'db-01' });
    await insertEvent({ minute: 2, ruleId: '5760' });
    await processor().execute();
    expect((await alerts()).map((a) => `${a.rule_id}@${a.agent_id}`)).toEqual([
      '5712@001',
      '5712@002',
      '5760@001',
    ]);
  });

  it.each(['resolved', 'false_positive'])(
    'opens a new alert for a match after the open one is %s',
    async (status) => {
      await insertEvent({ minute: 0 });
      await processor().execute();
      await AppDataSource.query('UPDATE alerts SET status = $1', [status]);
      await insertEvent({ minute: 2 });
      await processor().execute();

      const rows = await alerts();
      expect(rows.map((a) => [a.status, a.count])).toEqual([
        [status, 1],
        ['new', 1],
      ]);
    },
  );

  it('never counts an event twice, whether re-read or re-ingested', async () => {
    await insertEvent({ minute: 0, alertId: 'dup.1' });
    await insertEvent({ minute: 1 });
    await processor().execute();

    // The ingest service re-reading the same alert inserts nothing.
    expect(await insertEvent({ minute: 0, alertId: 'dup.1' })).toBe('');
    // The job re-reading the same ids (as after a restored cursor) links nothing new.
    await AppDataSource.query(`UPDATE alert_checkpoints SET last_event_id = 0`);
    const again = await processor().execute();

    expect(again).toMatchObject({ eventsRead: 2, eventsLinked: 0, alertsCreated: 0 });
    const [alert] = await alerts();
    expect(alert?.count).toBe(2);
    expect(await links(alert?.id ?? '')).toBe(2);
  });

  it('loses nothing when a batch fails part-way', async () => {
    await insertEvent({ minute: 0 });
    await insertEvent({ minute: 1 });
    await AppDataSource.query(`
      CREATE FUNCTION fail_cursor() RETURNS trigger AS $$
      BEGIN RAISE EXCEPTION 'simulated crash'; END; $$ LANGUAGE plpgsql`);
    await AppDataSource.query(`
      CREATE TRIGGER fail_cursor BEFORE UPDATE ON alert_checkpoints
      FOR EACH ROW EXECUTE FUNCTION fail_cursor()`);
    try {
      await expect(processor().execute()).rejects.toThrow(/simulated crash/);
      expect(await alerts()).toEqual([]);
      expect(await cursor()).toBe('0');
    } finally {
      await AppDataSource.query('DROP TRIGGER fail_cursor ON alert_checkpoints');
      await AppDataSource.query('DROP FUNCTION fail_cursor()');
    }

    await processor().execute();
    const [alert] = await alerts();
    expect(alert?.count).toBe(2);
  });

  it('moves the cursor past events that are all below the threshold', async () => {
    await insertEvent({ minute: 0, level: 3 });
    const last = await insertEvent({ minute: 1, level: 5 });
    const result = await processor().execute();
    expect(result).toMatchObject({ batches: 1, eventsRead: 0, alertsCreated: 0 });
    expect(await cursor()).toBe(last);
  });

  it('reads the threshold and the window from the settings', async () => {
    await settings('min_level = 12, group_window_minutes = 1');
    await insertEvent({ minute: 0, level: 10 });
    await insertEvent({ minute: 0, level: 12, ruleId: '100001' });
    await insertEvent({ minute: 3, level: 12, ruleId: '100001' });
    await processor().execute();
    expect((await alerts()).map((a) => [a.rule_id, a.count, a.severity])).toEqual([
      ['100001', 1, 'high'],
      ['100001', 1, 'high'],
    ]);
  });

  describe('notifications', () => {
    const channelsOn = () =>
      settings(
        `email_enabled = true, email_recipients = '{soc@example.com}', telegram_enabled = true,
         telegram_chat_id = '-100123', telegram_token_ciphertext = 'x'`,
      );

    it('queues one per enabled channel for a new high or critical alert', async () => {
      await channelsOn();
      await insertEvent({ minute: 0, level: 12, ruleId: '100001' });
      await insertEvent({ minute: 1, level: 15, ruleId: '100002' });
      await insertEvent({ minute: 2, level: 10 });
      const result = await processor().execute();

      expect(result.notificationsQueued).toBe(4);
      const rows = await alerts();
      const notified = rows.filter((a) => a.notified_at !== null).map((a) => a.rule_id);
      expect(notified.sort()).toEqual(['100001', '100002']);
      expect((await notifications()).map((n) => `${n.channel}:${n.status}`).sort()).toEqual([
        'email:pending',
        'email:pending',
        'telegram:pending',
        'telegram:pending',
      ]);
    });

    it('announces medium alerts once the notification severity is lowered', async () => {
      await channelsOn();
      await settings(`notify_min_severity = 'medium'`);
      await insertEvent({ minute: 0, level: 10, ruleId: '5712' });
      await insertEvent({ minute: 1, level: 6, ruleId: '5710' });
      await settings('min_level = 3');
      const result = await processor().execute();

      expect(result.notificationsQueued).toBe(2);
      const notified = (await alerts()).filter((a) => a.notified_at !== null);
      expect(notified.map((a) => a.rule_id)).toEqual(['5712']);
    });

    it('does not announce repeats grouped into an alert', async () => {
      await channelsOn();
      await insertEvent({ minute: 0, level: 12, ruleId: '100001' });
      await processor().execute();
      await insertEvent({ minute: 5, level: 12, ruleId: '100001' });
      await processor().execute();
      expect(await notifications()).toHaveLength(2);
    });

    it('holds the announcement of a reopened rule within the cooldown', async () => {
      await channelsOn();
      await insertEvent({ minute: 0, level: 12, ruleId: '100001' });
      await processor().execute();
      await AppDataSource.query(`UPDATE alerts SET status = 'resolved'`);
      await insertEvent({ minute: 2, level: 12, ruleId: '100001' });
      await processor().execute();

      expect(await alerts()).toHaveLength(2);
      expect(await notifications()).toHaveLength(2);

      await settings('notify_cooldown_minutes = 0');
      await AppDataSource.query(`UPDATE alerts SET status = 'resolved'`);
      await insertEvent({ minute: 4, level: 12, ruleId: '100001' });
      await processor().execute();
      expect(await notifications()).toHaveLength(4);
    });

    it('queues only the channels that are fully set up, and nothing when none are', async () => {
      await settings(`telegram_enabled = true, telegram_chat_id = '-100123'`);
      await insertEvent({ minute: 0, level: 12, ruleId: '100001' });
      await processor().execute();
      expect(await notifications()).toEqual([]);
      expect((await alerts())[0]?.notified_at).toBeNull();

      await settings(`email_enabled = true, email_recipients = '{soc@example.com}'`);
      await insertEvent({ minute: 0, level: 12, ruleId: '100002' });
      await processor().execute();
      expect((await notifications()).map((n) => n.channel)).toEqual(['email']);
    });
  });

  it("still raises a Wazuh alert for an event that is in a SIEMple rule's alert", async () => {
    const id = await insertEvent({ minute: 0 });
    const ruleAlert = await insertRuleAlert();
    await linkToRule(ruleAlert, id, at(0));

    const result = await processor().execute();
    expect(result).toMatchObject({ alertsCreated: 1, eventsLinked: 1 });
    const wazuh = (await alerts()).find((a) => a.id !== ruleAlert);
    expect(wazuh).toMatchObject({ rule_id: '5712', count: 1 });
    expect(await links(wazuh?.id ?? '')).toBe(1);
    expect(await links(ruleAlert)).toBe(1);
  });

  it('drops old links of both kinds, by the index on event time', async () => {
    const old = new Date('2026-01-01T00:00:00Z');
    await insertEvent({ minute: 0 });
    await processor().execute();
    const [wazuh] = await alerts();
    await AppDataSource.query(
      'INSERT INTO alert_events (alert_id, event_id, event_time) VALUES ($1, 999998, $2)',
      [wazuh?.id, old],
    );
    await linkToRule(await insertRuleAlert(), '999998', old);
    const partitions = container.get<IEventPartitionRepository>(TYPES.EventPartitionRepository);
    expect(await partitions.purgeAlertLinksBefore('2026-06-01')).toBe(2);
    expect(
      await explain(`DELETE FROM alert_events WHERE event_time < $1::date`, ['2026-06-01']),
    ).toMatch(/IDX_alert_events_event/);
  });

  it('finds linked events by the index that covers Wazuh links only', async () => {
    expect(await explain(LINKED_KEYS_SQL, [[at(0)], ['1']])).toMatch(/UQ_alert_events_wazuh_event/);
  });

  it('keeps the cooldowns of Wazuh rules and SIEMple rules apart, each by its own index', async () => {
    const ruleAlert = await insertRuleAlert();
    await AppDataSource.query('UPDATE alerts SET notified_at = $2 WHERE id = $1', [
      ruleAlert,
      at(3),
    ]);
    const queue = new PostgresNewAlertNotificationQueue(AppDataSource.manager);
    const rule = { source: AlertSource.RULE, ruleRef: RULE_REF } as const;
    expect(await queue.lastNotifiedAt({ ...rule, groupKey: '203.0.113.7' })).toEqual(at(3));
    expect(await queue.lastNotifiedAt({ ...rule, groupKey: '203.0.113.8' })).toBeNull();
    expect(
      await queue.lastNotifiedAt({ source: AlertSource.WAZUH, ruleId: RULE_REF, agentId: '001' }),
    ).toBeNull();

    expect(await explain(WAZUH_LAST_NOTIFIED_SQL, ['5712', '001'])).toMatch(/IDX_alerts_notified/);
    expect(await explain(RULE_LAST_NOTIFIED_SQL, [RULE_REF, '203.0.113.7'])).toMatch(
      /IDX_alerts_rule_notified/,
    );
  });

  it('drops links to events past the retention, keeping the alert', async () => {
    await insertEvent({ minute: 0 });
    await processor().execute();
    const [alert] = await alerts();
    await AppDataSource.query(
      `INSERT INTO alert_events (alert_id, event_id, event_time) VALUES ($1, 999999, '2026-01-01')`,
      [alert?.id],
    );
    const partitions = container.get<IEventPartitionRepository>(TYPES.EventPartitionRepository);
    expect(await partitions.purgeAlertLinksBefore('2026-06-01')).toBe(1);
    expect(await links(alert?.id ?? '')).toBe(1);
    expect(await alerts()).toHaveLength(1);
  });

  it('reads candidates by the events primary key, and the open alert by its index', async () => {
    await insertEvent({ minute: 0 });
    const runner = AppDataSource.createQueryRunner();
    try {
      await runner.startTransaction();
      await runner.query('SET LOCAL enable_seqscan = off');
      const plan = async (sql: string, params: unknown[]) =>
        ((await runner.query(`EXPLAIN ${sql}`, params)) as { 'QUERY PLAN': string }[])
          .map((p) => p['QUERY PLAN'])
          .join('\n');
      expect(await plan(ALERT_CANDIDATES_SQL, ['0', '100', 10])).toMatch(
        /Index Scan using security_events_p\d{8}_pkey/,
      );
      expect(await plan(OPEN_ALERT_SQL, ['5712', '001', at(0)])).toMatch(/IDX_alerts_open_group/);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
