import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertNotificationRepository } from '../../interfaces/repositories/alert-notification.repository.interface.ts';
import type { IAlertChannelCheckRepository } from '../../interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IGetAlertDeliveryStatusUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IAlertDeliveryStatus } from '../../types/use-case/alert-settings.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { ALERT_DELIVERY, ALERT_RESEND } from '../../../domain/constants/alerts.ts';
import { assessChannels } from './channel-status.ts';
import { explainDeliveryError } from '../../../domain/policies/alert-delivery-error.policy.ts';
import { assertPermission } from '../shared/access.ts';
import { HOUR_MS } from '../../../domain/constants/time.ts';

// Whether each channel's messages are getting through, from what the outbox recorded.
@injectable()
export class GetAlertDeliveryStatusUseCase implements IGetAlertDeliveryStatusUseCase {
  constructor(
    @inject(TYPES.AlertNotificationRepository)
    private readonly _notifications: IAlertNotificationRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.AlertChannelCheckRepository)
    private readonly _checks: IAlertChannelCheckRepository,
  ) {}

  async execute(input: { actor: IActor }): Promise<IAlertDeliveryStatus> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const since = new Date(Date.now() - ALERT_DELIVERY.WINDOW_HOURS * HOUR_MS);
    const [settings, totals, checks, failures] = await Promise.all([
      this._settings.get(),
      this._notifications.deliveryTotals(since),
      this._checks.latestSince(since),
      this._notifications.recentFailures(since, ALERT_DELIVERY.FAILURE_LIMIT),
    ]);
    const resendSince = new Date(Date.now() - ALERT_RESEND.WINDOW_HOURS * HOUR_MS);
    const channels = await Promise.all(
      assessChannels({ settings, totals, checks }).map(async ({ delivery }) => {
        const count = await this._notifications.countResendable(delivery.channel, resendSince);
        return {
          ...delivery,
          resendable: {
            willSend: Math.min(count.open, ALERT_RESEND.MAX),
            open: count.open,
            closed: count.closed,
          },
        };
      }),
    );
    return {
      windowHours: ALERT_DELIVERY.WINDOW_HOURS,
      channels,
      failures: failures.map((f) => ({
        ...f,
        explanation: explainDeliveryError(f.channel, f.error),
      })),
    };
  }
}
