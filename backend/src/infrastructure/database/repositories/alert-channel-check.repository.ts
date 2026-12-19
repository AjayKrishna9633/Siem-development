import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IAlertChannelCheckRepository,
  IChannelCheck,
} from '../../../application/interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import type { IChannelCheckRow } from '../rows/alert-channel-check.row.ts';

// IDX_alert_channel_checks_channel_time. $1 the start of the window.
export const LATEST_CHECKS_SQL = `
  SELECT DISTINCT ON (channel) channel, ok, error, checked_at
    FROM alert_channel_checks
   WHERE checked_at >= $1
   ORDER BY channel, checked_at DESC`;

@injectable()
export class PostgresAlertChannelCheckRepository implements IAlertChannelCheckRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async record(checks: readonly Omit<IChannelCheck, 'checkedAt'>[]): Promise<void> {
    for (const c of checks) {
      await this._db.query(
        'INSERT INTO alert_channel_checks (channel, ok, error) VALUES ($1, $2, $3)',
        [c.channel, c.ok, c.error],
      );
    }
  }

  async latestSince(since: Date): Promise<IChannelCheck[]> {
    const rows = await this._db.query<IChannelCheckRow[]>(LATEST_CHECKS_SQL, [since]);
    return rows.map((r) => ({
      channel: r.channel as AlertChannel,
      ok: r.ok,
      error: r.error,
      checkedAt: r.checked_at,
    }));
  }

  async deleteBefore(cutoff: Date): Promise<number> {
    const [, count] = await this._db.query<[unknown[], number]>(
      'DELETE FROM alert_channel_checks WHERE checked_at < $1',
      [cutoff],
    );
    return count;
  }
}
