import type { AlertChannel, IAlertSettings } from '../../../domain/types/alert.types.ts';
import type {
  IAlertDigest,
  IAlertNotice,
  IChannelNotice,
} from '../../types/use-case/alert-settings.types.ts';

// Throws an error whose message is safe to store and show: it never holds the bot token.
export interface IAlertNotifier {
  send(
    channel: AlertChannel,
    notice: IAlertNotice,
    settings: IAlertSettings,
    test?: boolean,
  ): Promise<void>;
  // The alerts held during a burst, as one message.
  sendDigest(via: AlertChannel, digest: IAlertDigest, settings: IAlertSettings): Promise<void>;
  // A notice about a channel, sent through another one.
  sendChannelNotice(
    via: AlertChannel,
    notice: IChannelNotice,
    settings: IAlertSettings,
  ): Promise<void>;
}

export type TelegramChatType = 'private' | 'group' | 'supergroup' | 'channel';

// A chat the bot has seen, as Telegram describes it.
export interface ITelegramChat {
  id: string;
  type: TelegramChatType;
  title: string;
}

export interface ITelegramBot {
  username: string | null;
}

// Every method throws a TelegramError whose message is safe to store: it never holds the token.
export interface ITelegramClient {
  sendMessage(token: string, chatId: string, text: string): Promise<void>;
  // Proves the token is accepted, and names the bot.
  getMe(token: string): Promise<ITelegramBot>;
  // The chats that recently wrote to the bot. Doesn't mark anything as read.
  getUpdates(token: string): Promise<ITelegramChat[]>;
}
