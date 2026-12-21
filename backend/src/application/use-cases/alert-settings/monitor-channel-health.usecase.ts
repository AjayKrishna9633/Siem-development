import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertChannelCheckRepository } from '../../interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IAlertChannelStateRepository } from '../../interfaces/repositories/alert-channel-state.repository.interface.ts';
import type { IAlertNotificationRepository } from '../../interfaces/repositories/alert-notification.repository.interface.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { ISystemSettingsRepository } from '../../interfaces/repositories/system-settings.repository.interface.ts';
import type { IAlertNotifier } from '../../interfaces/services/alert-notifier.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { ILogger } from '../../interfaces/services/logger.interface.ts';
import type { IMonitorChannelHealthUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type {
  IChannelMonitorResult,
  IChannelNotice,
} from '../../types/use-case/alert-settings.types.ts';
import type { AlertChannel, IAlertSettings } from '../../../domain/types/alert.types.ts';
import { ALERT_DELIVERY } from '../../../domain/constants/alerts.ts';
import { incidentStep, noticeRoute } from '../../../domain/policies/alert-notification.policy.ts';
import { errorText } from '../alerts/alert-notice.ts';
import { assessChannels, type IChannelAssessment } from './channel-status.ts';
import { HOUR_MS } from '../../../domain/constants/time.ts';

const SETTINGS_PATH = '/settings/alerts';

// Announces a channel that has stopped delivering, through the other channel, and again when it
// is back. Once per break: the state is stored, so a restart or a second replica doesn't repeat it.
@injectable()
export class MonitorChannelHealthUseCase implements IMonitorChannelHealthUseCase {
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.AlertNotificationRepository)
    private readonly _notifications: IAlertNotificationRepository,
    @inject(TYPES.AlertChannelCheckRepository)
    private readonly _checks: IAlertChannelCheckRepository,
    @inject(TYPES.AlertChannelStateRepository)
    private readonly _state: IAlertChannelStateRepository,
    @inject(TYPES.SystemSettingsRepository) private readonly _system: ISystemSettingsRepository,
    @inject(TYPES.AlertNotifier) private readonly _notifier: IAlertNotifier,
    @inject(TYPES.Clock) private readonly _clock: IClock,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'channel-health' });
  }

  async execute(): Promise<IChannelMonitorResult> {
    const result: IChannelMonitorResult = { opened: 0, closed: 0, noticesSent: 0 };
    const since = new Date(this._clock.now().getTime() - ALERT_DELIVERY.WINDOW_HOURS * HOUR_MS);
    const [settings, totals, checks, incidents, system] = await Promise.all([
      this._settings.get(),
      this._notifications.deliveryTotals(since),
      this._checks.latestSince(since),
      this._state.list(),
      this._system.get(),
    ]);
    const assessed = assessChannels({ settings, totals, checks });
    const url = system.baseUrl ? `${system.baseUrl.replace(/\/+$/, '')}${SETTINGS_PATH}` : null;
    const candidates = assessed.map((a) => ({
      channel: a.delivery.channel,
      enabled: a.enabled,
      failing: a.delivery.health === 'failing',
    }));

    for (const a of assessed) {
      const channel = a.delivery.channel;
      let incident = incidents.find((i) => i.channel === channel) ?? null;
      const step = incidentStep({
        enabled: a.enabled,
        open: incident !== null,
        realDeliveriesFailing: a.realDeliveryHealth === 'failing',
        failing: a.delivery.health === 'failing',
      });

      if (step === 'open' && (await this._state.open(channel))) {
        result.opened += 1;
        incident = { channel, failingSince: this._clock.now(), noticeSentAt: null };
        this._logger.warn('A channel stopped delivering alert notifications', { channel });
      }

      if (step === 'close') {
        const closed = await this._state.close(channel);
        result.closed += 1;
        // Only say it is back if the break was announced, and only to a channel still in use.
        if (closed?.noticeSentAt && a.enabled && settings.notifyChannelFailures) {
          const notice: IChannelNotice = { kind: 'recovered', channel, explanation: null, url };
          if (await this._send(noticeRoute(channel, candidates, true), notice, settings)) {
            result.noticesSent += 1;
          }
        }
        continue;
      }

      if (incident && !incident.noticeSentAt && settings.notifyChannelFailures) {
        if (await this._announce(channel, a, candidates, settings, url)) result.noticesSent += 1;
      }
    }
    return result;
  }

  // Takes the right to announce, sends, and gives it back if the send failed so the next run tries.
  private async _announce(
    channel: AlertChannel,
    assessment: IChannelAssessment,
    candidates: Parameters<typeof noticeRoute>[1],
    settings: IAlertSettings,
    url: string | null,
  ): Promise<boolean> {
    const via = noticeRoute(channel, candidates, false);
    if (!via || !(await this._state.claimNotice(channel))) return false;
    const notice: IChannelNotice = {
      kind: 'failing',
      channel,
      explanation: assessment.delivery.explanation,
      url,
    };
    if (await this._send(via, notice, settings)) return true;
    await this._state.releaseNotice(channel);
    return false;
  }

  private async _send(
    via: AlertChannel | null,
    notice: IChannelNotice,
    settings: IAlertSettings,
  ): Promise<boolean> {
    if (!via) return false;
    try {
      await this._notifier.sendChannelNotice(via, notice, settings);
      return true;
    } catch (err) {
      this._logger.warn('A channel notice could not be sent', {
        about: notice.channel,
        via,
        reason: errorText(err),
      });
      return false;
    }
  }
}
