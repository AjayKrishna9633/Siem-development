import { injectable, inject } from 'inversify';
import type { DataSource } from 'typeorm';
import TYPES from '../../../domain/constants/types.ts';
import type {
  IAlertChannelStateRepository,
  IChannelIncident,
} from '../../../application/interfaces/repositories/alert-channel-state.repository.interface.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import type { IChannelStateRow } from '../rows/alert-channel-state.row.ts';

const toIncident = (r: IChannelStateRow): IChannelIncident => ({
  channel: r.channel as AlertChannel,
  failingSince: r.failing_since,
  noticeSentAt: r.notice_sent_at,
});

@injectable()
export class PostgresAlertChannelStateRepository implements IAlertChannelStateRepository {
  constructor(@inject(TYPES.DataSource) private readonly _db: DataSource) {}

  async list(): Promise<IChannelIncident[]> {
    const rows = await this._db.query<IChannelStateRow[]>(
      'SELECT channel, failing_since, notice_sent_at FROM alert_channel_state',
    );
    return rows.map(toIncident);
  }

  async open(channel: AlertChannel): Promise<boolean> {
    const rows = await this._db.query<unknown[]>(
      `INSERT INTO alert_channel_state (channel) VALUES ($1)
       ON CONFLICT (channel) DO NOTHING RETURNING channel`,
      [channel],
    );
    return rows.length > 0;
  }

  async claimNotice(channel: AlertChannel): Promise<boolean> {
    // TypeORM answers an UPDATE with [rows, rowCount].
    const [rows] = await this._db.query<[unknown[], number]>(
      `UPDATE alert_channel_state SET notice_sent_at = now()
        WHERE channel = $1 AND notice_sent_at IS NULL RETURNING channel`,
      [channel],
    );
    return rows.length > 0;
  }

  async releaseNotice(channel: AlertChannel): Promise<void> {
    await this._db.query(
      'UPDATE alert_channel_state SET notice_sent_at = NULL WHERE channel = $1',
      [channel],
    );
  }

  async close(channel: AlertChannel): Promise<IChannelIncident | null> {
    const [rows] = await this._db.query<[IChannelStateRow[], number]>(
      `DELETE FROM alert_channel_state WHERE channel = $1
       RETURNING channel, failing_since, notice_sent_at`,
      [channel],
    );
    return rows[0] ? toIncident(rows[0]) : null;
  }
}
