import { readFileSync } from 'node:fs';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { syncIngestRolePassword } from '../../src/infrastructure/database/ingest-role.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';
import { PostgresEventSink } from '../../src/ingest/event-sink.ts';
import { parseAlertLine } from '../../src/ingest/alert-parser.ts';
import { closeDatabase, recreateDatabase } from '../helpers/database.ts';
import type { IEventRow } from '../../src/ingest/ingest.types.ts';

const PASSWORD = 'test-ingest-password-0123456789';
const silent = new PinoLogger(
  createRootLogger({ service: 'test', level: 'silent', pretty: false }),
);

const ingestUrl = (): string => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? '');
  url.username = 'siemple_ingest';
  url.password = PASSWORD;
  return url.toString();
};

// Every fixture alert, moved to today and yesterday so their partitions are in range.
const fixtureRows = (): IEventRow[] => {
  const lines = readFileSync(
    new URL('../fixtures/wazuh-alerts/linux.jsonl', import.meta.url),
    'utf8',
  )
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean);
  return lines.map((line, n) => {
    const result = parseAlertLine(line);
    if (!result.ok) throw new Error(result.reason);
    const daysAgo = n % 2;
    return {
      ...result.row,
      eventTime: new Date(Date.now() - daysAgo * 86_400_000 - n * 1000),
    };
  });
};

describe('PostgresEventSink as siemple_ingest', () => {
  let pool: pg.Pool;
  let sink: PostgresEventSink;

  beforeAll(async () => {
    await recreateDatabase();
    await syncIngestRolePassword(AppDataSource, PASSWORD, silent);
    pool = new pg.Pool({ connectionString: ingestUrl(), max: 2 });
  });

  afterAll(async () => {
    await pool?.end();
    await closeDatabase();
  });

  beforeEach(async () => {
    await AppDataSource.query('TRUNCATE security_events, ingest_checkpoints');
    sink = new PostgresEventSink(pool);
  });

  it('has no checkpoint before the first write', async () => {
    expect(await sink.loadCheckpoint()).toBeNull();
  });

  it('stores every fixture alert, creating the day partitions it needs', async () => {
    const rows = fixtureRows();
    const inserted = await sink.write(rows, {
      file: '2026/Dec/ossec-alerts-05.json',
      offset: 38062,
    });
    expect(inserted).toBe(36);
    expect(await sink.loadCheckpoint()).toEqual({
      file: '2026/Dec/ossec-alerts-05.json',
      offset: 38062,
    });

    const [stored] = await AppDataSource.query<
      {
        rule_level: number;
        rule_groups: string[];
        mitre_ids: string[];
        src_ip: string;
        event: { previous_output?: string };
      }[]
    >(
      `SELECT rule_level, rule_groups, mitre_ids, src_ip, event FROM security_events WHERE rule_id = '5712'`,
    );
    expect(stored).toMatchObject({
      rule_level: 10,
      rule_groups: ['syslog', 'sshd', 'authentication_failures'],
      mitre_ids: ['T1110'],
      src_ip: '127.0.0.1',
    });
    expect(stored?.event.previous_output).toContain('Invalid user nobody7');
  });

  it('skips alerts it already has, and still moves the checkpoint', async () => {
    const rows = fixtureRows();
    await sink.write(rows.slice(0, 10), { file: '2026/Dec/ossec-alerts-05.json', offset: 100 });
    const inserted = await sink.write(rows, { file: '2026/Dec/ossec-alerts-05.json', offset: 200 });
    expect(inserted).toBe(26);
    expect((await sink.loadCheckpoint())?.offset).toBe(200);
    const [row] = await AppDataSource.query<{ n: string }[]>(
      'SELECT count(*) AS n FROM security_events',
    );
    expect(row?.n).toBe('36');
  });

  it('writes the events and the checkpoint together, or neither', async () => {
    const [good] = fixtureRows();
    if (!good) throw new Error('no fixture');
    const bad = { ...good, alertId: 'x', ruleLevel: 99 };
    await expect(
      sink.write([good, bad], { file: '2026/Dec/ossec-alerts-05.json', offset: 500 }),
    ).rejects.toThrow();
    expect(await sink.loadCheckpoint()).toBeNull();
    const [row] = await AppDataSource.query<{ n: string }[]>(
      'SELECT count(*) AS n FROM security_events',
    );
    expect(row?.n).toBe('0');
  });

  it('moves the checkpoint with no events', async () => {
    await sink.write([], { file: '2026/Dec/ossec-alerts-06.json', offset: 0 });
    expect(await sink.loadCheckpoint()).toEqual({
      file: '2026/Dec/ossec-alerts-06.json',
      offset: 0,
    });
  });
});
