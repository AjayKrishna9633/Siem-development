import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IEventPartitionRepository } from '../../interfaces/repositories/event-partition.repository.interface.ts';
import type { IMaintainEventPartitionsUseCase } from '../../interfaces/use-cases/events.interface.ts';
import type {
  IEventRetentionConfig,
  IPartitionMaintenanceResult,
} from '../../types/use-case/event.types.ts';
import { DAY_MS } from '../../../domain/constants/time.ts';

// Partitions made ahead of time, so the ingest service rarely has to create one itself (it can,
// for backlogs and clock skew).
export const DAYS_AHEAD = 2;

const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

// Keeps security_events' partitions in shape: today's and the next few exist, and days that
// lie wholly before the retention cutoff are dropped with their events.
@injectable()
export class MaintainEventPartitionsUseCase implements IMaintainEventPartitionsUseCase {
  constructor(
    @inject(TYPES.EventPartitionRepository) private readonly _partitions: IEventPartitionRepository,
    @inject(TYPES.EventRetentionConfig) private readonly _config: IEventRetentionConfig,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(): Promise<IPartitionMaintenanceResult> {
    const result: IPartitionMaintenanceResult = { created: [], dropped: [], alertLinksPurged: 0 };
    const todayMs = Date.parse(`${utcDay(this._clock.now().getTime())}T00:00:00Z`);

    for (let i = 0; i <= DAYS_AHEAD; i++) {
      const day = utcDay(todayMs + i * DAY_MS);
      if (await this._partitions.ensure(day)) result.created.push(day);
    }

    // Events older than retentionDays are gone; a partition goes once its whole day is older.
    const cutoff = utcDay(todayMs - this._config.retentionDays * DAY_MS);
    for (const partition of await this._partitions.list()) {
      if (partition.day < cutoff) {
        await this._partitions.drop(partition.name);
        result.dropped.push(partition.day);
      }
    }
    result.alertLinksPurged = await this._partitions.purgeAlertLinksBefore(cutoff);
    return result;
  }
}
