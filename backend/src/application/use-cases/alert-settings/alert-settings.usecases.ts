import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertChannelCheckRepository } from '../../interfaces/repositories/alert-channel-check.repository.interface.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { ISystemSettingsRepository } from '../../interfaces/repositories/system-settings.repository.interface.ts';
import type { ISecretCipher } from '../../interfaces/services/secret-cipher.service.interface.ts';
import type { IEmailService } from '../../interfaces/services/email.service.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type {
  IAlertNotifier,
  ITelegramClient,
} from '../../interfaces/services/alert-notifier.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  IAlertChannelTestResult,
  IAlertSettingsView,
} from '../../types/use-case/alert-settings.types.ts';
import type {
  IGetAlertSettingsUseCase,
  ITestAlertNotificationUseCase,
  IUpdateAlertSettingsInput,
  IUpdateAlertSettingsUseCase,
} from '../../interfaces/use-cases/alert-settings.interface.ts';
import type { IAlertSettings } from '../../../domain/types/alert.types.ts';
import type { IEncryptedSecret } from '../../../domain/types/email-settings.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AlertSeverity } from '../../../domain/enums/AlertSeverity.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { AuditOutcome } from '../../../domain/enums/AuditOutcome.ts';
import { isTokenRejection } from '../../../domain/errors/TelegramError.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { TELEGRAM_TOKEN_AAD } from '../../../domain/constants/alerts.ts';
import { explainDeliveryError } from '../../../domain/policies/alert-delivery-error.policy.ts';
import { enabledChannels } from '../../../domain/policies/alert-notification.policy.ts';
import { assertPermission } from '../shared/access.ts';
import { errorText } from '../alerts/alert-notice.ts';
import {
  changedAlertSettings,
  pickAlertSettings,
  toAlertSettingsView,
} from './alert-settings-view.ts';

const SETTINGS_LABEL = 'alerts';

@injectable()
export class GetAlertSettingsUseCase implements IGetAlertSettingsUseCase {
  constructor(
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.SecretCipher) private readonly _cipher: ISecretCipher,
    @inject(TYPES.EmailService) private readonly _email: IEmailService,
  ) {}

  async execute(input: { actor: IActor }): Promise<IAlertSettingsView> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const [settings, emailConfigured] = await Promise.all([
      this._settings.get(),
      this._email.isConfigured(),
    ]);
    return toAlertSettingsView(settings, this._cipher.available, emailConfigured);
  }
}

@injectable()
export class UpdateAlertSettingsUseCase implements IUpdateAlertSettingsUseCase {
  constructor(
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.SecretCipher) private readonly _cipher: ISecretCipher,
    @inject(TYPES.EmailService) private readonly _email: IEmailService,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
    @inject(TYPES.TelegramClient) private readonly _telegram: ITelegramClient,
  ) {}

  async execute(input: IUpdateAlertSettingsInput): Promise<IAlertSettingsView> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const update = {
      ...input.settings,
      emailRecipients: [...new Set(input.settings.emailRecipients)],
    };
    const before = await this._settings.get();
    if (before.version !== input.version) throw changedElsewhere();

    const token = this._token(input.telegramToken, before);
    const botUsername = token ? await this._botFor(input.telegramToken) : null;
    const tokenSet = token === undefined ? before.telegramTokenSet : token !== null;
    if (update.emailEnabled && update.emailRecipients.length === 0) {
      throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.ALERT_EMAIL_NEEDS_RECIPIENTS);
    }
    if (update.telegramEnabled && (!update.telegramChatId || !tokenSet)) {
      throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.ALERT_TELEGRAM_INCOMPLETE);
    }

    const changed = changedAlertSettings(before, update);
    const tokenChange = token === undefined ? null : token === null ? 'cleared' : 'replaced';
    const emailConfigured = await this._email.isConfigured();
    if (changed.length === 0 && tokenChange === null) {
      return toAlertSettingsView(before, this._cipher.available, emailConfigured);
    }

    const saved = await this._settings.save(
      update,
      token,
      botUsername,
      input.version,
      input.actor.userId,
      (after) =>
        this._audit.prepare({
          action: AuditAction.ALERT_SETTINGS_CHANGED,
          targetType: AuditTargetType.ALERT_SETTINGS,
          targetLabel: SETTINGS_LABEL,
          metadata: {
            changedFields: [...changed, ...(tokenChange ? ['telegramToken'] : [])],
            before: pickAlertSettings(before, changed),
            after: pickAlertSettings(after, changed),
            ...(tokenChange && { telegramBot: tokenChange }),
            ...(botUsername && { telegramBotUsername: botUsername }),
            version: after.version,
          },
        }),
    );
    if (!saved) throw changedElsewhere();
    return toAlertSettingsView(saved, this._cipher.available, emailConfigured);
  }

  // Asks Telegram whose token this is. A token Telegram refuses isn't saved; if Telegram can't be
  // reached the token is saved unchecked, since its outage shouldn't block the settings.
  private async _botFor(raw: string | undefined): Promise<string | null> {
    if (!raw) return null;
    try {
      return (await this._telegram.getMe(raw)).username;
    } catch (err) {
      if (isTokenRejection(err)) {
        throw new AppError(
          AppErrorCode.TELEGRAM_TOKEN_REJECTED,
          ErrorMessage.TELEGRAM_TOKEN_REJECTED,
        );
      }
      return null;
    }
  }

  // Undefined keeps the stored token; '' clears it.
  private _token(
    raw: string | undefined,
    before: IAlertSettings,
  ): IEncryptedSecret | null | undefined {
    if (raw === undefined) return undefined;
    if (raw === '') return before.telegramTokenSet ? null : undefined;
    if (!this._cipher.available) {
      throw new AppError(
        AppErrorCode.ENCRYPTION_KEY_NOT_CONFIGURED,
        ErrorMessage.ENCRYPTION_KEY_NOT_CONFIGURED,
      );
    }
    return this._cipher.encrypt(raw, TELEGRAM_TOKEN_AAD);
  }
}

const changedElsewhere = () =>
  new AppError(
    AppErrorCode.ALERT_SETTINGS_CHANGED_ELSEWHERE,
    ErrorMessage.ALERT_SETTINGS_CHANGED_ELSEWHERE,
  );

// Sends now, outside the outbox, to every channel that is turned on.
@injectable()
export class TestAlertNotificationUseCase implements ITestAlertNotificationUseCase {
  constructor(
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.SystemSettingsRepository) private readonly _system: ISystemSettingsRepository,
    @inject(TYPES.AlertNotifier) private readonly _notifier: IAlertNotifier,
    @inject(TYPES.AlertChannelCheckRepository)
    private readonly _checks: IAlertChannelCheckRepository,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: { actor: IActor }): Promise<IAlertChannelTestResult[]> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const settings = await this._settings.get();
    const channels = enabledChannels(settings);
    if (channels.length === 0) {
      throw new AppError(
        AppErrorCode.ALERT_CHANNEL_NOT_CONFIGURED,
        ErrorMessage.ALERT_CHANNEL_NOT_CONFIGURED,
      );
    }
    const baseUrl = (await this._system.get()).baseUrl;
    const notice = {
      alertId: 'test',
      event: 'created' as const,
      context: null,
      severity: AlertSeverity.HIGH,
      ruleId: 'test',
      ruleName: null,
      groupKey: null,
      ruleLevel: 12,
      ruleDescription: 'Test notification from SIEMple',
      agentId: null,
      agentName: null,
      count: 1,
      firstSeen: new Date().toISOString(),
      mitreIds: [],
      url: baseUrl ? `${baseUrl.replace(/\/+$/, '')}/alerts` : null,
    };

    const results: IAlertChannelTestResult[] = [];
    for (const channel of channels) {
      try {
        await this._notifier.send(channel, notice, settings, true);
        results.push({ channel, ok: true, error: null, explanation: null });
      } catch (err) {
        const error = errorText(err);
        results.push({
          channel,
          ok: false,
          error,
          explanation: explainDeliveryError(channel, error),
        });
      }
    }

    // So the delivery status sees a channel that was failing work again, or a working one fail.
    await this._checks.record(results.map(({ channel, ok, error }) => ({ channel, ok, error })));

    await this._audit.record({
      action: AuditAction.ALERT_NOTIFICATION_TEST,
      outcome: results.every((r) => r.ok) ? AuditOutcome.SUCCESS : AuditOutcome.FAILURE,
      targetType: AuditTargetType.ALERT_SETTINGS,
      targetLabel: SETTINGS_LABEL,
      metadata: { results: results.map(({ channel, ok, error }) => ({ channel, ok, error })) },
    });
    return results;
  }
}
