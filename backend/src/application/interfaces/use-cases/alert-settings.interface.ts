import type { IActor } from '../../types/use-case/actor.types.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import type {
  IAlertChannelTestResult,
  IAlertDeliveryStatus,
  IAlertNotificationPurgeResult,
  IChannelMonitorResult,
  IResendResult,
  IAlertDeliveryResult,
  IAlertSettingsUpdate,
  IAlertSettingsView,
  ITelegramChatLookup,
  ITelegramTokenCheck,
} from '../../types/use-case/alert-settings.types.ts';

export interface IUpdateAlertSettingsInput {
  actor: IActor;
  settings: IAlertSettingsUpdate;
  // Undefined keeps the stored token, '' clears it.
  telegramToken?: string;
  version: number;
}

export interface IGetAlertSettingsUseCase {
  execute(input: { actor: IActor }): Promise<IAlertSettingsView>;
}

export interface IUpdateAlertSettingsUseCase {
  execute(input: IUpdateAlertSettingsInput): Promise<IAlertSettingsView>;
}

export interface ITestAlertNotificationUseCase {
  execute(input: { actor: IActor }): Promise<IAlertChannelTestResult[]>;
}

export interface IFindTelegramChatsUseCase {
  // The typed token when given, otherwise the stored one.
  execute(input: { actor: IActor; telegramToken?: string }): Promise<ITelegramChatLookup>;
}

export interface ICheckTelegramTokenUseCase {
  // Asks Telegram about the saved token and remembers which bot it is.
  execute(input: { actor: IActor }): Promise<ITelegramTokenCheck>;
}

export interface IMonitorChannelHealthUseCase {
  execute(): Promise<IChannelMonitorResult>;
}

export interface IResendMissedAlertsUseCase {
  execute(input: { actor: IActor; channel: AlertChannel }): Promise<IResendResult>;
}

export interface IGetAlertDeliveryStatusUseCase {
  execute(input: { actor: IActor }): Promise<IAlertDeliveryStatus>;
}

export interface IDeliverAlertNotificationsUseCase {
  execute(): Promise<IAlertDeliveryResult>;
}
export interface IPurgeAlertNotificationsUseCase {
  execute(): Promise<IAlertNotificationPurgeResult>;
}
