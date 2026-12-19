import type {
  ITelegramChat,
  TelegramChatType,
} from '../../../application/interfaces/services/alert-notifier.interface.ts';
import { TELEGRAM_LOOKUP } from '../../../domain/constants/alerts.ts';

const CHAT_TYPES: readonly string[] = ['private', 'group', 'supergroup', 'channel'];
const UPDATE_KEYS = [
  'message',
  'edited_message',
  'channel_post',
  'edited_channel_post',
  'my_chat_member',
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const titleOf = (chat: Record<string, unknown>): string => {
  const text = (key: string): string => (typeof chat[key] === 'string' ? chat[key] : '');
  const named = text('title') || [text('first_name'), text('last_name')].filter(Boolean).join(' ');
  if (named) return named;
  return text('username') ? `@${text('username')}` : 'Unnamed chat';
};

// The chats a bot has seen lately, newest first, once each. Anything else in the answer is ignored.
export const parseTelegramChats = (result: unknown): ITelegramChat[] => {
  if (!Array.isArray(result)) return [];
  const seen = new Set<string>();
  const chats: ITelegramChat[] = [];
  for (const update of [...result].reverse()) {
    if (!isRecord(update)) continue;
    for (const key of UPDATE_KEYS) {
      const holder = update[key];
      const chat = isRecord(holder) ? holder.chat : undefined;
      if (!isRecord(chat) || typeof chat.id !== 'number' || !Number.isSafeInteger(chat.id))
        continue;
      if (typeof chat.type !== 'string' || !CHAT_TYPES.includes(chat.type)) continue;
      const id = String(chat.id);
      if (seen.has(id)) continue;
      seen.add(id);
      chats.push({ id, type: chat.type as TelegramChatType, title: titleOf(chat) });
      if (chats.length >= TELEGRAM_LOOKUP.MAX_CHATS) return chats;
    }
  }
  return chats;
};
