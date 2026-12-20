import { AlertSeverity } from '../enums/AlertSeverity.ts';

// The plain-text layout of Telegram messages. Only plain characters: no markup, so a rule
// description can never be misread as formatting and block a message.
export const SEVERITY_MARKERS: Readonly<Record<AlertSeverity, string>> = {
  [AlertSeverity.CRITICAL]: '🔴',
  [AlertSeverity.HIGH]: '🟠',
  [AlertSeverity.MEDIUM]: '🟡',
  [AlertSeverity.LOW]: '🔵',
};

export const MESSAGE_LAYOUT = {
  SEPARATOR: ' · ',
  BULLET: '•',
  OK: '✓',
  WARNING: '⚠',
  NEW_ALERT: 'New alert',
  // A long rule description would push the facts out of the notification preview.
  DESCRIPTION_MAX: 200,
  ELLIPSIS: '…',
} as const;
