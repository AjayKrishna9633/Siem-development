import { injectable, inject } from 'inversify';
import TYPES from '../../../domain/constants/types.ts';
import type { IAlertSettingsRepository } from '../../interfaces/repositories/alert-settings.repository.interface.ts';
import type { ISecretCipher } from '../../interfaces/services/secret-cipher.service.interface.ts';
import type { IAuditService } from '../../interfaces/services/audit.service.interface.ts';
import type { ITelegramClient } from '../../interfaces/services/alert-notifier.interface.ts';
import type { ICheckTelegramTokenUseCase } from '../../interfaces/use-cases/alert-settings.interface.ts';
import type { IActor } from '../../types/use-case/actor.types.ts';
import type { ITelegramTokenCheck } from '../../types/use-case/alert-settings.types.ts';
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

// Asks Telegram whose token the saved one is, for tokens saved before they were checked, or while
// Telegram was out of reach. A valid token isn't proof the chat id is right, so this doesn't count
// as a delivery: only a real notification or a test does.
@injectable()
export class CheckTelegramTokenUseCase implements ICheckTelegramTokenUseCase {
  constructor(
    @inject(TYPES.AlertSettingsRepository) private readonly _settings: IAlertSettingsRepository,
    @inject(TYPES.SecretCipher) private readonly _cipher: ISecretCipher,
    @inject(TYPES.TelegramClient) private readonly _telegram: ITelegramClient,
    @inject(TYPES.AuditService) private readonly _audit: IAuditService,
  ) {}

  async execute(input: { actor: IActor }): Promise<ITelegramTokenCheck> {
    assertPermission(input.actor, Permission.SETTINGS_MANAGE);
    const secret = await this._settings.getTelegramToken();
    if (!secret) {
      throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.TELEGRAM_TOKEN_REQUIRED);
    }
    let token: string;
    try {
      token = this._cipher.decrypt(secret, TELEGRAM_TOKEN_AAD);
    } catch {
      throw new AppError(AppErrorCode.VALIDATION_ERROR, ErrorMessage.TELEGRAM_TOKEN_UNREADABLE);
    }

    let result: ITelegramTokenCheck;
    try {
      const { username } = await this._telegram.getMe(token);
      // Only if the token is still the one that was checked.
      if (username) await this._settings.setBotUsername(secret, username);
      result = { ok: true, username, error: null, explanation: null };
    } catch (err) {
      if (!(err instanceof TelegramError)) throw err;
      result = {
        ok: false,
        username: null,
        error: err.message,
        explanation: explainDeliveryError('telegram', err.message),
      };
    }

    // The outcome and the bot, never the token.
    await this._audit.record({
      action: AuditAction.ALERT_TELEGRAM_TOKEN_CHECK,
      outcome: result.ok ? AuditOutcome.SUCCESS : AuditOutcome.FAILURE,
      targetType: AuditTargetType.ALERT_SETTINGS,
      targetLabel: SETTINGS_LABEL,
      metadata: { botUsername: result.username },
    });
    return result;
  }
}
