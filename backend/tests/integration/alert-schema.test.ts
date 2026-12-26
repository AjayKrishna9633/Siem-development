import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { insertRule } from '../helpers/detection-rules.ts';

const errorOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
    return '';
  } catch (err) {
    return (err as Error).message;
  }
};

const insertEvent = async (alertId: string): Promise<string> => {
  await AppDataSource.query(
    `SELECT security_events_ensure_partition((now() AT TIME ZONE 'UTC')::date)`,
  );
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO security_events
       (event_time, alert_id, rule_id, rule_level, agent_id, agent_name, manager_name, decoder,
        location, event)
     VALUES (now(), $1, '5712', 10, '001', 'web-01', 'wazuh-manager', 'sshd', 'journald', '{}')
     RETURNING id::text AS id`,
    [alertId],
  );
  return row?.id ?? '';
};

const insertAlert = async (overrides: Record<string, unknown> = {}): Promise<string> => {
  const values = {
    rule_id: '5712',
    rule_level: 10,
    severity: 'medium',
    agent_id: '001',
    first_seen: new Date('2026-12-12T10:00:00Z'),
    last_seen: new Date('2026-12-12T10:05:00Z'),
    last_event_id: '1',
    last_event_time: new Date('2026-12-12T10:05:00Z'),
    ...overrides,
  };
  const columns = Object.keys(values);
  const [row] = await AppDataSource.query<{ id: string }[]>(
    `INSERT INTO alerts (${columns.join(', ')})
     VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(values),
  );
  return row?.id ?? '';
};

const RULE_ALERT = {
  source: 'rule',
  rule_id: '00000000-0000-4000-8000-000000000043',
  rule_ref: '00000000-0000-4000-8000-000000000043',
  rule_name: 'SSH password guessing',
  group_key: '203.0.113.7',
};

const PREPARE_RULE_ALERTS = 1795736400000;

describe('alert tables', () => {
  beforeAll(recreateDatabase);
  afterAll(closeDatabase);

  it('starts the creation cursor at the newest event, so history is not alerted', async () => {
    // Undo CreateAlerts and every migration after it.
    const [row] = await AppDataSource.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM migrations WHERE timestamp >= 1795046400000`,
    );
    for (let i = 0; i < (row?.n ?? 0); i += 1)
      await AppDataSource.undoLastMigration({ transaction: 'each' });
    await insertEvent('before.1');
    const newest = await insertEvent('before.2');
    await AppDataSource.runMigrations({ transaction: 'each' });

    const [cursor] = await AppDataSource.query<{ last_event_id: string }[]>(
      `SELECT last_event_id::text FROM alert_checkpoints WHERE source = 'wazuh-events'`,
    );
    expect(cursor?.last_event_id).toBe(newest);
  });

  it('has one settings row with the defaults', async () => {
    const rows = await AppDataSource.query<Record<string, unknown>[]>(
      `SELECT min_level, group_window_minutes, notify_cooldown_minutes, notify_min_severity, email_enabled,
              email_recipients, telegram_enabled, telegram_token_ciphertext, version
         FROM alert_settings`,
    );
    expect(rows).toEqual([
      {
        min_level: 10,
        group_window_minutes: 15,
        notify_cooldown_minutes: 30,
        notify_min_severity: 'high',
        email_enabled: false,
        email_recipients: [],
        telegram_enabled: false,
        telegram_token_ciphertext: null,
        version: 0,
      },
    ]);
    expect(
      await errorOf(() => AppDataSource.query(`INSERT INTO alert_settings (id) VALUES (2)`)),
    ).toMatch(/CHK_alert_settings_single_row/);
    expect(
      await errorOf(() => AppDataSource.query(`UPDATE alert_settings SET min_level = 2`)),
    ).toMatch(/CHK_alert_settings_min_level/);
    expect(
      await errorOf(() =>
        AppDataSource.query(`UPDATE alert_settings SET notify_min_severity = 'urgent'`),
      ),
    ).toMatch(/CHK_alert_settings_notify_severity/);
  });

  it('refuses a rule alert whose rule does not exist', async () => {
    expect(await errorOf(() => insertAlert(RULE_ALERT))).toMatch(/FK_alerts_rule_ref/);
    await insertRule({ id: RULE_ALERT.rule_ref });
    expect(await insertAlert(RULE_ALERT)).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses alerts with an unknown status, severity or source, or a backwards span', async () => {
    expect(await errorOf(() => insertAlert({ status: 'closed' }))).toMatch(/CHK_alerts_status/);
    expect(await errorOf(() => insertAlert({ severity: 'urgent' }))).toMatch(/CHK_alerts_severity/);
    expect(await errorOf(() => insertAlert({ source: 'sigma' }))).toMatch(/CHK_alerts_source/);
    expect(await errorOf(() => insertAlert({ source: 'rule' }))).toMatch(/CHK_alerts_rule_ref/);
    expect(
      await errorOf(() => insertAlert({ first_seen: new Date('2026-12-12T11:00:00Z') })),
    ).toMatch(/CHK_alerts_seen/);
  });

  it('lets a future rules engine write an alert with its rule reference', async () => {
    const id = await insertAlert({
      source: 'rule',
      rule_id: 'siemple-login-bruteforce',
      rule_ref: RULE_ALERT.rule_ref,
      rule_name: 'SIEMple login guessing',
      group_key: '203.0.113.7',
      agent_id: null,
    });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('links an event to at most one alert', async () => {
    const first = await insertAlert();
    const second = await insertAlert();
    const time = new Date('2026-12-12T10:05:00Z');
    await AppDataSource.query(
      `INSERT INTO alert_events (alert_id, event_id, event_time) VALUES ($1, 7, $2)`,
      [first, time],
    );
    expect(
      await errorOf(() =>
        AppDataSource.query(
          `INSERT INTO alert_events (alert_id, event_id, event_time) VALUES ($1, 7, $2)`,
          [second, time],
        ),
      ),
    ).toMatch(/UQ_alert_events_wazuh_event/);
  });

  it('lets one event be in a Wazuh alert and in the alerts of several rules', async () => {
    const time = new Date('2026-12-12T10:06:00Z');
    const link = (alertId: string, source: string) =>
      AppDataSource.query(
        `INSERT INTO alert_events (alert_id, event_id, event_time, source) VALUES ($1, 8, $2, $3)`,
        [alertId, time, source],
      );
    await link(await insertAlert(), 'wazuh');
    await link(await insertAlert(RULE_ALERT), 'rule');
    await link(await insertAlert({ ...RULE_ALERT, group_key: '203.0.113.8' }), 'rule');
    const [row] = await AppDataSource.query<{ n: number }[]>(
      'SELECT count(*)::int AS n FROM alert_events WHERE event_id = 8',
    );
    expect(row?.n).toBe(3);
    const other = await insertAlert();
    expect(await errorOf(() => link(other, 'sigma'))).toMatch(/CHK_alert_events_source/);
  });

  it('lets only a rule alert go without a level or an event, and requires its name and key', async () => {
    const bare = { rule_level: null, last_event_id: null, last_event_time: null };
    expect(await insertAlert({ ...RULE_ALERT, ...bare })).toMatch(/^[0-9a-f-]{36}$/);
    for (const column of Object.keys(bare)) {
      expect(await errorOf(() => insertAlert({ [column]: null }))).toMatch(
        /CHK_alerts_(wazuh_fields|last_event)/,
      );
    }
    for (const column of ['rule_name', 'group_key']) {
      expect(await errorOf(() => insertAlert({ ...RULE_ALERT, [column]: null }))).toMatch(
        /CHK_alerts_siemple_fields/,
      );
    }
    expect(await errorOf(() => insertAlert({ ...RULE_ALERT, last_event_id: null }))).toMatch(
      /CHK_alerts_last_event/,
    );
  });

  it('keeps notes append-only', async () => {
    const alert = await insertAlert();
    await AppDataSource.query(
      `INSERT INTO alert_notes (alert_id, author_name, body) VALUES ($1, 'ada', 'Checked the host')`,
      [alert],
    );
    expect(
      await errorOf(() => AppDataSource.query(`UPDATE alert_notes SET body = 'edited'`)),
    ).toMatch(/append-only \(UPDATE rejected\)/);
    expect(await errorOf(() => AppDataSource.query(`DELETE FROM alert_notes`))).toMatch(
      /append-only \(DELETE rejected\)/,
    );
    expect(await errorOf(() => AppDataSource.query(`TRUNCATE alert_notes`))).toMatch(
      /append-only \(TRUNCATE rejected\)/,
    );
    expect(
      await errorOf(() =>
        AppDataSource.query(
          `INSERT INTO alert_notes (alert_id, author_name, body) VALUES ($1, 'ada', '')`,
          [alert],
        ),
      ),
    ).toMatch(/CHK_alert_notes_body/);
  });

  it('refuses an unknown notification channel or status', async () => {
    const alert = await insertAlert();
    expect(
      await errorOf(() =>
        AppDataSource.query(
          `INSERT INTO alert_notifications (alert_id, channel) VALUES ($1, 'sms')`,
          [alert],
        ),
      ),
    ).toMatch(/CHK_alert_notifications_channel/);
    expect(
      await errorOf(() =>
        AppDataSource.query(
          `INSERT INTO alert_notifications (alert_id, channel, status) VALUES ($1, 'email', 'queued')`,
          [alert],
        ),
      ),
    ).toMatch(/CHK_alert_notifications_status/);
  });

  // Last, since it leaves the tables without their rule alerts.
  it('refuses to go back while rule alerts exist, and restores the old schema without them', async () => {
    // The later migrations refuse too, so the rule alert is added once they are undone.
    await AppDataSource.query(
      `DELETE FROM alert_events WHERE alert_id IN (SELECT id FROM alerts WHERE source = 'rule')`,
    );
    await AppDataSource.query(`DELETE FROM alerts WHERE source = 'rule'`);
    await AppDataSource.query('DELETE FROM detection_rules WHERE NOT builtin');
    const constraint = async () =>
      (
        await AppDataSource.query<unknown[]>(
          `SELECT 1 FROM pg_constraint WHERE conname = 'UQ_alert_events_event'`,
        )
      ).length;
    const [row] = await AppDataSource.query<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM migrations WHERE timestamp > $1`,
      [PREPARE_RULE_ALERTS],
    );
    for (let i = 0; i < (row?.n ?? 0); i += 1)
      await AppDataSource.undoLastMigration({ transaction: 'each' });

    await insertAlert(RULE_ALERT);
    const undo = () => AppDataSource.undoLastMigration({ transaction: 'each' });
    expect(await errorOf(undo)).toMatch(/Cannot undo PrepareRuleAlerts: \d+ alert\(s\) raised by/);
    expect(await constraint()).toBe(0);

    await AppDataSource.query(
      `DELETE FROM alert_events WHERE alert_id IN (SELECT id FROM alerts WHERE source = 'rule')`,
    );
    await AppDataSource.query(`DELETE FROM alerts WHERE source = 'rule'`);
    await undo();
    expect(await constraint()).toBe(1);
    await AppDataSource.runMigrations({ transaction: 'each' });
    expect(await constraint()).toBe(0);
  });
});
