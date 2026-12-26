import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import { insertRule } from '../helpers/detection-rules.ts';

const errorOf = async (run: () => Promise<unknown>): Promise<string> => {
  try {
    await run();
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
  return '';
};

const undo = () => AppDataSource.undoLastMigration({ transaction: 'each' });
const redo = () => AppDataSource.runMigrations({ transaction: 'each' });

describe('detection rules table', () => {
  beforeAll(recreateDatabase);
  afterAll(closeDatabase);

  it('starts with four built-in rules, the Windows one off until it is confirmed', async () => {
    const rules = await AppDataSource.query<Record<string, unknown>[]>(
      `SELECT name, type, source, group_by, threshold_count, window_minutes, severity, mitre_ids,
              enabled, builtin FROM detection_rules ORDER BY id`,
    );
    const builtin = { severity: 'high', builtin: true };
    expect(rules).toEqual([
      {
        ...builtin,
        name: 'SIEMple login guessing',
        type: 'threshold',
        source: 'audit',
        group_by: 'ip_address',
        threshold_count: 5,
        window_minutes: 5,
        mitre_ids: ['T1110'],
        enabled: true,
      },
      {
        ...builtin,
        name: 'SSH password guessing',
        type: 'threshold',
        source: 'events',
        group_by: 'src_ip',
        threshold_count: 5,
        window_minutes: 10,
        mitre_ids: ['T1110'],
        enabled: true,
      },
      {
        ...builtin,
        name: 'User account created or enabled',
        type: 'match',
        source: 'events',
        group_by: 'agent_id',
        threshold_count: null,
        window_minutes: null,
        mitre_ids: ['T1136', 'T1098'],
        enabled: true,
      },
      {
        ...builtin,
        name: 'Windows password guessing',
        type: 'threshold',
        source: 'events',
        group_by: 'src_ip',
        threshold_count: 5,
        window_minutes: 10,
        mitre_ids: ['T1110'],
        enabled: false,
      },
    ]);
  });

  it('starts the built-in rules at the newest event, so history raises nothing', async () => {
    await undo();
    await AppDataSource.query(`SELECT security_events_ensure_partition('2026-12-12')`);
    const [event] = await AppDataSource.query<{ id: string }[]>(
      `INSERT INTO security_events (event_time, alert_id, rule_id, rule_level, agent_id, agent_name,
                                    manager_name, decoder, location, event)
       VALUES ('2026-12-12T10:00:00Z', 'old.1', '5710', 5, '001', 'web-01', 'm', 'sshd', 'l', '{}')
       RETURNING id::text AS id`,
    );
    await redo();
    const cursors = await AppDataSource.query<{ id: string }[]>(
      `SELECT DISTINCT last_event_id::text AS id FROM detection_rules WHERE source = 'events'`,
    );
    expect(cursors).toEqual([{ id: event?.id }]);
  });

  it.each([
    ['name', { name: ' ' }],
    ['type', { type: 'sequence' }],
    ['source', { source: 'syslog' }],
    ['severity', { severity: 'urgent' }],
    ['conditions', { conditions: '[]' }],
    ['conditions', { conditions: '{}' }],
    ['conditions', { conditions: JSON.stringify([1, 2, 3, 4, 5, 6]) }],
    ['group_by', { group_by: 'ip_address' }],
    ['threshold', { threshold_count: 5 }],
    ['threshold', { type: 'threshold' }],
    ['threshold', { type: 'threshold', threshold_count: 1, window_minutes: 5 }],
    ['threshold', { type: 'threshold', threshold_count: 5, window_minutes: 1441 }],
    ['mitre', { mitre_ids: [] }],
    ['archived', { archived_at: new Date(), enabled: true }],
    ['archived', { archived_at: new Date(), builtin: true }],
    ['cursor', { last_event_id: null }],
  ])('refuses a bad %s: %j', async (check, over) => {
    // Checks run in name order, so a value may break an earlier one that depends on it.
    expect(await errorOf(() => insertRule(over))).toMatch(
      check === 'source' || check === 'type'
        ? /CHK_detection_rules_/
        : new RegExp(`CHK_detection_rules_${check}`),
    );
  });

  it('keeps names unique among rules that are not archived', async () => {
    const id = await insertRule({ name: 'Mine' });
    expect(await errorOf(() => insertRule({ name: 'Mine' }))).toMatch(/UQ_detection_rules_name/);
    await AppDataSource.query('UPDATE detection_rules SET archived_at = now() WHERE id = $1', [id]);
    expect(await insertRule({ name: 'Mine' })).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('refuses to go back while custom rules or rule alerts exist, and works without', async () => {
    expect(await errorOf(undo)).toMatch(/0 alert\(s\) raised .* and 2 custom rule\(s\) exist/);
    await AppDataSource.query('DELETE FROM detection_rules WHERE NOT builtin');
    await AppDataSource.query(
      `INSERT INTO alerts (source, rule_id, rule_ref, rule_name, group_key, severity, first_seen,
                           last_seen)
       SELECT 'rule', id, id, name, 'k', 'high', now(), now() FROM detection_rules LIMIT 1`,
    );
    expect(await errorOf(undo)).toMatch(/1 alert\(s\) raised .* and 0 custom rule\(s\) exist/);
    await AppDataSource.query('DELETE FROM alerts');
    await undo();
    const [table] = await AppDataSource.query<{ t: string | null }[]>(
      `SELECT to_regclass('detection_rules') AS t`,
    );
    expect(table?.t).toBeNull();
    await redo();
  });
});
