import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IEventPartition,
  IEventPartitionRepository,
} from '../../../application/interfaces/repositories/event-partition.repository.interface.ts';

// security_events_pYYYYMMDD, as security_events_ensure_partition() names them.
const PARTITION_NAME = /^security_events_p(\d{4})(\d{2})(\d{2})$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

@injectable()
export class PostgresEventPartitionRepository implements IEventPartitionRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async ensure(day: string): Promise<boolean> {
    if (!DAY.test(day)) throw new Error(`Not a day: ${day}`);
    const [row] = await this._db.query<{ created: boolean }[]>(
      'SELECT public.security_events_ensure_partition($1::date) AS created',
      [day],
    );
    return row?.created === true;
  }

  async list(): Promise<IEventPartition[]> {
    const rows = await this._db.query<{ name: string }[]>(
      `SELECT c.relname AS name
         FROM pg_inherits i
         JOIN pg_class c ON c.oid = i.inhrelid
        WHERE i.inhparent = 'public.security_events'::regclass
        ORDER BY c.relname`,
    );
    return rows.flatMap(({ name }) => {
      const m = PARTITION_NAME.exec(name);
      return m ? [{ name, day: `${m[1]}-${m[2]}-${m[3]}` }] : [];
    });
  }

  async drop(name: string): Promise<void> {
    // The name goes into SQL as an identifier, so it must be one of ours and still attached.
    if (!PARTITION_NAME.test(name)) throw new Error(`Not an event partition: ${name}`);
    const attached = await this.list();
    if (!attached.some((p) => p.name === name)) return;
    await this._db.query(`DROP TABLE IF EXISTS public."${name}"`);
  }

  // IDX_alert_events_event leads with event_time.
  async purgeAlertLinksBefore(day: string): Promise<number> {
    const [row] = await this._db.query<{ n: number }[]>(
      `WITH gone AS (DELETE FROM alert_events WHERE event_time < $1::date RETURNING 1)
       SELECT count(*)::int AS n FROM gone`,
      [day],
    );
    return row?.n ?? 0;
  }
}
