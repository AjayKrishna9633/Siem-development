import { stat } from 'node:fs/promises';
import type { ILogger } from '../application/interfaces/services/logger.interface.ts';
import { parseAlertLine, type IEventRow } from './alert-parser.ts';
import { absolutePath, currentDatedFile, isDatedFilePath, nextDatedFile } from './alert-files.ts';
import { GzipFileSource, PlainFileSource, type IChunkSource } from './chunk-source.ts';
import type { IEventSink } from './event-sink.ts';
import { DAY_MS } from '../domain/constants/time.ts';

// security_events_ensure_partition() takes days up to a week ahead; a day's margin under that.
const MAX_FUTURE_MS = 6 * DAY_MS;
const NEWLINE = 0x0a;

export interface IIngesterOptions {
  alertsDir: string;
  batchSize: number;
  retentionDays: number;
  now: () => Date;
  logger: ILogger;
}

export interface IIngestStats {
  written: number;
  duplicates: number;
  invalid: number;
  skippedOld: number;
  skippedFuture: number;
}

export type StepResult = 'progress' | 'idle' | 'waiting';

export interface IIngestPosition {
  file: string | null;
  offset: number;
  // Bytes written to the current file that aren't stored yet; null for a .gz.
  behindBytes: number | null;
}

// Reads the Wazuh manager's alerts in the order they were written and stores them.
//
// One rule keeps it safe: everything before `offset` in `file` is stored, and the checkpoint in
// the database says so (it moves in the same transaction as the events). Anything after it is
// read again after a failure, and an alert stored twice is skipped by its unique key.
//
// It follows alerts.json through rotation: when alerts.json points to a new file, the current one
// is read to its end (through its open handle, even if Wazuh has renamed or gzipped it), then the
// next dated file is opened. After a stop it starts from the checkpoint's file, or its .gz.
export class Ingester {
  readonly stats: IIngestStats = {
    written: 0,
    duplicates: 0,
    invalid: 0,
    skippedOld: 0,
    skippedFuture: 0,
  };
  private _file: string | null = null;
  private _offset = 0;
  private _source: IChunkSource | null = null;
  private _leftover: Buffer = Buffer.alloc(0);
  private _waitingLogged = false;
  private readonly _logger: ILogger;

  constructor(
    private readonly _sink: IEventSink,
    private readonly _opts: IIngesterOptions,
  ) {
    this._logger = _opts.logger;
  }

  // One step: read and store the next chunk, or move to the next file. 'idle' means caught up;
  // 'waiting' means there is no alerts file yet. Throws when storing fails, after rewinding to the
  // last stored position.
  async step(): Promise<StepResult> {
    try {
      if (!this._source && !(await this._open())) return 'waiting';
      const source = this._source as IChunkSource;

      const chunk = await source.read();
      if (chunk) {
        await this._consume(chunk);
        return 'progress';
      }
      if (source instanceof GzipFileSource) {
        if (!source.finished) return 'idle';
        await this._finishFile();
        return (await this._advance()) ? 'progress' : 'idle';
      }

      const current = await currentDatedFile(this._opts.alertsDir);
      if (current === null || current === this._file) return 'idle';
      // alerts.json points elsewhere now. Read once more for anything written just before the
      // switch, then move on.
      const tail = await source.read();
      if (tail) {
        await this._consume(tail);
        return 'progress';
      }
      await this._finishFile();
      return (await this._advance()) ? 'progress' : 'idle';
    } catch (err) {
      await this._rewind();
      throw err;
    }
  }

  async position(): Promise<IIngestPosition> {
    let behindBytes: number | null = null;
    if (this._source instanceof PlainFileSource) {
      behindBytes = Math.max(0, (await this._source.size()) - this._offset);
    }
    return { file: this._file, offset: this._offset, behindBytes };
  }

  async close(): Promise<void> {
    await this._source?.close();
    this._source = null;
  }

  // Opens where the last stored position says, or alerts.json's file on a first start.
  private async _open(): Promise<boolean> {
    if (this._file === null) {
      const checkpoint = await this._sink.loadCheckpoint();
      if (checkpoint && isDatedFilePath(checkpoint.file)) {
        this._file = checkpoint.file;
        this._offset = checkpoint.offset;
      } else {
        const current = await currentDatedFile(this._opts.alertsDir);
        if (current === null) {
          if (!this._waitingLogged) {
            this._logger.info('No alerts.json yet: waiting for the Wazuh manager', {
              alertsDir: this._opts.alertsDir,
            });
            this._waitingLogged = true;
          }
          return false;
        }
        this._file = current;
        this._offset = 0;
        this._logger.info('First start: reading from the start of the current alerts file', {
          file: current,
        });
      }
    }
    if (await this._openFile(this._file, this._offset)) return true;

    // The checkpoint's file is gone (removed, or the manager's volume was recreated): carry on
    // with the next file Wazuh wrote, or the current one.
    this._logger.warn('The last alerts file read is gone; continuing with the next one', {
      file: this._file,
    });
    const next = await nextDatedFile(this._opts.alertsDir, this._file);
    const fallback = next?.file ?? (await currentDatedFile(this._opts.alertsDir));
    if (!fallback || fallback === this._file) return false;
    this._file = fallback;
    this._offset = 0;
    return this._openFile(fallback, 0);
  }

  private async _openFile(file: string, offset: number): Promise<boolean> {
    const plain = absolutePath(this._opts.alertsDir, file);
    try {
      const { size } = await stat(plain);
      if (offset > size) {
        this._logger.warn('The alerts file is shorter than the stored position; rereading it', {
          file,
          offset,
          size,
        });
        this._offset = offset = 0;
      }
      this._source = await PlainFileSource.open(plain, offset);
      return true;
    } catch {
      // Not there as a plain file: try its .gz.
    }
    try {
      await stat(`${plain}.gz`);
      this._source = new GzipFileSource(`${plain}.gz`, offset);
      return true;
    } catch {
      return false;
    }
  }

  // Splits on newlines in the raw bytes, so offsets stay exact whatever the text holds, and
  // stores complete lines in batches. A partial last line waits for the rest.
  private async _consume(chunk: Buffer): Promise<void> {
    const data = this._leftover.length ? Buffer.concat([this._leftover, chunk]) : chunk;
    let start = 0;
    let batch: { line: string; end: number }[] = [];
    for (let nl = data.indexOf(NEWLINE); nl !== -1; nl = data.indexOf(NEWLINE, start)) {
      batch.push({ line: data.toString('utf8', start, nl), end: this._offset + nl + 1 });
      start = nl + 1;
      if (batch.length >= this._opts.batchSize) {
        await this._store(batch);
        batch = [];
      }
    }
    if (batch.length) await this._store(batch);
    this._leftover = Buffer.from(data.subarray(start));
  }

  // A finished file may end without a newline; its last line is complete all the same.
  private async _finishFile(): Promise<void> {
    if (this._leftover.length === 0) return;
    const end = this._offset + this._leftover.length;
    const line = this._leftover.toString('utf8');
    this._leftover = Buffer.alloc(0);
    await this._store([{ line, end }]);
  }

  private async _store(lines: { line: string; end: number }[]): Promise<void> {
    const now = this._opts.now().getTime();
    const oldest = now - this._opts.retentionDays * DAY_MS;
    const rows: IEventRow[] = [];
    let invalid = 0;
    let firstReason: { reason: string; offset: number } | null = null;
    let skippedOld = 0;
    let skippedFuture = 0;
    let lineStart = this._offset;

    for (const { line, end } of lines) {
      const text = line.endsWith('\r') ? line.slice(0, -1) : line;
      if (text.trim() !== '') {
        const parsed = parseAlertLine(text);
        if (!parsed.ok) {
          invalid++;
          firstReason ??= { reason: parsed.reason, offset: lineStart };
        } else if (parsed.row.eventTime.getTime() < oldest) {
          skippedOld++;
        } else if (parsed.row.eventTime.getTime() > now + MAX_FUTURE_MS) {
          skippedFuture++;
        } else {
          rows.push(parsed.row);
        }
      }
      lineStart = end;
    }

    const end = lines.at(-1)?.end ?? this._offset;
    const inserted = await this._sink.write(rows, { file: this._file as string, offset: end });
    this._offset = end;

    this.stats.written += inserted;
    this.stats.duplicates += rows.length - inserted;
    this.stats.invalid += invalid;
    this.stats.skippedOld += skippedOld;
    this.stats.skippedFuture += skippedFuture;
    // Never the line itself: alerts can hold passwords typed into the wrong prompt and the like.
    if (firstReason) {
      this._logger.warn('Skipped alert lines that are not valid alerts', {
        file: this._file,
        count: invalid,
        firstOffset: firstReason.offset,
        firstReason: firstReason.reason,
      });
    }
    if (skippedFuture) {
      this._logger.warn('Skipped alerts dated more than 6 days ahead (check the clocks)', {
        file: this._file,
        count: skippedFuture,
      });
    }
  }

  private async _advance(): Promise<boolean> {
    const next = await nextDatedFile(this._opts.alertsDir, this._file as string);
    if (!next) return false;
    await this._source?.close();
    this._source = null;
    this._leftover = Buffer.alloc(0);
    this._file = next.file;
    this._offset = 0;
    // Remember the move, so a restart doesn't look at the finished file again.
    await this._sink.write([], { file: next.file, offset: 0 });
    if (!(await this._openFile(next.file, 0))) return false;
    this._logger.info('Reading the next alerts file', { file: next.file });
    return true;
  }

  // After a failure: forget what was read past the stored position, and reopen there.
  private async _rewind(): Promise<void> {
    await this._source?.close().catch(() => {});
    this._source = null;
    this._leftover = Buffer.alloc(0);
  }
}
