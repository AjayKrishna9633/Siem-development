import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { ISecretCipher } from '../../interfaces/services/secret-cipher.service.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type { ITelegramClient } from '../../interfaces/services/alert-notifier.interface.ts';
import type { IFindTelegramChatsUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { ITelegramChatLookup } from '../../types/use-case/alert-settings.types.ts';
import { Permission } from '../../../domain/enums/Permission.ts';
import { AuditAction, AuditTargetType } from '../../../domain/enums/AuditAction.ts';
import { AuditOutcome } from '../../../domain/enums/AuditOutcome.ts';
import { AppError } from '../../../domain/errors/AppError.ts';
import { TelegramError } from '../../../domain/errors/TelegramError.ts';
import { AppErrorCode } from '../../../domain/enums/AppErrorCode.ts';
import { ErrorMessage } from '../../../domain/enums/ErrorMessage.ts';
import { TELEGRAM_TOKEN_AAD } from '../../../domain/constants/alerts.ts';
import { explainDeliveryError } from '../../../domain/policies/alert-delivery-error.policy.ts';
import { assertPermission } from '../shared/access.ts';

const SETTINGS_LABEL = 'alerts';
type TokenSource = 'typed' | 'stored';

// Finds the chat id for the settings form: which chats has the bot been written to lately.
@injectable()
export class FindTelegramChatsUseCase implements IFindTelegramChatsUseCase {
  constructor(
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.SecretCipher) private readonly _cipher: ISecretCipher,
    @inject(TYPES.TelegramClient) private readonly _telegram: ITelegramClient,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: { actor: IActor; telegramToken?: string }): Promise<ITelegramChatLookup> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const { token, source } = await this._token(input.telegramToken);

    let result: ITelegramChatLookup;
    try {
      result = { chats: await this._telegram.getUpdates(token), error: null, explanation: null };
    } catch (err) {
      if (!(err instanceof TelegramError)) throw err;
      result = {
        chats: [],
        error: err.message,
        explanation: explainDeliveryError('telegram', err.message),
      };
    }

    // The count and where the token came from, never the token or the chats.
    await this._audit.record({
      action: AuditAction.ALERT_TELEGRAM_CHAT_LOOKUP,
      outcome: result.error ? AuditOutcome.FAILURE : AuditOutcome.SUCCESS,
      targetType: AuditTargetType.ALERT_SETTINGS,
      targetLabel: SETTINGS_LABEL,
      metadata: { chatCount: result.chats.length, source },
    });
    return result;
  }

  private async _token(typed: string | undefined): Promise<{ token: string; source: TokenSource }> {
    if (typed) return { token: typed, source: 'typed' };
    const secret = await this._settings.getTelegramToken();
    if (!secret) {
      throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.TELEGRAM_TOKEN_REQUIRED);
    }
    try {
      return { token: this._cipher.decrypt(secret, TELEGRAM_TOKEN_AAD), source: 'stored' };
    } catch {
      throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.TELEGRAM_TOKEN_UNREADABLE);
    }
  }
}
