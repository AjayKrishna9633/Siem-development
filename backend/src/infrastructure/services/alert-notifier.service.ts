import { injectable, inject } from 'inversify';
import TYPES from '../../domain/constants/types.ts';
import type {
  IAlertNotifier,
  ITelegramClient,
} from '../../application/interfaces/services/alert-notifier.interface.ts';
import type { IEmailService } from '../../application/interfaces/services/email.service.interface.ts';
import type { ISecretCipher } from '../../application/interfaces/services/secret-cipher.service.interface.ts';
import type { IAlertSettingsRepository } from '../../application/interfaces/repositories/alert-settings.repository.interface.ts';
import type {
  IAlertDigest,
  IAlertNotice,
  IChannelNotice,
} from '../../application/types/use-case/alert-settings.types.ts';
import type { AlertChannel, IAlertSettings } from '../../domain/types/alert.types.ts';
import { TELEGRAM_TOKEN_AAD } from '../../domain/constants/alerts.ts';
import { securityEmailHtml, securityEmailText } from './templates/security-email.ts';
import { alertEmail, alertSubject, alertTelegramText } from './templates/alert-message.ts';
import {
  channelNoticeEmail,
  channelNoticeSubject,
  channelNoticeTelegramText,
} from './templates/channel-notice-message.ts';
import { digestEmail, digestSubject, digestTelegramText } from './templates/digest-message.ts';
import type { ISecurityEmailInput } from './templates/security-email.types.ts';

@injectable()
export class AlertNotifier implements IAlertNotifier {
  constructor(
    @inject(TYPES.EmailService) private readonly _email: IEmailService,
    @inject(TYPES.TelegramClient) private readonly _telegram: ITelegramClient,
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.SecretCipher) private readonly _cipher: ISecretCipher,
  ) {}

  send(
    channel: AlertChannel,
    notice: IAlertNotice,
    settings: IAlertSettings,
    test = false,
  ): Promise<void> {
    return channel === 'email'
      ? this._sendEmail(notice, settings, test)
      : this._sendTelegram(notice, settings, test);
  }

  sendDigest(via: AlertChannel, digest: IAlertDigest, settings: IAlertSettings): Promise<void> {
    return via === 'email'
      ? this._mail(digestSubject(digest), digestEmail(digest), settings)
      : this._chat(digestTelegramText(digest), settings);
  }

  sendChannelNotice(
    via: AlertChannel,
    notice: IChannelNotice,
    settings: IAlertSettings,
  ): Promise<void> {
    return via === 'email'
      ? this._mail(channelNoticeSubject(notice), channelNoticeEmail(notice), settings)
      : this._chat(channelNoticeTelegramText(notice), settings);
  }

  private _sendEmail(notice: IAlertNotice, settings: IAlertSettings, test: boolean) {
    return this._mail(alertSubject(notice, test), alertEmail(notice, test), settings);
  }

  private _sendTelegram(notice: IAlertNotice, settings: IAlertSettings, test: boolean) {
    return this._chat(alertTelegramText(notice, test), settings);
  }

  // Sent if any recipient got it: a retry would repeat it to those who did.
  private async _mail(subject: string, content: ISecurityEmailInput, settings: IAlertSettings) {
    let delivered = 0;
    for (const to of settings.emailRecipients) {
      const result = await this._email.send({
        to,
        subject,
        text: securityEmailText(content),
        html: securityEmailHtml(content),
      });
      if (result.delivered) delivered += 1;
    }
    if (delivered === 0) {
      throw new Error(
        'The email could not be delivered to any recipient. Check Settings → Email and send a test email',
      );
    }
  }

  private async _chat(text: string, settings: IAlertSettings) {
    const secret = await this._settings.getTelegramToken();
    if (!secret || !settings.telegramChatId) {
      throw new Error('Telegram is not set up: add a bot token and a chat id');
    }
    let token: string;
    try {
      token = this._cipher.decrypt(secret, TELEGRAM_TOKEN_AAD);
    } catch {
      throw new Error(
        'The stored Telegram token cannot be decrypted with the current SETTINGS_ENCRYPTION_KEY. Enter the token again',
      );
    }
    await this._telegram.sendMessage(token, settings.telegramChatId, text);
  }
}
