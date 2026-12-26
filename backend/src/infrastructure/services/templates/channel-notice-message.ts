import type { IChannelNotice } from '../../../application/types/use-case/alert-settings.types.ts';
import type { AlertChannel } from '../../../domain/types/alert.types.ts';
import { MESSAGE_LAYOUT } from '../../../domain/constants/message-layout.ts';
import type { ISecurityEmailInput } from './security-email.types.ts';

const NAMES: Record<AlertChannel, string> = { email: 'Email', telegram: 'Telegram' };
const NO_CAUSE = 'Open the Delivery panel in Settings → Alerts to see the error.';

const headline = (n: IChannelNotice): string =>
  n.kind === 'failing'
    ? `${NAMES[n.channel]} alert notifications are not being delivered`
    : `${NAMES[n.channel]} alert notifications are being delivered again`;

// The cause and what to do, without Telegram's or the mail server's own error text.
const details = (n: IChannelNotice): string[] =>
  n.kind === 'recovered'
    ? []
    : n.explanation
      ? [`Cause: ${n.explanation.cause}.`, `What to do: ${n.explanation.hint}`]
      : [NO_CAUSE];

export const channelNoticeSubject = (n: IChannelNotice): string => `SIEMple: ${headline(n)}`;

// ⚠ Telegram alert notifications are not being delivered
// Cause: Chat not found
// What to do: …
//
// Open: https://…
export const channelNoticeTelegramText = (n: IChannelNotice): string => {
  const marker = n.kind === 'failing' ? MESSAGE_LAYOUT.WARNING : MESSAGE_LAYOUT.OK;
  const cause =
    n.kind === 'failing' && n.explanation
      ? [`Cause: ${n.explanation.cause}`, `What to do: ${n.explanation.hint}`]
      : details(n);
  return [`${marker} ${headline(n)}`, ...cause, ...(n.url ? ['', `Open: ${n.url}`] : [])].join(
    '\n',
  );
};

export const channelNoticeEmail = (n: IChannelNotice): ISecurityEmailInput => ({
  eyebrow: n.kind === 'failing' ? 'Notifications not delivered' : 'Notifications recovered',
  heading: headline(n),
  paragraphs:
    n.kind === 'failing'
      ? [
          `New alerts are not reaching ${NAMES[n.channel]}, so you may be missing them.`,
          ...details(n),
        ]
      : [`New alerts are reaching ${NAMES[n.channel]} again.`],
  ...(n.url && { action: { label: 'Open the alert settings', url: n.url } }),
  footnote:
    'You get this because your address is on the alert recipient list in SIEMple. These notices can be turned off in Settings → Alerts.',
});
