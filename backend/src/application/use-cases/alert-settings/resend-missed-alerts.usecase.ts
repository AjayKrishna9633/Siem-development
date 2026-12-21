import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertChannelCheckRepository } from '../../interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IAlertNotificationRepository } from '../../interfaces/repositories/alert-notification.repository.interface.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { IResendMissedAlertsUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { IResendResult } from '../../types/use-case/alert-settings.types.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import {
  ALERT_DELIVERY,
  ALERT_RESEND,
  ALERT_SETTINGS_LABEL,
} from '../../../domain/constants/alerts.ts';
import { assertPermission } from '../shared/access.ts';
import { assessChannels } from './channel-status.ts';
import { HOUR_MS } from '../../../domain/constants/time.ts';

// Queues the new-alert notices a channel missed, once it works again. Only recent ones, only for
// alerts still open, and not while the channel is failing: it would just fail again, so a test has
// to go through first.
@injectable()
export class ResendMissedAlertsUseCase implements IResendMissedAlertsUseCase {
  constructor(
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.AlertNotificationRepository)
    private readonly _notifications: IAlertNotificationRepository,
    @inject(TYPES.AlertChannelCheckRepository)
    private readonly _checks: IAlertChannelCheckRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
    @inject(TYPES.Clock) private readonly _clock: IClock,
  ) {}

  async execute(input: { actor: IActor; channel: AlertChannel }): Promise<IResendResult> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const now = this._clock.now().getTime();
    const statusSince = new Date(now - ALERT_DELIVERY.WINDOW_HOURS * HOUR_MS);
    const [settings, totals, checks] = await Promise.all([
      this._settings.get(),
      this._notifications.deliveryTotals(statusSince),
      this._checks.latestSince(statusSince),
    ]);
    const assessment = assessChannels({ settings, totals, checks }).find(
      (a) => a.delivery.channel === input.channel,
    );
    if (!assessment?.enabled) {
      throw new AppError(
        AppErrorCode.ALERT_CHANNEL_NOT_CONFIGURED,
        ErrorMessage.ALERT_CHANNEL_NOT_CONFIGURED,
      );
    }
    if (assessment.delivery.health === 'failing') {
      throw new AppError(AppErrorCode.ALERT_CHANNEL_FAILING, ErrorMessage.ALERT_CHANNEL_FAILING);
    }

    const since = new Date(now - ALERT_RESEND.WINDOW_HOURS * HOUR_MS);
    const { closed } = await this._notifications.countResendable(input.channel, since);
    const queued = await this._notifications.requeueFailed(input.channel, since, ALERT_RESEND.MAX);

    await this._audit.record({
      action: AuditAction.ALERT_NOTIFICATIONS_RESENT,
      targetType: AuditTargetType.ALERT_SETTINGS,
      targetLabel: ALERT_SETTINGS_LABEL,
      metadata: { channel: input.channel, queued, skippedClosed: closed },
    });
    return { queued, skippedClosed: closed };
  }
}
