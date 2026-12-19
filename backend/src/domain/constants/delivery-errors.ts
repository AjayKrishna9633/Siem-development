// What an administrator reads when a notification fails. Each cause has one hint.
export const DELIVERY_ERROR_TEXT = {
  CHAT_NOT_FOUND: {
    cause: 'Chat not found',
    hint: "Telegram can't find this chat id. Check the id, send the bot a message first, or add it to the group.",
  },
  BOT_REMOVED: {
    cause: 'The bot was blocked or removed',
    hint: 'Unblock the bot, or add it back to the group or channel, then send the test again.',
  },
  CANNOT_POST: {
    cause: "The bot can't post in this chat",
    hint: 'Allow the bot to send messages in the group. In a channel, make it an administrator.',
  },
  GROUP_UPGRADED: {
    cause: 'The group was upgraded to a supergroup',
    hint: 'The chat id changed. Find the new id, which starts with -100, and save it.',
  },
  TOKEN_REJECTED: {
    cause: 'Telegram rejected the bot token',
    hint: 'The token is wrong or was revoked. Copy the current token from @BotFather and replace it.',
  },
  RATE_LIMITED: {
    cause: 'Telegram is rate-limiting this bot',
    hint: 'Too many messages were sent at once. It recovers by itself; later alerts are not affected.',
  },
  TELEGRAM_UNAVAILABLE: {
    cause: 'Telegram had a problem',
    hint: 'This is on Telegram’s side. Later notifications will go through once it recovers.',
  },
  WEBHOOK_ACTIVE: {
    cause: 'This bot has a webhook set',
    hint: 'Telegram only lets one reader at a time. Enter the chat id by hand, or remove the webhook from the bot.',
  },
  UNREACHABLE: {
    cause: "SIEMple can't reach Telegram",
    hint: 'Check that the server can connect to api.telegram.org (DNS, firewall or proxy).',
  },
} as const;
