import {
  appendFile,
  link,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Ingester, type StepResult } from '../../src/ingest/ingester.ts';
import type { ICheckpoint, IEventSink } from '../../src/ingest/event-sink.ts';
import type { IEventRow } from '../../src/ingest/alert-parser.ts';
import type {
  ILogger,
  LogFields,
} from '../../src/application/interfaces/services/logger.interface.ts';

const NOW = new Date('2026-12-05T12:00:00Z');

const template = JSON.parse(
  readFileSync(new URL('../fixtures/wazuh-alerts/linux.jsonl', import.meta.url), 'utf8')
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .find((l) => l.includes('"id":"5712"')) ?? '{}',
) as Record<string, unknown>;

// A real alert with its own id, dated `secondsAgo` before NOW.
const alert = (n: number, secondsAgo = 60): string =>
  JSON.stringify({
    ...template,
    id: `1796470000.${n}`,
    timestamp: new Date(NOW.getTime() - secondsAgo * 1000).toISOString().replace('Z', '+0000'),
  });

// Does to a folder what the Wazuh manager does to /var/ossec/logs/alerts.
class FakeWazuh {
  current: string | null = null;
  constructor(readonly dir: string) {}

  private abs(file: string) {
    return path.join(this.dir, ...file.split('/'));
  }

  // A new dated file, with alerts.json pointing to it.
  async rotateTo(file: string): Promise<void> {
    await mkdir(path.dirname(this.abs(file)), { recursive: true });
    await writeFile(this.abs(file), '');
    await unlink(path.join(this.dir, 'alerts.json')).catch(() => {});
    await link(this.abs(file), path.join(this.dir, 'alerts.json'));
    this.current = file;
  }

  async write(text: string, file = this.current): Promise<void> {
    if (!file) throw new Error('no file yet');
    await appendFile(this.abs(file), text);
  }

  async alerts(lines: string[], file = this.current): Promise<void> {
    await this.write(lines.map((l) => `${l}\n`).join(''), file);
  }

  async gzip(file: string): Promise<void> {
    await writeFile(`${this.abs(file)}.gz`, gzipSync(await readFile(this.abs(file))));
    await rm(this.abs(file));
  }

  async remove(file: string): Promise<void> {
    await rm(this.abs(file));
  }
}

class MemorySink implements IEventSink {
  rows = new Map<string, IEventRow>();
  checkpoint: ICheckpoint | null = null;
  writes = 0;
  failNext = false;

  async loadCheckpoint() {
    return this.checkpoint ? { ...this.checkpoint } : null;
  }

  async write(rows: readonly IEventRow[], checkpoint: ICheckpoint) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('database unavailable');
    }
    this.writes++;
    let inserted = 0;
    for (const row of rows) {
      const key = `${row.alertId}|${row.eventTime.toISOString()}`;
      if (!this.rows.has(key)) {
        this.rows.set(key, row);
        inserted++;
      }
    }
    this.checkpoint = { ...checkpoint };
    return inserted;
  }

  ids() {
    return [...this.rows.values()].map((r) => r.alertId.split('.')[1]).map(Number);
  }
}

class RecordingLogger implements ILogger {
  lines: { level: string; message: string; fields?: LogFields }[] = [];
  debug() {}
  info(message: string, fields?: LogFields) {
    this.lines.push({ level: 'info', message, fields });
  }
  warn(message: string, fields?: LogFields) {
    this.lines.push({ level: 'warn', message, fields });
  }
  error(message: string, fields?: LogFields) {
    this.lines.push({ level: 'error', message, fields });
  }
  child(): ILogger {
    return this;
  }
}

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('Ingester', () => {
  let dir: string;
  let wazuh: FakeWazuh;
  let sink: MemorySink;
  let logger: RecordingLogger;
  let open: Ingester[];

  const ingester = (batchSize = 500) => {
    const i = new Ingester(sink, {
      alertsDir: dir,
      batchSize,
      retentionDays: 90,
      now: () => NOW,
      logger,
    });
    open.push(i);
    return i;
  };

  const untilIdle = async (i: Ingester): Promise<StepResult> => {
    for (let n = 0; n < 200; n++) {
      const result = await i.step();
      if (result !== 'progress') return result;
    }
    throw new Error('never caught up');
  };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'siemple-ingest-'));
    wazuh = new FakeWazuh(dir);
    sink = new MemorySink();
    logger = new RecordingLogger();
    open = [];
  });

  afterEach(async () => {
    for (const i of open) await i.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('waits until the manager has written alerts.json', async () => {
    expect(await ingester().step()).toBe('waiting');
    expect(sink.writes).toBe(0);
  });

  it('reads the current file from its start, and waits for a partial line', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.alerts([alert(1), alert(2)]);
    const partial = alert(3);
    await wazuh.write(partial.slice(0, 40));

    const i = ingester();
    expect(await untilIdle(i)).toBe('idle');
    expect(sink.ids()).toEqual([1, 2]);

    await wazuh.write(`${partial.slice(40)}\n`);
    await untilIdle(i);
    expect(sink.ids()).toEqual([1, 2, 3]);
    const size = (await readFile(path.join(dir, 'alerts.json'))).length;
    expect(sink.checkpoint).toEqual({ file: '2026/Dec/ossec-alerts-05.json', offset: size });
  });

  it('resumes from the checkpoint after a restart, without storing anything twice', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.alerts([alert(1), alert(2)]);
    await untilIdle(ingester());
    await wazuh.alerts([alert(3)]);

    const restarted = ingester();
    await untilIdle(restarted);
    expect(sink.ids()).toEqual([1, 2, 3]);
    expect(restarted.stats).toMatchObject({ written: 1, duplicates: 0 });
  });

  it('reads a rotated file to its end, then follows alerts.json to the new file', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.alerts([alert(1)]);
    const i = ingester();
    await untilIdle(i);

    // Written just before the switch, so only reachable through the old file.
    await wazuh.alerts([alert(2), alert(3)]);
    await wazuh.rotateTo('2026/Dec/ossec-alerts-06.json');
    await wazuh.alerts([alert(4)]);

    expect(await untilIdle(i)).toBe('idle');
    expect(sink.ids()).toEqual([1, 2, 3, 4]);
    expect(sink.checkpoint?.file).toBe('2026/Dec/ossec-alerts-06.json');
    expect(logger.lines.some((l) => l.message === 'Reading the next alerts file')).toBe(true);
  });

  it('after a long stop, finishes a file Wazuh has since gzipped, then reads on', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-04.json');
    await wazuh.alerts([alert(1), alert(2)]);
    const first = ingester();
    await untilIdle(first);
    await first.close();

    // While SIEMple was down: more alerts, a rotation, a same-day second file, and gzip.
    await wazuh.alerts([alert(3), alert(4)]);
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.alerts([alert(5)]);
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05-001.json');
    await wazuh.alerts([alert(6)]);
    await wazuh.gzip('2026/Dec/ossec-alerts-04.json');

    const resumed = ingester();
    await untilIdle(resumed);
    expect(sink.ids()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(resumed.stats.duplicates).toBe(0);
    expect(sink.checkpoint?.file).toBe('2026/Dec/ossec-alerts-05-001.json');
  });

  it('carries on with the next file when the checkpoint file is gone altogether', async () => {
    await wazuh.rotateTo('2026/Nov/ossec-alerts-30.json');
    await wazuh.alerts([alert(1)]);
    const first = ingester();
    await untilIdle(first);
    await first.close();
    await wazuh.rotateTo('2026/Dec/ossec-alerts-01.json');
    await wazuh.alerts([alert(2)]);
    await wazuh.remove('2026/Nov/ossec-alerts-30.json');

    await untilIdle(ingester());
    expect(sink.ids()).toEqual([1, 2]);
    expect(logger.lines.some((l) => l.level === 'warn' && /gone/.test(l.message))).toBe(true);
  });

  it('skips invalid lines and alerts outside the retention or too far ahead', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.alerts([
      'not json at all',
      alert(1, 100 * 86_400),
      alert(2, -10 * 86_400),
      '',
      alert(3),
    ]);
    const i = ingester();
    await untilIdle(i);
    expect(sink.ids()).toEqual([3]);
    expect(i.stats).toMatchObject({ written: 1, invalid: 1, skippedOld: 1, skippedFuture: 1 });
    const warning = logger.lines.find((l) => l.message.startsWith('Skipped alert lines'));
    expect(warning?.fields).toMatchObject({ count: 1, firstOffset: 0, firstReason: 'not JSON' });
    // The line itself is never logged.
    expect(JSON.stringify(logger.lines)).not.toContain('not json at all');
  });

  it('rereads from the last stored position after a failed write', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.alerts(range(1, 5).map((n) => alert(n)));
    const i = ingester(2);
    sink.failNext = true;
    await expect(i.step()).rejects.toThrow('database unavailable');
    await untilIdle(i);
    expect(sink.ids()).toEqual([1, 2, 3, 4, 5]);
    expect(i.stats.duplicates).toBe(0);
  });

  it('stores in batches of the configured size', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.alerts(range(1, 5).map((n) => alert(n)));
    await untilIdle(ingester(2));
    expect(sink.writes).toBe(3);
  });

  it('keeps the last line of a finished file that has no newline', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    await wazuh.write(`${alert(1)}\n${alert(2)}`);
    const i = ingester();
    await untilIdle(i);
    expect(sink.ids()).toEqual([1]);
    await wazuh.rotateTo('2026/Dec/ossec-alerts-06.json');
    await untilIdle(i);
    expect(sink.ids()).toEqual([1, 2]);
  });

  it('keeps byte offsets right across multi-byte text', async () => {
    await wazuh.rotateTo('2026/Dec/ossec-alerts-05.json');
    const unicode = JSON.stringify({
      ...JSON.parse(alert(1)),
      full_log: 'utilisateur: héloïse ✓ 日本',
    });
    await wazuh.alerts([unicode]);
    const i = ingester();
    await untilIdle(i);
    await wazuh.alerts([alert(2)]);
    await untilIdle(ingester());
    expect(sink.ids()).toEqual([1, 2]);
    expect([...sink.rows.values()][0]?.event.full_log).toBe('utilisateur: héloïse ✓ 日本');
  });
});
