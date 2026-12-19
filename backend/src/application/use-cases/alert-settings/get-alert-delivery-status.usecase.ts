import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertNotificationRepository } from '../../interfaces/repositories/alert-notification.repository.interface.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IGetAlertDeliveryStatusUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  IAlertChannelDelivery,
  IAlertDeliveryStatus,
} from '../../types/use-case/alert-settings.types.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { ALERT_DELIVERY } from '../../../domain/constants/alerts.ts';
import {
  channelHealth,
  enabledChannels,
} from '../../../domain/policies/alert-notification.policy.ts';
import { explainDeliveryError } from '../../../domain/policies/alert-delivery-error.policy.ts';
import { assertPermission } from '../shared/access.ts';

const CHANNELS: readonly AlertChannel[] = ['email', 'telegram'];
const HOUR_MS = 60 * 60 * 1000;

// Whether each channel's messages are getting through, from what the outbox recorded.
@injectable()
export class GetAlertDeliveryStatusUseCase implements IGetAlertDeliveryStatusUseCase {
  constructor(
    @inject(TYPES.AlertNotificationRepository)
    private readonly _notifications: IAlertNotificationRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
  ) {}

  async execute(input: { actor: IActor }): Promise<IAlertDeliveryStatus> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const since = new Date(Date.now() - ALERT_DELIVERY.WINDOW_HOURS * HOUR_MS);
    const [settings, totals, failures] = await Promise.all([
      this._settings.get(),
      this._notifications.deliveryTotals(since),
      this._notifications.recentFailures(since, ALERT_DELIVERY.FAILURE_LIMIT),
    ]);
    const enabled = enabledChannels(settings);

    const channels: IAlertChannelDelivery[] = CHANNELS.map((channel) => {
      const t = totals.find((x) => x.channel === channel);
      const facts = {
        enabled: enabled.includes(channel),
        sent: t?.sent ?? 0,
        failed: t?.failed ?? 0,
        lastSentAt: t?.lastSentAt ?? null,
        lastFailedAt: t?.lastFailedAt ?? null,
      };
      return {
        channel,
        health: channelHealth(facts),
        sent: facts.sent,
        failed: facts.failed,
        retrying: t?.retrying ?? 0,
        lastSentAt: facts.lastSentAt?.toISOString() ?? null,
        lastFailedAt: facts.lastFailedAt?.toISOString() ?? null,
        lastError: t?.lastError ?? null,
        explanation: explainDeliveryError(channel, t?.lastError ?? null),
      };
    });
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
