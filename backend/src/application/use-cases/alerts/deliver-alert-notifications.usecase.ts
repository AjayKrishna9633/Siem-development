import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertNotificationRepository } from '../../interfaces/repositories/alert-notification.repository.interface.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { ISystemSettingsRepository } from '../../interfaces/repositories/system-settings.repository.interface.ts';
import type { IAlertNotifier } from '../../interfaces/services/alert-notifier.interface.ts';
import type { IClock } from '../../interfaces/services/clock.interface.ts';
import type { ILogger } from '../../interfaces/services/logger.interface.ts';
import type { IDeliverAlertNotificationsUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type {
  IAlertDeliveryResult,
  IDueAlertNotification,
} from '../../types/use-case/alert-settings.types.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import { ALERT_DIGEST, ALERT_NOTIFY } from '../../../domain/constants/alerts.ts';
import {
  enabledChannels,
  isTooOldToRetry,
  nextAttemptAt,
  rateLimitRetryAt,
} from '../../../domain/policies/alert-notification.policy.ts';
import { isRateLimit } from '../../../domain/errors/TelegramError.ts';
import { buildAlertDigest } from './alert-digest.ts';
import { alertUrl, errorText } from './alert-notice.ts';

// Reads as a 429 in the delivery status, with its plain cause.
const RATE_LIMIT_GAVE_UP =
  'Telegram kept rate-limiting this bot (HTTP 429), so the notification was dropped';
const CHANNEL_OFF = 'The channel was turned off before this notification was sent';
const CHANNELS: readonly AlertChannel[] = ['email', 'telegram'];

// Sends what the creation job queued. A failure is retried with backoff, then marked failed;
// nothing here ever touches the alert itself. Notifications held during a burst go out together,
// one digest message per channel.
@injectable()
export class DeliverAlertNotificationsUseCase implements IDeliverAlertNotificationsUseCase {
  private readonly _logger: ILogger;

  constructor(
    @inject(TYPES.AlertNotificationRepository)
    private readonly _outbox: IAlertNotificationRepository,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.SystemSettingsRepository) private readonly _system: ISystemSettingsRepository,
    @inject(TYPES.AlertNotifier) private readonly _notifier: IAlertNotifier,
    @inject(TYPES.Clock) private readonly _clock: IClock,
    @inject(TYPES.Logger) logger: ILogger,
  ) {
    this._logger = logger.child({ module: 'alert-notifications' });
  }

  async execute(): Promise<IAlertDeliveryResult> {
    const result: IAlertDeliveryResult = { claimed: 0, sent: 0, retrying: 0, failed: 0 };
    const due = await this._outbox.claimDue(ALERT_NOTIFY.BATCH_SIZE, ALERT_NOTIFY.LEASE_MINUTES);
    const held = await this._outbox.claimDue(
      ALERT_DIGEST.MAX_ROWS,
      ALERT_NOTIFY.LEASE_MINUTES,
      true,
    );
    result.claimed = due.length + held.length;
    if (result.claimed === 0) return result;

    const [settings, system] = await Promise.all([this._settings.get(), this._system.get()]);
    const channels = enabledChannels(settings);
    // Once Telegram says to slow down, the rest of its notifications in this batch wait too.
    let telegramPausedUntil: Date | null = null;

    for (const item of due) {
      if (!channels.includes(item.channel)) {
        await this._outbox.markFailed(item.id, CHANNEL_OFF);
        result.failed += 1;
        continue;
      }
      if (item.channel === 'telegram' && telegramPausedUntil) {
        await this._outbox.defer(item.id, telegramPausedUntil, null);
        result.retrying += 1;
        continue;
      }
      try {
        await this._notifier.send(
          item.channel,
          { ...item.notice, url: alertUrl(system.baseUrl, item.notice.alertId) },
          settings,
        );
        await this._outbox.markSent(item.id);
        result.sent += 1;
      } catch (err) {
        telegramPausedUntil = (await this._failed(item, err, result)) ?? telegramPausedUntil;
      }
    }

    const queueUrl = system.baseUrl ? `${system.baseUrl.replace(/\/+$/, '')}/alerts` : null;
    for (const channel of CHANNELS) {
      const rows = held.filter((r) => r.channel === channel);
      if (rows.length === 0) continue;
      if (!channels.includes(channel)) {
        for (const row of rows) await this._outbox.markFailed(row.id, CHANNEL_OFF);
        result.failed += rows.length;
        continue;
      }
      if (channel === 'telegram' && telegramPausedUntil) {
        for (const row of rows) await this._outbox.defer(row.id, telegramPausedUntil, null);
        result.retrying += rows.length;
        continue;
      }
      try {
        const digest = buildAlertDigest(
          channel,
          rows.map((r) => r.notice),
          queueUrl,
        );
        await this._notifier.sendDigest(channel, digest, settings);
        await this._outbox.markSentMany(rows.map((r) => r.id));
        result.sent += rows.length;
      } catch (err) {
        // The digest stands or falls as one: every notification in it fails the same way.
        for (const row of rows) {
          telegramPausedUntil = (await this._failed(row, err, result)) ?? telegramPausedUntil;
        }
      }
    }
    return result;
  }

  // Retries it with backoff, or gives up. Returns when Telegram can be tried again, if it said so.
  private async _failed(
    item: IDueAlertNotification,
    err: unknown,
    result: IAlertDeliveryResult,
  ): Promise<Date | null> {
    const error = errorText(err);
    if (isRateLimit(err)) {
      const now = this._clock.now();
      let pausedUntil: Date | null = null;
      if (isTooOldToRetry(item.createdAt, now)) {
        await this._outbox.markFailed(item.id, RATE_LIMIT_GAVE_UP);
        result.failed += 1;
      } else {
        pausedUntil = rateLimitRetryAt(err.retryAfterSeconds, now);
        await this._outbox.defer(item.id, pausedUntil, error);
        result.retrying += 1;
      }
      this._logger.warn('Telegram is rate-limiting alert notifications', {
        alertId: item.notice.alertId,
        retryAfterSeconds: err.retryAfterSeconds,
      });
      return pausedUntil;
    }
    const retryAt = nextAttemptAt(item.attempts, this._clock.now());
    if (retryAt) {
      await this._outbox.markRetry(item.id, retryAt, error);
      result.retrying += 1;
    } else {
      await this._outbox.markFailed(item.id, error);
      result.failed += 1;
    }
    this._logger.warn('Alert notification not delivered', {
      alertId: item.notice.alertId,
      channel: item.channel,
      attempt: item.attempts,
      willRetry: retryAt !== null,
    });
    return null;
  }
}
