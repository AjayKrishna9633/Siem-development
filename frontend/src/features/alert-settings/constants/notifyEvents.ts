import type { AlertLifecycleEvent } from '../types/alertSettings.types.ts';

export const NOTIFY_EVENTS_LABEL = 'Also notify when an alert is';
export const NOTIFY_EVENTS_HINT =
  'New alerts are always announced. Escalation is announced at any severity; the others follow Notify from. The channels below receive them.';

export const NOTIFY_EVENT_OPTIONS: { value: AlertLifecycleEvent; label: string }[] = [
  { value: 'escalated', label: 'Escalated to Tier 2' },
  { value: 'reopened', label: 'Reopened' },
  { value: 'assigned', label: 'Assigned to someone' },
  { value: 'closed', label: 'Resolved or marked false positive' },
];

export const NOTIFY_CHANNEL_FAILURES_LABEL = 'Tell the recipients when a channel stops delivering';
export const NOTIFY_CHANNEL_FAILURES_HINT =
  'Sent once through the other channel, with the cause and what to do, and again when it recovers. Needs both email and Telegram turned on.';

export const DIGEST_LABEL = 'Group a burst of alerts into one message';
export const DIGEST_THRESHOLD_LABEL = 'Send this many alerts on their own first';
export const DIGEST_THRESHOLD_HINT =
  'Per channel, within 2 minutes. After that the rest are held for 2 minutes and sent as one digest. Critical alerts are always sent on their own.';
export const DIGEST_THRESHOLD_MIN = 2;
export const DIGEST_THRESHOLD_MAX = 50;
