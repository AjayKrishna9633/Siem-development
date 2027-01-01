import { readFileSync } from 'node:fs';
import { link, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AppDataSource } from '../../src/infrastructure/database/data-source.ts';
import { syncIngestRolePassword } from '../../src/infrastructure/database/ingest-role.ts';
import { PinoLogger, createRootLogger } from '../../src/infrastructure/logging/pino-logger.ts';
import { PostgresEventSink } from '../../src/ingest/event-sink.ts';
import { Ingester } from '../../src/ingest/ingester.ts';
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

const linesOf = (file: string): string[] =>
  readFileSync(new URL(`../fixtures/wazuh-alerts/${file}`, import.meta.url), 'utf8')
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter(Boolean);

// Every fixture alert, moved to today and yesterday so their partitions are in range.
const fixtureRows = (): IEventRow[] => {
  const lines = linesOf('linux.jsonl');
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

  // One bad line used to fail the batch, and the ingester retried the same offset forever.
  it.each([
    ['NUL in a key', 0],
    ['a lone surrogate in a value', 1],
    ['a lone surrogate in a key', 2],
  ])('stores all four lines when line 2 has %s', async (_name, badIndex) => {
    const dir = await mkdtemp(path.join(tmpdir(), 'siemple-ingest-bad-'));
    const ingester = new Ingester(sink, {
      alertsDir: dir,
      batchSize: 500,
      retentionDays: 90,
      now: () => new Date(),
      logger: silent,
    });
    try {
      const now = new Date().toISOString();
      const template = linesOf('linux.jsonl').find((l) => l.includes('"id":"5712"'));
      const bad = linesOf('bad-characters.jsonl')[badIndex];
      if (!template || !bad) throw new Error('missing fixture');
      const good = (id: string) => JSON.stringify({ ...JSON.parse(template), id, timestamp: now });
      // The bad line is kept byte for byte; only its leading timestamp moves to today.
      const lines = [
        good('1796600000.1'),
        bad.replace(/"timestamp":"[^"]+"/, `"timestamp":"${now}"`),
        good('1796600000.3'),
        good('1796600000.4'),
      ];

      // toUTCString gives e.g. "Fri, 01 Jan 2027 ...", the parts Wazuh's folder names use.
      const [, day, month, year] = new Date().toUTCString().match(/(\d{2}) (\w{3}) (\d{4})/) ?? [];
      const file = path.join(dir, String(year), String(month), `ossec-alerts-${day}.json`);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, lines.map((l) => `${l}\n`).join(''));
      await link(file, path.join(dir, 'alerts.json'));

      for (let n = 0; n < 20 && (await ingester.step()) === 'progress'; n++);

      const [row] = await AppDataSource.query<{ n: string }[]>(
        'SELECT count(*) AS n FROM security_events',
      );
      expect(row?.n).toBe('4');
      expect((await sink.loadCheckpoint())?.offset).toBe(
        Buffer.byteLength(lines.join('\n') + '\n'),
      );
    } finally {
      await ingester.close();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('moves the checkpoint with no events', async () => {
    await sink.write([], { file: '2026/Dec/ossec-alerts-06.json', offset: 0 });
    expect(await sink.loadCheckpoint()).toEqual({
      file: '2026/Dec/ossec-alerts-06.json',
      offset: 0,
    });
  });
});
