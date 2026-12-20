import type { TelegramChatType } from '../types/alertSettings.types.ts';

export const FIND_CHAT_BUTTON = 'Find chat ID';
export const FIND_CHAT_BUTTON_BUSY = 'Looking...';
export const FIND_CHAT_HINT =
  'Send your bot a message first, or add it to the group and post there. Uses the token above, or the saved one.';
export const FIND_CHAT_EMPTY =
  'No chats yet. Send your bot a message (or add it to the group and post there), then try again. Telegram keeps messages for about a day.';
export const FIND_CHAT_FAILED = 'The chats could not be looked up.';
export const FIND_CHAT_RESULTS_LABEL = 'Chats the bot has seen';
export const USE_CHAT_BUTTON = 'Use';

export const TELEGRAM_CHAT_TYPE_LABELS: Record<TelegramChatType, string> = {
  private: 'Private chat',
  group: 'Group',
  supergroup: 'Supergroup',
  channel: 'Channel',
};

export const BOT_NOT_CHECKED = 'Not checked with Telegram yet.';
export const CHECK_TOKEN_BUTTON = 'Check now';
export const CHECK_TOKEN_BUTTON_BUSY = 'Checking...';
export const CHECK_TOKEN_FAILED = 'The token could not be checked.';
