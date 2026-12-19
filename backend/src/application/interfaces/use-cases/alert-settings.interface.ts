import type { IActor } from '../../types/use-case/actor.types.ts';
import type {
  IAlertChannelTestResult,
  IAlertDeliveryStatus,
  IAlertDeliveryResult,
  IAlertSettingsUpdate,
  IAlertSettingsView,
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

export interface IGetAlertDeliveryStatusUseCase {
  execute(input: { actor: IActor }): Promise<IAlertDeliveryStatus>;
}

export interface IDeliverAlertNotificationsUseCase {
  execute(): Promise<IAlertDeliveryResult>;
}
