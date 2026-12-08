import type pg from 'pg';
import type { IEventRow } from './alert-parser.ts';

export const CHECKPOINT_SOURCE = 'wazuh-alerts';

// How far the ingest service has read: a dated alerts file and a byte offset in it.
export interface ICheckpoint {
  file: string;
  offset: number;
}

export interface IEventSink {
  loadCheckpoint(): Promise<ICheckpoint | null>;
  // Stores the events and moves the checkpoint in one transaction: a crash leaves both as they
  // were, so nothing is lost and a re-read alert is skipped by its unique key. Returns how many
  // events were new.
  write(rows: readonly IEventRow[], checkpoint: ICheckpoint): Promise<number>;
}

const COLUMNS = [
  'event_time',
  'alert_id',
  'rule_id',
  'rule_level',
  'rule_description',
  'rule_groups',
  'mitre_ids',
  'mitre_tactics',
  'agent_id',
  'agent_name',
  'agent_ip',
  'manager_name',
  'decoder',
  'location',
  'src_ip',
  'src_user',
  'dst_user',
  'event',
] as const;

const values = (r: IEventRow): unknown[] => [
  r.eventTime,
  r.alertId,
  r.ruleId,
  r.ruleLevel,
  r.ruleDescription,
  r.ruleGroups,
  r.mitreIds,
  r.mitreTactics,
  r.agentId,
  r.agentName,
  r.agentIp,
  r.managerName,
  r.decoder,
  r.location,
  r.srcIp,
  r.srcUser,
  r.dstUser,
  JSON.stringify(r.event),
];

export const utcDay = (date: Date): string => date.toISOString().slice(0, 10);

// Writes as siemple_ingest, which may only insert events, keep its checkpoint and create a day's
// partition through security_events_ensure_partition().
export class PostgresEventSink implements IEventSink {
  private readonly _knownDays = new Set<string>();

  constructor(private readonly _pool: pg.Pool) {}

  async loadCheckpoint(): Promise<ICheckpoint | null> {
    const res = await this._pool.query<{ file: string; offset: string }>(
      'SELECT file, "offset" FROM ingest_checkpoints WHERE source = $1',
      [CHECKPOINT_SOURCE],
    );
    const row = res.rows[0];
    return row ? { file: row.file, offset: Number(row.offset) } : null;
  }

  async write(rows: readonly IEventRow[], checkpoint: ICheckpoint): Promise<number> {
    // Partitions first, outside the transaction, so creating one holds its lock only briefly.
    for (const day of new Set(rows.map((r) => utcDay(r.eventTime)))) {
      if (this._knownDays.has(day)) continue;
      await this._pool.query('SELECT public.security_events_ensure_partition($1::date)', [day]);
      this._knownDays.add(day);
    }

    const client = await this._pool.connect();
    try {
      await client.query('BEGIN');
      let inserted = 0;
      if (rows.length > 0) {
        const params: unknown[] = [];
        const tuples = rows.map((row) => {
          const start = params.length;
          params.push(...values(row));
          return `(${COLUMNS.map((_, i) => `$${start + i + 1}`).join(', ')})`;
        });
        // No conflict target: naming the columns would need SELECT on them, which the role lacks.
        // The only unique key that can clash is (alert_id, event_time).
        const res = await client.query(
          `INSERT INTO security_events (${COLUMNS.join(', ')}) VALUES ${tuples.join(', ')}
           ON CONFLICT DO NOTHING`,
          params,
        );
        inserted = res.rowCount ?? 0;
      }
      await client.query(
        `INSERT INTO ingest_checkpoints (source, file, "offset") VALUES ($1, $2, $3)
         ON CONFLICT (source) DO UPDATE
           SET file = EXCLUDED.file, "offset" = EXCLUDED."offset", updated_at = now()`,
        [CHECKPOINT_SOURCE, checkpoint.file, checkpoint.offset],
      );
      await client.query('COMMIT');
      return inserted;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }
}
