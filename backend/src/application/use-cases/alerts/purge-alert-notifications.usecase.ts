import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertChannelCheckRepository } from '../../interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IAlertNotificationRepository } from '../../interfaces/repositories/alert-notification.repository.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IPurgeAlertNotificationsUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type {
  IAlertNotificationPurgeResult,
  IAlertNotificationRetentionConfig,
} from '../../types/use-case/alert-settings.types.ts';
import { ALERT_NOTIFICATION_PURGE } from '../../../domain/constants/alerts.ts';
import { DAY_MS } from '../../../domain/constants/time.ts';

// Removes sent and failed notifications, and old test results, older than the retention period. Pending ones are still
// being tried, so they stay however old they are. Deleting in batches keeps each lock short.
@injectable()
export class PurgeAlertNotificationsUseCase implements IPurgeAlertNotificationsUseCase {
  constructor(
    @inject(TYPES.AlertNotificationRepository)
    private readonly _outbox: IAlertNotificationRepository,
    @inject(TYPES.AlertChannelCheckRepository)
    private readonly _checks: IAlertChannelCheckRepository,
    @inject(TYPES.AlertNotificationRetentionConfig)
    private readonly _config: IAlertNotificationRetentionConfig,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(): Promise<IAlertNotificationPurgeResult> {
    const cutoff = new Date(this._clock.now().getTime() - this._config.retentionDays * DAY_MS);
    let deleted = 0;
    for (let i = 0; i < ALERT_NOTIFICATION_PURGE.MAX_BATCHES; i++) {
      const removed = await this._outbox.deleteSettledBefore(
        cutoff,
        ALERT_NOTIFICATION_PURGE.BATCH_SIZE,
      );
      deleted += removed;
      if (removed < ALERT_NOTIFICATION_PURGE.BATCH_SIZE) break;
    }
    // Test results are tiny and few, so one statement does it.
    return { deleted, checksDeleted: await this._checks.deleteBefore(cutoff) };
  }
}
