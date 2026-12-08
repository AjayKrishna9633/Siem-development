import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { syncIngestRolePassword } from '../../src/infrastructure/database/ingest-role.ts';
import { PostgresEventPartitionRepository } from '../../src/infrastructure/database/repositories/event-partition.repository.ts';
import { MaintainEventPartitionsUseCase } from '../../src/application/use-cases/events/maintain-event-partitions.usecase.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';

const PASSWORD = 'test-ingest-password-0123456789';
const silent = new PinoLogger(
  createRootLogger({ service: 'test', level: 'silent', pretty: false }),
);
const PERMISSION_DENIED = '42501';
const NO_PARTITION = '23514';

const ingestUrl = (password = PASSWORD): string => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? '');
  url.username = 'siemple_ingest';
  url.password = password;
  return url.toString();
};

const utcDay = (offsetDays = 0): string =>
  new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

// The columns the ingest service writes, for one event on the given day.
const eventValues = (alertId: string, day: string) => [
  `${day}T10:00:00.000Z`,
  alertId,
  '5712',
  10,
  'sshd: brute force trying to get access to the system. Non existent user.',
  ['syslog', 'sshd', 'authentication_failures'],
  ['T1110'],
  ['Credential Access'],
  '001',
  'web-01',
  '10.0.0.5',
  'wazuh-manager',
  'sshd',
  '/var/log/auth.log',
  '203.0.113.9',
  'nobody8',
  null,
  JSON.stringify({ id: alertId, rule: { id: '5712', level: 10 } }),
];

const INSERT = `
  INSERT INTO security_events
    (event_time, alert_id, rule_id, rule_level, rule_description, rule_groups, mitre_ids,
     mitre_tactics, agent_id, agent_name, agent_ip, manager_name, decoder, location, src_ip,
     src_user, dst_user, event)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
  ON CONFLICT DO NOTHING`;

const errorCode = async (run: () => Promise<unknown>): Promise<string | undefined> => {
  try {
    await run();
    return undefined;
  } catch (err) {
    return (err as { code?: string }).code;
  }
};

const partitions = new PostgresEventPartitionRepository(AppDataSource);

describe('security_events and the siemple_ingest role', () => {
  let ingest: pg.Client;

  beforeAll(async () => {
    await recreateDatabase();
    await syncIngestRolePassword(AppDataSource, PASSWORD, silent);
    ingest = new pg.Client({ connectionString: ingestUrl() });
    await ingest.connect();
  });

  afterAll(async () => {
    await ingest?.end();
    await closeDatabase();
  });

  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE security_events, ingest_checkpoints');
  });

  it('lets the role create a day partition through the function only, once', async () => {
    const day = utcDay();
    const first = await ingest.query('SELECT security_events_ensure_partition($1) AS c', [day]);
    const again = await ingest.query('SELECT security_events_ensure_partition($1) AS c', [day]);
    expect(first.rows[0].c).toBe(true);
    expect(again.rows[0].c).toBe(false);
    // The partition belongs to the owner, not to siemple_ingest.
    const [owner] = await AppDataSource.query<{ owner: string }[]>(
      `SELECT pg_get_userbyid(relowner) AS owner FROM pg_class WHERE relname = $1`,
      [`security_events_p${day.replaceAll('-', '')}`],
    );
    expect(owner?.owner).not.toBe('siemple_ingest');
    expect(
      await errorCode(() =>
        ingest.query(`CREATE TABLE security_events_p20000101 PARTITION OF security_events
                      FOR VALUES FROM ('2000-01-01') TO ('2000-01-02')`),
      ),
    ).toBe(PERMISSION_DENIED);
  });

  it('refuses days more than a week ahead or ten years back', async () => {
    for (const day of [utcDay(8), utcDay(-3661)]) {
      expect(
        await errorCode(() => ingest.query('SELECT security_events_ensure_partition($1)', [day])),
      ).toBe('22023');
    }
  });

  it('inserts events, ignores the same alert twice, and needs the day partition', async () => {
    const day = utcDay();
    await partitions.ensure(day);
    await ingest.query(INSERT, eventValues('1796470071.562411', day));
    const repeat = await ingest.query(INSERT, eventValues('1796470071.562411', day));
    expect(repeat.rowCount).toBe(0);
    const [row] = await AppDataSource.query<{ n: string }[]>(
      'SELECT count(*) AS n FROM security_events',
    );
    expect(row?.n).toBe('1');

    // No partition for that day: the insert fails rather than landing somewhere unexpected.
    expect(await errorCode(() => ingest.query(INSERT, eventValues('1.0', '2001-01-01')))).toBe(
      NO_PARTITION,
    );
  });

  it("can't read, change or delete events, or touch other tables", async () => {
    const day = utcDay();
    await partitions.ensure(day);
    await ingest.query(INSERT, eventValues('1796470071.1', day));
    const part = `security_events_p${day.replaceAll('-', '')}`;
    for (const sql of [
      'SELECT * FROM security_events',
      `SELECT * FROM ${part}`,
      `UPDATE security_events SET rule_level = 0`,
      'DELETE FROM security_events',
      'TRUNCATE security_events',
      `DROP TABLE ${part}`,
      'SELECT * FROM users',
      'SELECT * FROM audit_logs',
      'SELECT * FROM pending_agents',
    ]) {
      expect(await errorCode(() => ingest.query(sql)), sql).toBe(PERMISSION_DENIED);
    }
  });

  it('keeps its checkpoint', async () => {
    await ingest.query(
      `INSERT INTO ingest_checkpoints (source, file, "offset") VALUES ('wazuh-alerts', $1, $2)
       ON CONFLICT (source) DO UPDATE SET file = EXCLUDED.file, "offset" = EXCLUDED."offset",
         updated_at = now()`,
      ['2026/Dec/ossec-alerts-05.json', 673952],
    );
    const res = await ingest.query('SELECT file, "offset" FROM ingest_checkpoints');
    expect(res.rows).toEqual([{ file: '2026/Dec/ossec-alerts-05.json', offset: '673952' }]);
    expect(await errorCode(() => ingest.query(`DELETE FROM ingest_checkpoints`))).toBe(
      PERMISSION_DENIED,
    );
  });

  it('cannot log in once INGEST_DB_PASSWORD is removed', async () => {
    await syncIngestRolePassword(AppDataSource, undefined, silent);
    const client = new pg.Client({ connectionString: ingestUrl() });
    await expect(client.connect()).rejects.toThrow();
    await syncIngestRolePassword(AppDataSource, PASSWORD, silent);
  });
});

describe('event partition maintenance against the database', () => {
  beforeAll(async () => {
    await recreateDatabase();
  });

  afterAll(async () => {
    await closeDatabase();
  });

  it('creates the coming days and drops expired days with their events', async () => {
    const old = utcDay(-10);
    await partitions.ensure(old);
    await AppDataSource.query(INSERT, eventValues('1.1', old));

    const maintain = new MaintainEventPartitionsUseCase(
      partitions,
      { retentionDays: 7 },
      { now: () => new Date() },
    );
    const result = await maintain.execute();
    expect(result.created).toEqual([utcDay(), utcDay(1), utcDay(2)]);
    expect(result.dropped).toEqual([old]);
    expect((await partitions.list()).map((p) => p.day)).toEqual([utcDay(), utcDay(1), utcDay(2)]);
    const [row] = await AppDataSource.query<{ n: string }[]>(
      'SELECT count(*) AS n FROM security_events',
    );
    expect(row?.n).toBe('0');
  });

  it('only drops attached event partitions', async () => {
    await expect(partitions.drop('users')).rejects.toThrow('Not an event partition');
    await expect(partitions.drop('security_events_p19990101')).resolves.toBeUndefined();
  });
});
