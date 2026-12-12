import type { AlertChannel, IAlertSettings } from '../../../domain/types/alert.types.ts';
import type { IAlertNotice } from '../../types/use-case/alert-settings.types.ts';

// Throws an error whose message is safe to store and show: it never holds the bot token.
export interface IAlertNotifier {
  send(
    channel: AlertChannel,
    notice: IAlertNotice,
    settings: IAlertSettings,
    test?: boolean,
  ): Promise<void>;
}

export interface ITelegramClient {
  sendMessage(token: string, chatId: string, text: string): Promise<void>;
}
