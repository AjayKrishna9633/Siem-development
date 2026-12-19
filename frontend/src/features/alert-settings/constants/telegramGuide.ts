export const TELEGRAM_GUIDE_TITLE = 'How to set up Telegram';

export const TELEGRAM_GUIDE_STEPS: readonly { title: string; body: string }[] = [
  {
    title: 'Create a bot',
    body: 'In Telegram, open @BotFather and send /newbot. Pick a name and a username that ends in "bot". It replies with a token: paste it into Bot token above. Treat it like a password.',
  },
  {
    title: 'Let the bot see the chat',
    body: "A bot can't message you first. For your own chat, open the bot and press Start. For a group, add the bot and post a message. For a channel, add the bot as an administrator.",
  },
  {
    title: 'Find the chat id',
    body: 'Press Find chat ID next to the field and pick the chat from the list. If nothing is found, open https://api.telegram.org/bot<token>/getUpdates in a browser, with <token> replaced by your token, and copy the number after "chat":{"id":. If that is empty too, send the bot another message and try again.',
  },
  {
    title: 'Save and test',
    body: 'Turn Telegram on, save, then use Send test notification at the bottom of this page. A failed delivery shows its cause in the Delivery panel.',
  },
];

export const TELEGRAM_CHAT_ID_KINDS: readonly { kind: string; example: string }[] = [
  { kind: 'Your own chat', example: '123456789' },
  { kind: 'A group', example: '-123456789' },
  { kind: 'A supergroup or channel', example: '-1001234567890' },
  { kind: 'A public channel', example: '@channelname' },
];

export const TELEGRAM_GUIDE_TOKEN_WARNING =
  'That address contains your token. Do not share it. If it leaks, send /revoke to @BotFather and use the new token.';

export const TELEGRAM_GUIDE_UPGRADE_NOTE =
  'A group that is upgraded to a supergroup gets a new id that starts with -100. If notifications start failing after that, find the id again.';

export const TELEGRAM_GUIDE_SCOPE_NOTE =
  'This sets up the alerts SIEMple sends when it detects something. Uptime alerts, which say SIEMple itself is down, are set up separately on the server: see "Telegram alerts (uptime)" in INSTALL.md. Saving here does not set them up.';

export const TELEGRAM_CHAT_ID_HINT =
  "A number (groups are negative; supergroups and channels start with -100) or a public channel's @username.";
